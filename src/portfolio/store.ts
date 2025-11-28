import Redis from "ioredis";
import { Database } from "../db/client";

export type PortfolioEntry = {
  token: string;
  amount: bigint;
  lastUpdated: number;
};

export interface PortfolioStore {
  recordDeposit(user: string, token: string, amount: bigint): Promise<void>;
  getPortfolio(user: string): Promise<PortfolioEntry[]>;
}

export class MemoryPortfolioStore implements PortfolioStore {
  private balances = new Map<string, Map<string, PortfolioEntry>>(); // user -> token -> entry

  async recordDeposit(user: string, token: string, amount: bigint) {
    const lowerUser = user.toLowerCase();
    const lowerToken = token.toLowerCase();

    const userMap = this.balances.get(lowerUser) ?? new Map<string, PortfolioEntry>();
    const existing = userMap.get(lowerToken) ?? {
      token: lowerToken,
      amount: 0n,
      lastUpdated: Date.now(),
    };

    const updated: PortfolioEntry = {
      token: lowerToken,
      amount: existing.amount + amount,
      lastUpdated: Date.now(),
    };

    userMap.set(lowerToken, updated);
    this.balances.set(lowerUser, userMap);
  }

  async getPortfolio(user: string) {
    const lowerUser = user.toLowerCase();
    const userMap = this.balances.get(lowerUser);
    if (!userMap) return [];
    return Array.from(userMap.values());
  }
}

export class RedisPortfolioStore implements PortfolioStore {
  private redis: Redis;
  private prefix: string;

  constructor(redis: Redis, prefix = "portfolio:") {
    this.redis = redis;
    this.prefix = prefix;
  }

  private key(user: string) {
    return `${this.prefix}${user.toLowerCase()}`;
  }

  async recordDeposit(user: string, token: string, amount: bigint) {
    const lowerUser = user.toLowerCase();
    const lowerToken = token.toLowerCase();
    const key = this.key(lowerUser);

    const raw = await this.redis.hget(key, lowerToken);
    let existing: PortfolioEntry = raw
      ? JSON.parse(raw, (k, v) => (k === "amount" ? BigInt(v) : v))
      : { token: lowerToken, amount: 0n, lastUpdated: Date.now() };

    const updated: PortfolioEntry = {
      token: lowerToken,
      amount: existing.amount + amount,
      lastUpdated: Date.now(),
    };

    await this.redis.hset(key, lowerToken, JSON.stringify({ ...updated, amount: updated.amount.toString() }));
  }

  async getPortfolio(user: string) {
    const key = this.key(user);
    const rawEntries = await this.redis.hvals(key);
    return rawEntries.map((raw) =>
      JSON.parse(raw, (k, v) => (k === "amount" ? BigInt(v) : v)),
    ) as PortfolioEntry[];
  }
}

export class MySqlPortfolioStore implements PortfolioStore {
  private db: Database;

  constructor(db: Database) {
    this.db = db;
  }

  private async ensureUserId(address: string): Promise<string | null> {
    const lower = address.toLowerCase();
    await this.db.execute(
      `INSERT INTO users (wallet_address, created_at) VALUES (?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE wallet_address = wallet_address`,
      [lower],
    );
    const rows = await this.db.query<{ id: number }>(
      `SELECT id FROM users WHERE wallet_address = ? LIMIT 1`,
      [lower],
    );
    return rows[0]?.id?.toString() ?? null;
  }

  async recordDeposit(user: string, token: string, amount: bigint) {
    const userId = await this.ensureUserId(user);
    if (!userId) return;
    const lowerToken = token.toLowerCase();
    await this.db.execute(
      `INSERT INTO portfolios (user_id, token, amount, updated_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE amount = amount + VALUES(amount), updated_at = VALUES(updated_at)`,
      [userId, lowerToken, amount.toString()],
    );
  }

  async getPortfolio(user: string) {
    const userId = await this.ensureUserId(user);
    if (!userId) return [];
    const rows = await this.db.query<{ token: string; amount: string; updated_at: Date }>(
      `SELECT token, amount, updated_at FROM portfolios WHERE user_id = ?`,
      [userId],
    );
    return rows.map((row) => ({
      token: row.token,
      amount: BigInt(row.amount),
      lastUpdated: row.updated_at ? new Date(row.updated_at).getTime() : Date.now(),
    }));
  }
}
