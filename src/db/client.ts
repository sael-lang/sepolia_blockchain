import { Pool as PgPool } from "pg";
import mysql from "mysql2/promise";
import { AppConfig } from "../config";
import { AppLogger } from "../logger";

export type Database = {
  query<T = unknown>(text: string, params?: unknown[]): Promise<T[]>;
  execute(text: string, params?: unknown[]): Promise<{ rowsAffected: number }>;
  close(): Promise<void>;
};

export function createDb(config: AppConfig, logger: AppLogger): Database {
  if (!config.MYSQL_URL && !config.DATABASE_URL) {
    logger.warn("DATABASE_URL/MYSQL_URL missing; database calls will no-op");
    return {
      async query() {
        return [];
      },
      async execute() {
        return { rowsAffected: 0 };
      },
      async close() {},
    };
  }

  if (config.MYSQL_URL) {
    const pool = mysql.createPool(config.MYSQL_URL);

    const ensureSchema = async () => {
      // Auto-create minimal tables required by the app.
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          wallet_address VARCHAR(64) NOT NULL UNIQUE,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS nonces (
          nonce VARCHAR(64) PRIMARY KEY,
          expires_at DATETIME NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS sessions (
          session_id VARCHAR(64) PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          address VARCHAR(64) NOT NULL,
          expires_at DATETIME NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS portfolios (
          user_id BIGINT UNSIGNED NOT NULL,
          token VARCHAR(64) NOT NULL,
          amount DECIMAL(64,0) NOT NULL DEFAULT 0,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (user_id, token),
          CONSTRAINT fk_portfolios_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )`);
    };
    ensureSchema()
      .then(async () => {
        try {
          await pool.query("SELECT 1");
          logger.info("MySQL connection ready");
        } catch (err) {
          logger.error({ err }, "MySQL ping failed");
        }
      })
      .catch((err) => logger.error({ err }, "failed to ensure MySQL schema"));

    return {
      async query<T>(text: string, params?: unknown[]) {
        const [rows] = await pool.query(text, params);
        return rows as T[];
      },
      async execute(text: string, params?: unknown[]) {
        const [result] = await pool.execute(text, params);
        const rowsAffected =
          "affectedRows" in (result as any) ? (result as any).affectedRows : 0;
        return { rowsAffected };
      },
      async close() {
        await pool.end();
      },
    };
  }

  const pool = new PgPool({ connectionString: config.DATABASE_URL });
  pool
    .query("SELECT 1")
    .then(() => logger.info("Postgres connection ready"))
    .catch((err) => logger.error({ err }, "Postgres ping failed"));

  return {
    async query<T>(text: string, params?: unknown[]) {
      const { rows } = await pool.query<T>(text, params);
      return rows;
    },
    async execute(text: string, params?: unknown[]) {
      const res = await pool.query(text, params);
      return { rowsAffected: res.rowCount ?? 0 };
    },
    async close() {
      await pool.end();
    },
  };
}
