import { FastifyRequest, FastifyReply } from "fastify";
import { AppContext } from "../types";

export function authGuard(ctx: AppContext) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    const header = request.headers.authorization;
    if (!header) {
      reply.status(401);
      return { error: "Missing Authorization header" };
    }

    const [, token] = header.split(" ");
    if (!token) {
      reply.status(401);
      return { error: "Malformed Authorization header" };
    }

    const session = await ctx.sessionStore.verify(token);
    if (!session) {
      reply.status(401);
      return { error: "Invalid session" };
    }

    (request as any).session = session;
  };
}

declare module "fastify" {
  interface FastifyRequest {
    session?: {
      sessionId: string;
      address: string;
      userId: string;
    };
  }
}
