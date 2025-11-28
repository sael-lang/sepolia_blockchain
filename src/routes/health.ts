import { FastifyInstance } from "fastify";

export async function registerHealthRoutes(app: FastifyInstance) {
  app.get("/health", { schema: { tags: ["system"], response: { 200: { type: "object", properties: { status: { type: "string" } } } } } }, async () => ({
    status: "ok",
  }));
}
