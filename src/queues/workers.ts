import { Worker } from "bullmq";
import { Hex } from "viem";
import { AppContext } from "../types";
import { sendErc20Transfer, waitForTx } from "../blockchain/client";
import { DepositJob, RebalanceJob, WithdrawalJob } from "../jobs/types";

export function startWorkers(ctx: AppContext) {
  const workers: Worker[] = [];

  if (!ctx.queues.connection) {
    ctx.logger.warn("Queues disabled; workers not started");
    return workers;
  }

  if (ctx.queues.withdrawalQueue) {
    const withdrawalWorker = new Worker<WithdrawalJob>(
      "withdrawals",
      async (job) => {
        const wallet = ctx.blockchain.walletClient;
        if (!wallet) {
          throw new Error("Wallet client not configured; set RELAYER_PRIVATE_KEY");
        }

        const hash = await sendErc20Transfer(wallet, ctx.blockchain.chain, {
          token: job.data.token,
          to: job.data.to,
          amount: job.data.amount,
          decimals: job.data.decimals,
        });

        const receipt = await waitForTx(ctx.blockchain.publicClient, hash);
        return { hash, status: receipt.status };
      },
      { connection: ctx.queues.connection },
    );

    attachLogging(withdrawalWorker, ctx);
    workers.push(withdrawalWorker);
  }

  if (ctx.queues.depositQueue) {
    const depositWorker = new Worker<DepositJob>(
      "deposits",
      async (job) => {
        const receipt = await ctx.blockchain.publicClient.waitForTransactionReceipt({
          hash: job.data.txHash,
        });

        return {
          status: receipt.status,
          to: receipt.to,
        };
      },
      { connection: ctx.queues.connection },
    );

    attachLogging(depositWorker, ctx);
    workers.push(depositWorker);
  }

  if (ctx.queues.rebalanceQueue) {
    const rebalanceWorker = new Worker<RebalanceJob>(
      "rebalances",
      async (job) => {
        const wallet = ctx.blockchain.walletClient;
        if (!wallet) {
          throw new Error("Wallet client not configured; set RELAYER_PRIVATE_KEY");
        }

        const hash = await sendErc20Transfer(wallet, ctx.blockchain.chain, {
          token: job.data.token,
          to: job.data.to,
          amount: job.data.amount,
          decimals: job.data.decimals,
        });

        const receipt = await waitForTx(ctx.blockchain.publicClient, hash);
        return { hash, status: receipt.status };
      },
      { connection: ctx.queues.connection },
    );

    attachLogging(rebalanceWorker, ctx);
    workers.push(rebalanceWorker);
  }

  return workers;
}

function attachLogging(worker: Worker, ctx: AppContext) {
  worker.on("completed", (job, result) => {
    ctx.logger.info({ queue: worker.name, jobId: job.id, result }, "job completed");
  });

  worker.on("failed", (job, err) => {
    ctx.logger.error({ queue: worker.name, jobId: job?.id, err }, "job failed");
  });
}
