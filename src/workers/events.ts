import { Address, Hex, isAddress } from "viem";
import { AppContext } from "../types";
import { mockVaultAbi } from "../blockchain/vaultAbi";

export function startVaultEventWatcher(ctx: AppContext) {
  const vaultAddr = ctx.config.MOCK_VAULT_ADDRESS;
  if (!vaultAddr) {
    ctx.logger.warn("MOCK_VAULT_ADDRESS missing; vault event watcher disabled");
    return () => {};
  }

  if (!isAddress(vaultAddr)) {
    ctx.logger.warn("Invalid MOCK_VAULT_ADDRESS; vault event watcher disabled");
    return () => {};
  }

  const unwatch = ctx.blockchain.publicClient.watchContractEvent({
    address: vaultAddr as Address,
    abi: mockVaultAbi,
    eventName: "Deposit",
    onLogs: async (logs) => {
      for (const log of logs) {
        const evt = log as any;
        const { user, token, amount } = (evt.args ?? {}) as {
          user?: Address;
          token?: Address;
          amount?: bigint;
        };
        if (!user || !token || amount === undefined) continue;

        await ctx.portfolioStore.recordDeposit(user, token, BigInt(amount));
        ctx.logger.info(
          { user, token, amount: amount?.toString(), tx: evt.transactionHash },
          "vault deposit detected",
        );
      }
    },
    onError: (err) => {
      ctx.logger.error({ err }, "vault event watcher error");
    },
  });

  return unwatch;
}
