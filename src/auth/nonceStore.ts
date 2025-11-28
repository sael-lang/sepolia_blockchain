import { randomUUID } from "crypto";
import Redis from "ioredis";
import { Database } from "../db/client";

export interface NonceStore {
  issue(): Promise<string>;
  consume(nonce: string): Promise<boolean>;
}

export class MemoryNonceStore implements NonceStore {
  private nonces = new Set<string>();
  private ttlMs: number;

  constructor(ttlMs = 5 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  async issue() {
    const nonce = randomUUID();
    this.nonces.add(nonce);
    setTimeout(() => this.nonces.delete(nonce), this.ttlMs).unref();
    return nonce;
  }

  async consume(nonce: string) {
    if (!this.nonces.has(nonce)) return false;
    this.nonces.delete(nonce);
    return true;
  }
}

export class RedisNonceStore implements NonceStore {
  private redis: Redis;
  private ttlMs: number;
  private prefix: string;

  constructor(redis: Redis, ttlMs = 5 * 60 * 1000, prefix = "nonce:") {
    this.redis = redis;
    this.ttlMs = ttlMs;
    this.prefix = prefix;
  }

  async issue() {
    const nonce = randomUUID();
    await this.redis.set(this.prefix + nonce, "1", "PX", this.ttlMs, "NX");
    return nonce;
  }

  async consume(nonce: string) {
    const key = this.prefix + nonce;
    const res =
      typeof (this.redis as any).getdel === "function"
        ? await (this.redis as any).getdel(key)
        : await this.redis.eval("local v=redis.call('GET',KEYS[1]); redis.call('DEL',KEYS[1]); return v", 1, key);
    return res !== null;
  }
}

export class MySqlNonceStore implements NonceStore {
  private db: Database;
  private ttlSeconds: number;

  constructor(db: Database, ttlSeconds = 5 * 60) {
    this.db = db;
    this.ttlSeconds = ttlSeconds;
  }

  async issue() {
    const nonce = randomUUID();
    await this.db.execute(
      `INSERT INTO nonces (nonce, expires_at) VALUES (?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND))`,
      [nonce, this.ttlSeconds],
    );
    return nonce;
  }

  async consume(nonce: string) {
    // Delete only if not expired
    const result = await this.db.execute(
      `DELETE FROM nonces WHERE nonce = ? AND expires_at > UTC_TIMESTAMP()`,
      [nonce],
    );
    return result.rowsAffected > 0;
  }
}
