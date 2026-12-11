# AGENTS.md — api/

Guide for AI agents analyzing this directory of the Job Fit Copilot repository. Facts only.

## Role of this directory

Backend of Job Fit Copilot. It owns the database, the LLM integration (Gemini), requirement extraction, CV ingestion, and matching. The frontend lives in `../web/`.

## Current status

**Day 2 — complete.** Day 1: NestJS 12 scaffold; environment validation with Zod (`src/config/env.schema.ts`, fails fast, error lists key names only; includes `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL`, `NODE_ENV`, `LLM_PLAYGROUND_ENABLED`, `RUN_MIGRATIONS_ON_START`); TypeORM connection (`src/database/`, `synchronize: false`, `autoLoadEntities: true`); `GET /health` via Terminus with a database ping (`src/health/`); `LlmModule` (`src/llm/`); smoke test `npm run smoke:gemini`. Day 2: `LlmService.generateJson` (Zod schema → Gemini JSON schema, bounded retries for `rate_limited`/`unavailable`, one repair attempt, `LlmError('invalid_output')`, model name in error messages; ADR-016); `JobsModule` (`src/jobs/`: `JobRequirementsSchema`, `JobExtractionService` with untrusted-posting prompt and quote grounding check (ADR-017), `Job` entity, `JobsService`, `JobsController`); TypeORM migrations (`src/database/migrations/`, CLI data source `src/database/data-source.ts`, npm scripts `migration:*`, optional `RUN_MIGRATIONS_ON_START`; ADR-018); 5 synthetic fixtures with expected key facts in `test/fixtures/jobs/` and `npm run extract:fixtures` (real Gemini run, no database). Verified with the free-tier key: all 5 fixtures matched their expected facts. Postgres + pgvector runs via `docker compose up -d --wait` from the repository root (required for `npm run test:e2e` and for the migrations). Not implemented yet: CV ingestion and matching. The dev-only LLM playground (see Endpoints) predates Day 2.

## Endpoints (implemented)

- `GET /health` — Terminus with a database ping.
- `POST /jobs` `{ text }` (trimmed, 200–20000 chars) → `201 { id, requirements, meta: { model, droppedUngrounded, elapsedMs } }`; `400` invalid body; LLM errors through `LlmErrorFilter` (`rate_limited` 429; `unavailable`, `invalid_request`, `empty_response`, `invalid_output` 502; `unknown` 500).
- `GET /jobs/:id` → `200 { id, requirements, model, createdAt }`, `404` unknown id, `400` invalid uuid. The raw posting text is stored in the `jobs` table but not returned.
- `POST /llm/generate` `{ prompt }` (trimmed, 1–4000 chars) → `200 { model, text, elapsedMs }`.
- `POST /llm/embed` `{ texts }` (1–8 items, 1–2000 chars each) → `200 { model, count, dimension, preview }`; `preview` is the first 5 numbers of the first vector only, never full vectors.
- `GET /llm/models` → `200 { count, models: [{ name, supportedActions }] }`, only models supporting `generateContent` or `embedContent`.
- The `/llm/*` routes are the **LLM playground** (`src/llm/llm.controller.ts`, ADR-015), unauthenticated and meant for Postman/curl. `PlaygroundGuard` (`src/llm/playground.guard.ts`) answers 404 as if the route did not exist when `NODE_ENV=production` unless `LLM_PLAYGROUND_ENABLED=true`. Bodies are validated with Zod through `StandardSchemaValidationPipe` (`@Body({ schema })`), failures return 400 listing the fields. `LlmErrorFilter` (`src/llm/llm-error.filter.ts`) maps `LlmError` to `{ statusCode, error: 'llm_error', kind, message }`: rate_limited 429; unavailable, invalid_request, empty_response 502; unknown 500.
- Postman collection: `postman/job-fit-copilot.postman_collection.json` (variable `baseUrl`, no keys). Controller tests use Supertest with a fake `LlmService` (`src/llm/llm.controller.spec.ts`), no database or network.
- Env additions: `NODE_ENV` (`development|test|production`, default `development`) and `LLM_PLAYGROUND_ENABLED` (`true|false`, default `false`).

## Module layout

- `LlmModule` (implemented) — Gemini client for generation and embeddings; `generateJson` for schema-validated output with bounded retries and one repair attempt; `LlmError` kinds `rate_limited`, `unavailable`, `invalid_request`, `empty_response`, `invalid_output`, `unknown`; dev-only playground controller.
- `JobsModule` (implemented, Day 2) — `src/jobs/`: `job-requirements.schema.ts` (Zod single source of truth), `job-extraction.service.ts` (prompt + `generateJson` + grounding), `grounding.ts`, `job.entity.ts`, `jobs.service.ts`, `jobs.controller.ts`, `fixture-expectations.ts` (compares an extraction with `test/fixtures/jobs/*.expected.json`).
- `DatabaseModule` — `src/database/`: `typeorm.options.ts` (shared by app and CLI), `data-source.ts` (TypeORM CLI, reads `DATABASE_URL`), `migrations/` (explicit list in `migrations/index.ts`; add new migrations there).
- `ProfileModule` (planned) — CV ingestion: PII redaction (phone, address, email), splitting into evidence items, embeddings stored in pgvector.
- `MatchModule` (planned) — `GET /jobs/:id/match`: vector search per requirement, LLM judgment (covered / partial / missing) citing evidence, red flags (US-only, work authorization, incompatible hours).

## Tech stack (planned)

NestJS, TypeScript (strict), TypeORM with raw SQL for vector operations, Postgres + pgvector, Gemini free tier, Docker Compose (`docker-compose.yml` at the repository root; see ADR-011 in [`../docs/DECISIONS.md`](../docs/DECISIONS.md)).

## Framework notes (NestJS 12)

- This NestJS version may be newer than an agent's training data: https://docs.nestjs.com/llms.txt indexes the docs (one markdown page per chapter).
- ESM only: relative imports end in `.js`, `__dirname` does not exist (use `import.meta.dirname`).
- Tests run on Vitest (`npm test`, `npm run test:e2e`): mocks are `vi.fn()`, not `jest.fn()`. Unit tests sit beside the code as `*.spec.ts`; e2e tests in `test/`.
- Prefer first-party packages before third-party ones: `@nestjs/config`, `@nestjs/terminus` (health), `@nestjs/typeorm`, `@nestjs/swagger`, `@nestjs/resilience` (retries/timeouts), `@nestjs/throttler`.
- Official NestJS agent skills are vendored in `.agents/skills/` (and `.claude/skills/` for Claude Code); `CLAUDE.md` points to this file.
- Lint with oxlint (`npm run lint`), format with Prettier (`npm run format`).
- Vitest runs with `globals: true`, so specs use Jest-style `describe`/`it`/`expect` without imports.
- LLM errors: `LlmService` throws `LlmError` (`kind`, `status`); its message holds the operation, model name, kind and status, and never the API key or the raw SDK text. Gemini accepts only a subset of JSON Schema (`toGeminiJsonSchema` strips the rest, including numeric bounds and array limits that cause HTTP 400 "too many states"); Zod validates every constraint on the answer. Unit tests inject a fake client via the `GEMINI_CLIENT` token and never touch the network. Model availability changes: a model can be listed yet return 404/503, so check with `npm run smoke:gemini` (ADR-014).
- NestJS Observe (shipped by the scaffold) was removed: no external telemetry service.

- Schema changes only through migrations (`synchronize` stays off): `DATABASE_URL=... npm run migration:run`; the scripts run the TypeORM CLI against `dist/` (decorators do not run with Node type stripping). `npm run migration:generate` reporting "No changes" proves entities and migrations agree.
- `npm run extract:fixtures` makes real Gemini calls (5, free tier); unit tests never do. Shared test helper: `test/support/valid-requirements.ts`.

## Conventions

- TypeScript in strict mode.
- Tests alongside behavior; evals built from real job postings gate prompt changes.
- Conventional Commits.
- No secrets in git: `.env` is ignored; the `.env.example` template is committed.
- CV text is redacted of PII before being sent to Gemini.

## How it is built

The author directs AI coding agents using written specs, small tasks and review loops; generated code is reviewed and tested by the author before acceptance.

## Repository context

Plan, decisions and the repository-level agent guide: [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
