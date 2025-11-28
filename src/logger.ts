import pino from "pino";

export function createLogger(env: string) {
  const isDev = env !== "production";
  return pino({
    level: isDev ? "debug" : "info",
    transport: isDev
      ? {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "SYS:standard" },
        }
      : undefined,
  });
}

export type AppLogger = ReturnType<typeof createLogger>;
