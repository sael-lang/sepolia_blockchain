import Fastify from "fastify";
import cors from "@fastify/cors";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import { AppContext } from "./types";
import { registerHealthRoutes } from "./routes/health";
import { registerAuthRoutes } from "./routes/auth";
import { registerVaultRoutes } from "./routes/vault";

export function buildServer(ctx: AppContext) {
  const app = Fastify({ logger: ctx.logger as any });

  app.register(cors, { origin: true });
  app.register(swagger, {
    openapi: {
      info: {
        title: "Blockchain Service",
        version: "0.1.0",
        description: "Typed API for deposits, withdrawals, and relayer flows",
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
          },
        },
      },
    },
  });
  app.register(swaggerUi, { routePrefix: "/docs" });

  app.register(async (instance) => {
    await registerHealthRoutes(instance);
    await registerAuthRoutes(instance, ctx);
    await registerVaultRoutes(instance, ctx);
  });

  return app;
}
