import { Queue } from "bullmq";
import Redis from "ioredis";
import { AppConfig } from "../config";
import { AppLogger } from "../logger";
import { DepositJob, RebalanceJob, WithdrawalJob } from "../jobs/types";

export type Queues = {
  connection?: Redis;
  depositQueue?: Queue<DepositJob>;
  withdrawalQueue?: Queue<WithdrawalJob>;
  rebalanceQueue?: Queue<RebalanceJob>;
};

export function createQueues(config: AppConfig, logger: AppLogger): Queues {
  if (!config.REDIS_URL) {
    logger.warn("REDIS_URL missing; queues disabled");
    return {};
  }

  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  connection.on("ready", () => logger.info("Redis connection ready"));
  connection.on("error", (err) => logger.error({ err }, "Redis error"));
  connection.ping().catch((err) => logger.error({ err }, "Redis ping failed"));

  const depositQueue = new Queue<DepositJob>("deposits", { connection });
  const withdrawalQueue = new Queue<WithdrawalJob>("withdrawals", { connection });
  const rebalanceQueue = new Queue<RebalanceJob>("rebalances", { connection });

  return { connection, depositQueue, withdrawalQueue, rebalanceQueue };
}
