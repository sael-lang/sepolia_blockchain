import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(3000),
  RPC_URL: z.string().min(1, "RPC_URL is required"),
  CHAIN_ID: z.coerce.number(),
  MYSQL_URL: z.string().optional(),
  RELAYER_PRIVATE_KEY: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  WEBHOOK_SECRET: z.string().min(1, "WEBHOOK_SECRET is required"),
  LLM_API_KEY: z.string().optional(),
  MOCK_VAULT_ADDRESS: z.string().optional(),
  MOCK_TOKEN_ADDRESS: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

export const appConfig: AppConfig = envSchema.parse(process.env);
