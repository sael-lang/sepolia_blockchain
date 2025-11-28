import { appConfig } from "./config";
import { createLogger } from "./logger";
import { createBlockchainClients } from "./blockchain/client";
import { createQueues } from "./queues/setup";
import { createDb } from "./db/client";
import { MemoryNonceStore, MySqlNonceStore, RedisNonceStore } from "./auth/nonceStore";
import { buildServer } from "./server";
import { MemorySessionStore, MySqlSessionStore, RedisSessionStore } from "./auth/sessionStore";
import { MemoryPortfolioStore, MySqlPortfolioStore, RedisPortfolioStore } from "./portfolio/store";
import { startVaultEventWatcher } from "./workers/events";
import { startWorkers } from "./queues/workers";

async function main() {
  const logger = createLogger(appConfig.NODE_ENV);
  const blockchain = createBlockchainClients(appConfig);
  const queues = createQueues(appConfig, logger);
  const db = createDb(appConfig, logger);
  const redis = queues.connection;

  const hasMysql = Boolean(appConfig.MYSQL_URL);

  const nonceStore = hasMysql
    ? new MySqlNonceStore(db)
    : redis
      ? new RedisNonceStore(redis)
      : new MemoryNonceStore();
  const sessionStore = hasMysql
    ? new MySqlSessionStore(appConfig.JWT_SECRET, logger, db)
    : redis
      ? new RedisSessionStore(appConfig.JWT_SECRET, logger, redis)
      : new MemorySessionStore(appConfig.JWT_SECRET, logger);
  const portfolioStore = hasMysql
    ? new MySqlPortfolioStore(db)
    : redis
      ? new RedisPortfolioStore(redis)
      : new MemoryPortfolioStore();

  const server = buildServer({
    config: appConfig,
    logger,
    blockchain,
    queues,
    db,
    nonceStore,
    sessionStore,
    portfolioStore,
  });

  const ctx = {
    config: appConfig,
    logger,
    blockchain,
    queues,
    db,
    nonceStore,
    sessionStore,
    portfolioStore,
  };

  startVaultEventWatcher(ctx);
  startWorkers(ctx);

  const port = appConfig.PORT;
  await server.listen({ port, host: "0.0.0.0" });
  logger.info(`API listening on port ${port}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
