import jwt from "jsonwebtoken";
import { randomUUID } from "crypto";
import Redis from "ioredis";
import { AppLogger } from "../logger";
import { Database } from "../db/client";

export type SessionPayload = {
  sessionId: string;
  address: string;
  userId: string;
};

export interface SessionStore {
  create(address: string): Promise<string>;
  verify(token: string): Promise<SessionPayload | null>;
  revoke(sessionId: string): Promise<void>;
}

export class MemorySessionStore implements SessionStore {
  private secret: string;
  private logger: AppLogger;
  private sessions = new Map<string, string>(); // sessionId -> address
  private walletToSession = new Map<string, string>(); // address -> sessionId
  private expiresInSeconds: number;

  constructor(secret: string, logger: AppLogger, expiresInSeconds = 24 * 60 * 60) {
    this.secret = secret;
    this.logger = logger;
    this.expiresInSeconds = expiresInSeconds;
  }

  async create(address: string): Promise<string> {
    const lower = address.toLowerCase();

    // Ensure a wallet maps to a single session.
    const existing = this.walletToSession.get(lower);
    if (existing) {
      this.sessions.delete(existing);
      this.walletToSession.delete(lower);
    }

    const sessionId = randomUUID();
    this.sessions.set(sessionId, lower);
    this.walletToSession.set(lower, sessionId);

    const token = jwt.sign(
      { sessionId, address: lower, userId: lower } satisfies SessionPayload,
      this.secret,
      { expiresIn: this.expiresInSeconds },
    );

    return token;
  }

  async verify(token: string): Promise<SessionPayload | null> {
    try {
      const decoded = jwt.verify(token, this.secret) as SessionPayload;
      const address = this.sessions.get(decoded.sessionId);
      if (!address || address !== decoded.address.toLowerCase()) {
        return null;
      }
      return { sessionId: decoded.sessionId, address, userId: decoded.userId };
    } catch (err) {
      this.logger.warn({ err }, "session verification failed");
      return null;
    }
  }

  async revoke(sessionId: string): Promise<void> {
    const address = this.sessions.get(sessionId);
    if (address) {
      this.walletToSession.delete(address);
    }
    this.sessions.delete(sessionId);
  }
}

export class RedisSessionStore implements SessionStore {
  private secret: string;
  private logger: AppLogger;
  private expiresInSeconds: number;
  private redis: Redis;
  private prefix: string;

  constructor(secret: string, logger: AppLogger, redis: Redis, expiresInSeconds = 24 * 60 * 60, prefix = "session:") {
    this.secret = secret;
    this.logger = logger;
    this.redis = redis;
    this.expiresInSeconds = expiresInSeconds;
    this.prefix = prefix;
  }

  private sessionKey(sessionId: string) {
    return `${this.prefix}id:${sessionId}`;
  }

  private walletKey(address: string) {
    return `${this.prefix}wallet:${address.toLowerCase()}`;
  }

  async create(address: string): Promise<string> {
    const lower = address.toLowerCase();
    const existingSessionId = await this.redis.get(this.walletKey(lower));
    if (existingSessionId) {
      await this.redis.del(this.sessionKey(existingSessionId));
    }

    const sessionId = randomUUID();
    const token = jwt.sign(
      { sessionId, address: lower, userId: lower } satisfies SessionPayload,
      this.secret,
      { expiresIn: this.expiresInSeconds },
    );

    await this.redis
      .multi()
      .set(this.sessionKey(sessionId), lower, "EX", this.expiresInSeconds)
      .set(this.walletKey(lower), sessionId, "EX", this.expiresInSeconds)
      .exec();

    return token;
  }

  async verify(token: string): Promise<SessionPayload | null> {
    try {
      const decoded = jwt.verify(token, this.secret) as SessionPayload;
      const storedAddress = await this.redis.get(this.sessionKey(decoded.sessionId));
      if (!storedAddress || storedAddress !== decoded.address.toLowerCase()) {
        return null;
      }
      return { sessionId: decoded.sessionId, address: storedAddress, userId: decoded.userId };
    } catch (err) {
      this.logger.warn({ err }, "session verification failed");
      return null;
    }
  }

  async revoke(sessionId: string): Promise<void> {
    const address = await this.redis.get(this.sessionKey(sessionId));
    if (address) {
      await this.redis.del(this.walletKey(address));
    }
    await this.redis.del(this.sessionKey(sessionId));
  }
}

export class MySqlSessionStore implements SessionStore {
  private secret: string;
  private logger: AppLogger;
  private expiresInSeconds: number;
  private db: Database;

  constructor(secret: string, logger: AppLogger, db: Database, expiresInSeconds = 24 * 60 * 60) {
    this.secret = secret;
    this.logger = logger;
    this.db = db;
    this.expiresInSeconds = expiresInSeconds;
  }

  private async ensureUser(address: string): Promise<{ userId: string }> {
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
    const userId = rows[0]?.id?.toString() ?? lower;
    return { userId };
  }

  async create(address: string): Promise<string> {
    const lower = address.toLowerCase();
    const { userId } = await this.ensureUser(lower);

    // Only one session per user/wallet
    await this.db.execute(`DELETE FROM sessions WHERE user_id = ?`, [userId]);

    const sessionId = randomUUID();
    const token = jwt.sign(
      { sessionId, address: lower, userId } satisfies SessionPayload,
      this.secret,
      { expiresIn: this.expiresInSeconds },
    );

    await this.db.execute(
      `INSERT INTO sessions (session_id, user_id, address, expires_at)
       VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))`,
      [sessionId, userId, lower, this.expiresInSeconds],
    );

    return token;
  }

  async verify(token: string): Promise<SessionPayload | null> {
    try {
      const decoded = jwt.verify(token, this.secret) as SessionPayload;
      const rows = await this.db.query<{ address: string; user_id: number }>(
        `SELECT address, user_id FROM sessions WHERE session_id = ? AND expires_at > UTC_TIMESTAMP() LIMIT 1`,
        [decoded.sessionId],
      );
      const row = rows[0];
      if (!row) return null;
      if (row.address !== decoded.address.toLowerCase()) return null;
      return { sessionId: decoded.sessionId, address: row.address, userId: row.user_id?.toString() ?? decoded.userId };
    } catch (err) {
      this.logger.warn({ err }, "session verification failed");
      return null;
    }
  }

  async revoke(sessionId: string): Promise<void> {
    await this.db.execute(`DELETE FROM sessions WHERE session_id = ?`, [sessionId]);
  }
}
