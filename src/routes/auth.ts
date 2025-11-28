import { FastifyInstance } from "fastify";
import { Hex, toHex, verifyMessage } from "viem";
import { z } from "zod";
import { AppContext } from "../types";

const challengeSchema = z.object({
  address: z.string(),
});

const verifyBodySchema = z.object({
  address: z.string(),
  signature: z.string(),
  message: z.string(),
  nonce: z.string(),
});

const signBodySchema = z.object({
  message: z.string(),
});

export async function registerAuthRoutes(
  app: FastifyInstance,
  ctx: AppContext
) {
  app.post(
    "/auth/challenge",
    {
      schema: {
        tags: ["auth"],
        body: {
          type: "object",
          required: ["address"],
          properties: { address: { type: "string" } },
        },
        response: {
          200: {
            type: "object",
            properties: {
              message: { type: "string" },
              messageHex: { type: "string" },
              nonce: { type: "string" },
              expiresAt: { type: "string" },
            },
          },
        },
      },
    },
    async (request) => {
      const { address } = challengeSchema.parse(request.body);
      const nonce = await ctx.nonceStore.issue();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

      const message = [
        "Secure login with your wallet.",
        `Address: ${address}`,
        `Nonce: ${nonce}`,
        `Expires: ${expiresAt}`,
      ].join("\n");

      const messageHex = toHex(message);

      return { message, messageHex, nonce, expiresAt };
    }
  );

  app.post(
    "/auth/sign",
    {
      schema: {
        tags: ["auth"],
        body: {
          type: "object",
          required: ["message"],
          properties: { message: { type: "string" } },
        },
        response: {
          200: {
            type: "object",
            properties: {
              signature: { type: "string" },
              address: { type: "string" },
              error: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = signBodySchema.parse(request.body);
      const wallet = ctx.blockchain.walletClient;

      if (!wallet || !wallet.account) {
        reply.status(400);
        return { error: "Server signer not configured" };
      }

      try {
        const signature = await wallet.signMessage({
          account: wallet.account,
          message: body.message.startsWith("0x")
            ? { raw: body.message as Hex }
            : body.message,
        });

        return { signature, address: wallet.account.address };
      } catch (err) {
        ctx.logger.error({ err }, "server sign failed");
        reply.status(500);
        return { error: "Failed to sign message" };
      }
    }
  );

  app.post(
    "/auth/verify",
    {
      schema: {
        tags: ["auth"],
        body: {
          type: "object",
          required: ["address", "signature", "message", "nonce"],
          properties: {
            address: { type: "string" },
            signature: { type: "string" },
            message: { type: "string" },
            nonce: { type: "string" },
          },
        },
        response: {
          200: {
            type: "object",
            properties: {
              token: { type: "string" },
              address: { type: "string" },
            },
          },
        },
      },
    },
    async (request, reply) => {
      const body = verifyBodySchema.parse(request.body);

      const rawMessage = body.message;
      const decodedMessage = rawMessage.startsWith("0x")
        ? Buffer.from(rawMessage.slice(2), "hex").toString("utf8")
        : rawMessage;

      const nonceValid = await ctx.nonceStore.consume(body.nonce);
      if (!nonceValid) {
        reply.status(401);
        return { error: "Invalid or expired nonce" };
      }

      try {
        const candidates: (string | Hex)[] = rawMessage.startsWith("0x")
          ? [rawMessage as Hex, decodedMessage]
          : [rawMessage];

        let valid = false;
        for (const msg of candidates) {
          valid = await verifyMessage({
            address: body.address as `0x${string}`,
            message: msg,
            signature: body.signature as `0x${string}`,
          });
          if (valid) break;
        }

        if (!valid) {
          reply.status(401);
          return { error: "Signature verification failed" };
        }

        const token = await ctx.sessionStore.create(body.address);
        return { token, address: body.address };
      } catch (err) {
        ctx.logger.error({ err }, "wallet verification failed");
        reply.status(401);
        return { error: "Verification failed" };
      }
    }
  );
}
