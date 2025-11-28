import { AppConfig } from "./config";
import { AppLogger } from "./logger";
import { BlockchainClients } from "./blockchain/client";
import { Queues } from "./queues/setup";
import { Database } from "./db/client";
import { NonceStore } from "./auth/nonceStore";
import { SessionStore } from "./auth/sessionStore";
import { PortfolioStore } from "./portfolio/store";

export type AppContext = {
  config: AppConfig;
  logger: AppLogger;
  blockchain: BlockchainClients;
  queues: Queues;
  db: Database;
  nonceStore: NonceStore;
  sessionStore: SessionStore;
  portfolioStore: PortfolioStore;
};
