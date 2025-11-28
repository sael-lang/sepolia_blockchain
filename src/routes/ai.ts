import { FastifyInstance } from "fastify";
import { z } from "zod";
import { summarizeTransactions } from "../services/ai";
import { AppContext } from "../types";

const bodySchema = z.object({
  transactions: z.array(z.string()).max(20),
});

export async function registerAiRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/ai/summarize", {
    schema: {
      tags: ["ai"],
      body: {
        type: "object",
        required: ["transactions"],
        properties: { transactions: { type: "array", items: { type: "string" }, maxItems: 20 } },
      },
      response: {
        200: {
          type: "object",
          properties: {
            summary: { type: "string" },
            error: { type: "string" },
          },
        },
      },
    },
  }, async (request, reply) => {
    const body = bodySchema.parse(request.body);

    try {
      const summary = await summarizeTransactions(body.transactions, ctx.config.LLM_API_KEY);
      return { summary };
    } catch (err) {
      ctx.logger.error({ err }, "ai summarize failed");
      reply.status(500);
      return { error: "LLM summarization failed" };
    }
  });
}
