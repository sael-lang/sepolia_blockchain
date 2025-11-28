import { FastifyInstance } from "fastify";
import {
  Address,
  Hex,
  encodeFunctionData,
  getAddress,
  parseUnits,
  serializeTransaction,
} from "viem";
import { z } from "zod";
import { erc20Abi } from "../blockchain/erc20Abi";
import { mockVaultAbi } from "../blockchain/vaultAbi";
import { authGuard } from "../auth/guard";
import { AppContext } from "../types";

const tokenQuerySchema = z.object({
  token: z.string().min(1, "token is required"),
  vault: z.string().optional(),
});

const depositSchema = z.object({
  amount: z.string().refine((v) => {
    const n = Number(v);
    return !Number.isNaN(n) && n > 0;
  }, "amount must be greater than 0"),
  token: z.string().optional(),
  vault: z.string().optional(),
});

const submitSchema = z.object({
  rawTx: z.string(),
});

const transferSchema = z
  .object({
    amount: z.string().optional(),
    token: z.string().optional(),
    to: z.string().optional(),
    broadcast: z.boolean().optional(),
  })
  .refine((val) => Boolean(val.amount), {
    message: "amount is required",
  })
  .refine((val) => isPositiveAmount(val.amount), {
    message: "amount must be greater than 0",
  })
  .refine((val) => Boolean(val.to), {
    message: "to is required",
  });

const isPositiveAmount = (v?: string | null) => {
  if (v === undefined || v === null) return true;
  const n = Number(v);
  return !Number.isNaN(n) && n > 0;
};

const approveSchema = z
  .object({
    amount: z.string().optional(),
    token: z.string().optional(),
    spender: z.string().optional(),
    broadcast: z.boolean().optional(),
  })
  .refine((val) => Boolean(val.amount), {
    message: "amount is required",
  })
  .refine((val) => isPositiveAmount(val.amount), {
    message: "amount must be greater than 0",
  });

const normalizeAddress = (addr?: string): Address | undefined => {
  if (!addr) return undefined;
  try {
    return getAddress(addr) as Address;
  } catch {
    return undefined;
  }
};

const serializeTxRequest = (req: any) => ({
  to: req?.to,
  data: req?.data,
  gas: req?.gas ? req.gas.toString() : undefined,
  maxFeePerGas: req?.maxFeePerGas ? req.maxFeePerGas.toString() : undefined,
  maxPriorityFeePerGas: req?.maxPriorityFeePerGas
    ? req.maxPriorityFeePerGas.toString()
    : undefined,
  value: req?.value ? req.value.toString() : undefined,
  nonce: req?.nonce,
  chainId: req?.chainId,
  account: req?.account,
  type: req?.type,
  rawTx:
    req?.chainId && req?.data && req?.to && req?.gas
      ? serializeTransaction({
          to: req.to,
          data: req.data,
          gas: BigInt(req.gas),
          maxFeePerGas: req?.maxFeePerGas
            ? BigInt(req.maxFeePerGas)
            : undefined,
          maxPriorityFeePerGas: req?.maxPriorityFeePerGas
            ? BigInt(req.maxPriorityFeePerGas)
            : undefined,
          value: req?.value ? BigInt(req.value) : undefined,
          nonce: req?.nonce ?? undefined,
          chainId: req.chainId,
          type: req?.type === "eip1559" ? "eip1559" : "eip1559",
          accessList: [],
        })
      : undefined,
});

async function buildUnsignedTx(
  ctx: AppContext,
  params: {
    to: Address;
    account: Address;
    data: Hex;
    value?: bigint;
  }
) {
  const nonce = await ctx.blockchain.publicClient.getTransactionCount({
    address: params.account,
  });
  const gas = await ctx.blockchain.publicClient.estimateGas({
    to: params.to,
    account: params.account,
    data: params.data,
    value: params.value ?? 0n,
  });

  let maxFeePerGas: bigint | undefined;
  let maxPriorityFeePerGas: bigint | undefined;
  try {
    const fees = await ctx.blockchain.publicClient.estimateFeesPerGas();
    maxFeePerGas = fees.maxFeePerGas;
    maxPriorityFeePerGas = fees.maxPriorityFeePerGas;
  } catch {
    const gasPrice = await ctx.blockchain.publicClient.getGasPrice();
    maxFeePerGas = gasPrice;
    maxPriorityFeePerGas = gasPrice;
  }

  return serializeTxRequest({
    to: params.to,
    data: params.data,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas,
    value: params.value ?? 0n,
    chainId: ctx.blockchain.chain.id,
    account: params.account,
    nonce,
    type: "eip1559",
  });
}

export async function registerVaultRoutes(
  app: FastifyInstance,
  ctx: AppContext
) {
  const guard = authGuard(ctx);

  app.get(
    "/vault/allowance",
    {
      preHandler: guard,
      schema: {
        tags: ["vault"],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: "object",
          required: ["token"],
          properties: {
            token: { type: "string" },
            vault: { type: "string" },
          },
        },
        response: {
          200: {
            type: "object",
            properties: {
              token: { type: "string" },
              vault: { type: "string" },
              owner: { type: "string" },
              allowance: { type: "string" },
              decimals: { type: "number" },
              error: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const query = tokenQuerySchema.parse(request.query);
      const owner = request.session?.address as Address | undefined;
      const tokenInput = query.token;
      const vaultInput = query.vault?.trim() || ctx.config.MOCK_VAULT_ADDRESS;

      const token = normalizeAddress(tokenInput);
      const vault = normalizeAddress(vaultInput);

      if (!owner || !token || !vault) {
        reply.status(400);
        return {
          error: "Missing owner/token/vault",
          ownerPresent: Boolean(owner),
          tokenProvided: Boolean(tokenInput),
          tokenValid: Boolean(token),
          vaultProvided: Boolean(query.vault),
          vaultEnv: Boolean(ctx.config.MOCK_VAULT_ADDRESS),
          vaultValid: Boolean(vault),
        };
      }

      try {
        const tokenCode = await ctx.blockchain.publicClient.getBytecode({
          address: token,
        });
        if (!tokenCode || tokenCode === "0x") {
          reply.status(400);
          return { error: "Token address has no contract code", token };
        }

        const [allowance, decimalsRaw] = await Promise.all([
          ctx.blockchain.publicClient.readContract({
            address: token,
            abi: erc20Abi,
            functionName: "allowance",
            args: [owner, vault],
          }),
          ctx.blockchain.publicClient.readContract({
            address: token,
            abi: erc20Abi,
            functionName: "decimals",
          }),
        ]);

        return {
          token,
          vault,
          owner,
          allowance: allowance ? String(allowance) : "0",
          decimals: Number(decimalsRaw),
        };
      } catch (err) {
        ctx.logger.error({ err }, "allowance lookup failed");
        reply.status(500);
        return { error: "Failed to fetch allowance" };
      }
    }
  );

  app.post(
    "/vault/approve",
    {
      preHandler: guard,
      schema: {
        tags: ["vault"],
        security: [{ bearerAuth: [] }],
        body: {
          type: "object",
          required: [],
          properties: {
            amount: { type: "string" },
            token: { type: "string" },
            spender: { type: "string" },
            broadcast: { type: "boolean" },
          },
        },
        response: {
          200: {
            type: "object",
            properties: {
              unsignedTx: { type: "object", additionalProperties: true },
              hash: { type: "string" },
              status: { type: "string" },
              blockNumber: { type: "string" },
              broadcasted: { type: "boolean" },
              token: { type: "string" },
              owner: { type: "string" },
              spender: { type: "string" },
              allowance: { type: "string" },
              decimals: { type: "number" },
              error: { type: "string" },
              detail: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = approveSchema.parse(request.body);
      const account = request.session?.address as Address | undefined;
      const tokenInput = body.token?.trim() || ctx.config.MOCK_TOKEN_ADDRESS;
      const spenderInput =
        body.spender?.trim() || ctx.config.MOCK_VAULT_ADDRESS;
      const broadcast = body.broadcast ?? false;

      const token = normalizeAddress(tokenInput);
      const spender = normalizeAddress(spenderInput);

      if (!account || !token || !spender) {
        reply.status(400);
        return {
          error: "Missing or invalid account/token/spender",
          tokenProvided: Boolean(body.token),
          tokenEnv: Boolean(ctx.config.MOCK_TOKEN_ADDRESS),
          spenderProvided: Boolean(body.spender),
          spenderEnv: Boolean(ctx.config.MOCK_VAULT_ADDRESS),
        };
      }

      try {
        const tokenCode = await ctx.blockchain.publicClient.getBytecode({
          address: token,
        });
        if (!tokenCode || tokenCode === "0x") {
          reply.status(400);
          return { error: "Token address has no contract code", token };
        }

        const decimalsRaw = await ctx.blockchain.publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "decimals",
        });

        const decimals = Number(decimalsRaw);
        const amount = parseUnits(body.amount!, decimals);

        const data = encodeFunctionData({
          abi: erc20Abi,
          functionName: "approve",
          args: [spender, amount],
        });

        const unsignedTx = await buildUnsignedTx(ctx, {
          to: token,
          account,
          data,
        });

        if (!broadcast) {
          return { unsignedTx, broadcasted: false };
        }

        const relayer = ctx.blockchain.walletClient;
        if (!relayer || !relayer.account) {
          reply.status(400);
          return { error: "Relayer wallet not configured for broadcast" };
        }

        if (relayer.account.address.toLowerCase() !== account.toLowerCase()) {
          reply.status(400);
          return {
            error:
              "Broadcast only allowed when session address matches relayer wallet",
            session: account,
            relayer: relayer.account.address,
          };
        }

        const hash = await relayer.writeContract({
          account: relayer.account,
          address: token,
          abi: erc20Abi,
          functionName: "approve",
          args: [spender, amount],
          chain: ctx.blockchain.chain,
        });

        const receipt =
          await ctx.blockchain.publicClient.waitForTransactionReceipt({ hash });

        const newAllowance = await ctx.blockchain.publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [account, spender],
        });

        return {
          hash,
          status: receipt.status,
          blockNumber: receipt.blockNumber?.toString(),
          broadcasted: true,
          token,
          owner: account,
          spender,
          allowance: newAllowance ? String(newAllowance) : "0",
          decimals,
        };
      } catch (err) {
        const detail =
          err && typeof err === "object" && "message" in err
            ? (err as any).message
            : String(err);
        ctx.logger.error({ err }, "approve failed");
        reply.status(500);
        return { error: "Failed to build/broadcast approve transaction", detail };
      }
    }
  );

  app.post(
    "/vault/deposit",
    {
      preHandler: guard,
      schema: {
        tags: ["vault"],
        security: [{ bearerAuth: [] }],
        body: {
          type: "object",
          required: ["amount"],
          properties: {
            amount: { type: "string" },
            token: { type: "string" },
            vault: { type: "string" },
          },
        },
        response: {
          200: {
            type: "object",
            properties: {
              unsignedTx: { type: "object", additionalProperties: true },
              metamaskTx: { type: "object", additionalProperties: true },
              error: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = depositSchema.parse(request.body);
      const account = request.session?.address as Address | undefined;
      const tokenInput = body.token?.trim() || ctx.config.MOCK_TOKEN_ADDRESS;
      const vaultInput = body.vault?.trim() || ctx.config.MOCK_VAULT_ADDRESS;

      const token = normalizeAddress(tokenInput);
      const vault = normalizeAddress(vaultInput);

      if (!account || !token || !vault) {
        reply.status(400);
        return {
          error: "Missing or invalid account/token/vault",
          tokenProvided: Boolean(body.token),
          tokenEnv: Boolean(ctx.config.MOCK_TOKEN_ADDRESS),
          vaultEnv: Boolean(ctx.config.MOCK_VAULT_ADDRESS),
        };
      }

      const relayerAddress = ctx.blockchain.walletClient?.account?.address;
      if (
        relayerAddress &&
        relayerAddress.toLowerCase() === vault.toLowerCase()
      ) {
        reply.status(400);
        return {
          error: "Vault address cannot be the relayer wallet",
          vault,
          relayer: relayerAddress,
        };
      }

      try {
        const [vaultCode, tokenCode] = await Promise.all([
          ctx.blockchain.publicClient.getBytecode({ address: vault }),
          ctx.blockchain.publicClient.getBytecode({ address: token }),
        ]);

        if (!vaultCode || vaultCode === "0x") {
          reply.status(400);
          return {
            error: "Vault address has no contract code",
            vault,
          };
        }

        if (!tokenCode || tokenCode === "0x") {
          reply.status(400);
          return {
            error: "Token address has no contract code",
            token,
          };
        }

        const decimalsRaw = await ctx.blockchain.publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "decimals",
        });

        const decimals = Number(decimalsRaw);
        const amount = parseUnits(body.amount, decimals);
        const data = encodeFunctionData({
          abi: mockVaultAbi,
          functionName: "deposit",
          args: [amount, token],
        });

        const unsignedTx = await buildUnsignedTx(ctx, {
          to: vault,
          account,
          data,
        });

        const gasHex =
          unsignedTx.gas !== undefined
            ? `0x${BigInt(unsignedTx.gas).toString(16)}`
            : undefined;
        const gasPriceHex =
          unsignedTx.maxFeePerGas !== undefined
            ? `0x${BigInt(unsignedTx.maxFeePerGas).toString(16)}`
            : undefined;

        const metamaskTx = {
          from: account,
          to: vault,
          data,
          value: "0x0",
          gas: gasHex,
          gasPrice: gasPriceHex,
        };

        ctx.logger.info({ unsignedTx, metamaskTx }, "deposit tx built");
        return { unsignedTx, metamaskTx };
      } catch (err) {
        ctx.logger.error({ err }, "deposit simulation failed");
        reply.status(500);
        const detail =
          err && typeof err === "object" && "message" in err
            ? (err as any).message
            : String(err);
        return { error: "Failed to build deposit transaction", detail };
      }
    }
  );

  app.post(
    "/vault/submit",
    {
      preHandler: guard,
      schema: {
        tags: ["vault"],
        security: [{ bearerAuth: [] }],
        body: {
          type: "object",
          required: ["rawTx"],
          properties: { rawTx: { type: "string" } },
        },
        response: {
          200: {
            type: "object",
            properties: {
              hash: { type: "string" },
              status: { type: "string" },
              blockNumber: { type: "string" },
              error: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = submitSchema.parse(request.body);

      try {
        const hash = await ctx.blockchain.publicClient.sendRawTransaction({
          serializedTransaction: body.rawTx as Hex,
        });

        const receipt =
          await ctx.blockchain.publicClient.waitForTransactionReceipt({ hash });
        return {
          hash,
          status: receipt.status,
          blockNumber: receipt.blockNumber,
        };
      } catch (err) {
        ctx.logger.error({ err }, "raw tx submission failed");
        reply.status(500);
        return { error: "Failed to submit transaction" };
      }
    }
  );

  app.post(
    "/token/transfer",
    {
      preHandler: guard,
      schema: {
        tags: ["vault"],
        security: [{ bearerAuth: [] }],
        body: {
          type: "object",
          required: [],
          properties: {
            amount: { type: "string" },
            token: { type: "string" },
            to: { type: "string" },
            broadcast: { type: "boolean" },
          },
        },
        response: {
          200: {
            type: "object",
            properties: {
              unsignedTx: { type: "object", additionalProperties: true },
              hash: { type: "string" },
              status: { type: "string" },
              blockNumber: { type: "string" },
              broadcasted: { type: "boolean" },
              error: { type: "string" },
              detail: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = transferSchema.parse(request.body);
      const account = request.session?.address as Address | undefined;
      const tokenInput = body.token?.trim() || ctx.config.MOCK_TOKEN_ADDRESS;
      const toInput = body.to?.trim();
      const broadcast = body.broadcast ?? false;

      const token = normalizeAddress(tokenInput);
      const to = normalizeAddress(toInput);

      if (!account || !token || !to) {
        reply.status(400);
        return {
          error: "Missing or invalid account/token/to",
          tokenProvided: Boolean(body.token),
          tokenEnv: Boolean(ctx.config.MOCK_TOKEN_ADDRESS),
          toProvided: Boolean(body.to),
        };
      }

      try {
        const tokenCode = await ctx.blockchain.publicClient.getBytecode({
          address: token,
        });
        if (!tokenCode || tokenCode === "0x") {
          reply.status(400);
          return { error: "Token address has no contract code", token };
        }

        const decimalsRaw = await ctx.blockchain.publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "decimals",
        });
        const decimals = Number(decimalsRaw);
        const amount = parseUnits(body.amount!, decimals);

        const data = encodeFunctionData({
          abi: erc20Abi,
          functionName: "transfer",
          args: [to, amount],
        });

        const unsignedTx = await buildUnsignedTx(ctx, {
          to: token,
          account,
          data,
        });

        if (!broadcast) {
          return { unsignedTx, broadcasted: false };
        }

        const relayer = ctx.blockchain.walletClient;
        if (!relayer || !relayer.account) {
          reply.status(400);
          return { error: "Relayer wallet not configured for broadcast" };
        }

        if (relayer.account.address.toLowerCase() !== account.toLowerCase()) {
          reply.status(400);
          return {
            error:
              "Broadcast only allowed when session address matches relayer wallet",
            session: account,
            relayer: relayer.account.address,
          };
        }

        const hash = await relayer.writeContract({
          account: relayer.account,
          address: token,
          abi: erc20Abi,
          functionName: "transfer",
          args: [to, amount],
          chain: ctx.blockchain.chain,
        });

        const receipt =
          await ctx.blockchain.publicClient.waitForTransactionReceipt({ hash });
        return {
          hash,
          status: receipt.status,
          blockNumber: receipt.blockNumber?.toString(),
          broadcasted: true,
        };
      } catch (err) {
        const detail =
          err && typeof err === "object" && "message" in err
            ? (err as any).message
            : String(err);
        ctx.logger.error({ err }, "transfer failed");
        reply.status(500);
        return { error: "Failed to build/broadcast transfer transaction", detail };
      }
    }
  );

  app.get(
    "/portfolio",
    {
      preHandler: guard,
      schema: {
        tags: ["vault"],
        security: [{ bearerAuth: [] }],
        response: {
          200: {
            type: "object",
            properties: {
              address: { type: "string" },
              balances: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    token: { type: "string" },
                    amount: { type: "string" },
                    lastUpdated: { type: "number" },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (request) => {
      const address = request.session?.address;
      const balances = await ctx.portfolioStore.getPortfolio(address ?? "");
      return {
        address,
        balances: balances.map((b) => ({
          token: b.token,
          amount: b.amount.toString(),
          lastUpdated: b.lastUpdated,
        })),
      };
    }
  );
}
