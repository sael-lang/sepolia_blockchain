# Blockchain Service Starter

TypeScript/Fastify scaffold for blockchain-facing APIs: SIWE auth, ERC20 balance + transfers, relayer-ready queues (BullMQ/Redis), and optional AI helpers.

## Stack
- Fastify + Zod for typed APIs and docs (`/docs`)
- viem for EVM RPC, ERC20 helpers, relayer client
- BullMQ (Redis) for deposits/withdrawals/rebalancing jobs
- Postgres stub (swap in Prisma/Drizzle as needed)
- Pino logging; dotenv-based config

## Setup
1. Install deps: `npm install` (or `pnpm i`/`yarn`).
2. Copy env: `cp .env.example .env` and fill values.
3. Optional infra: start Redis (`docker run -p 6379:6379 redis`) and Postgres.
4. Run dev server: `npm run dev` (listens on `0.0.0.0:3000`).
5. Open docs: `http://localhost:3000/docs`.

## Important env vars
- `RPC_URL`, `CHAIN_ID`: network RPC and chain id.
- `RELAYER_PRIVATE_KEY`: funded hot wallet for relaying (optional but required for direct sends/workers).
- `REDIS_URL`: enables queues/workers.
- `DATABASE_URL`: enables Postgres queries (currently stubbed).
- `JWT_SECRET`, `WEBHOOK_SECRET`: auth/webhook signing placeholders.
- `LLM_API_KEY`: optional provider for AI helpers.

## Endpoints (starter)
- `GET /health`
- `POST /auth/challenge` → `POST /auth/verify` (wallet signature + JWT session)
- `GET /wallets/:address/balance?token=0x...`
- `POST /withdrawals` (direct send if relayer configured, else enqueue)
- `POST /rebalances` (enqueued)
- `POST /ai/summarize` (stub; plug your LLM provider)
- `GET /vault/allowance` (auth required)
- `POST /vault/deposit` (build unsigned tx for deposit)
- `POST /vault/submit` (broadcast signed raw tx)
- `GET /portfolio` (view in-memory balances updated via event watcher)

## Jobs
Workers start automatically when `REDIS_URL` is set. They process `withdrawals`, `deposits`, and `rebalances` using the relayer wallet. Tail logs for failures and add monitoring/metrics before prod.

## Next steps
- Swap the DB stub with Prisma/Drizzle models for users/sessions/deposits/withdrawals/webhooks.
- Add webhook signing + idempotency keys, per-user spend limits, and replay protection.
- Harden SIWE flow (domains, expiration, session/JWT issuance, nonce persistence).
- Add tests (unit + integration against a local Anvil/Hardhat node) and CI.
- Replace in-memory stores (sessions, portfolio) with durable tables and caching.
