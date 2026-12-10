# AGENTS.md — api/

Guide for AI agents analyzing this directory of the Job Fit Copilot repository. Facts only.

## Role of this directory

Backend of Job Fit Copilot. It owns the database, the LLM integration (Gemini), requirement extraction, CV ingestion, and matching. The frontend lives in `../web/`.

## Current status

**Day 1 — complete.** Done: NestJS 12 scaffold; environment validation with Zod (`src/config/env.schema.ts`, fails fast, error lists key names only; includes `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL`); TypeORM connection (`src/database/`, `synchronize: false`, `autoLoadEntities: true`, migrations pending); `GET /health` via Terminus with a database ping (`src/health/`); `LlmModule` (`src/llm/`: `GoogleGenAI` client under the `GEMINI_CLIENT` DI token, `LlmService` with `generateText`, `embed`, `listModels`, typed `LlmError` with `kind`; no retries yet); smoke test `npm run smoke:gemini` (`src/scripts/smoke-gemini.ts`, real call, needs only the API key, no database). Verified with the free-tier key: generation `gemini-3.5-flash`, embeddings `gemini-embedding-001` returning 3072 dimensions. Postgres + pgvector runs via `docker compose up -d --wait` from the repository root (required for `npm run test:e2e`). Other application modules below are not implemented yet.

## Planned module layout

- `LlmModule` — Gemini client for generation and embeddings (implemented: plain text and embeddings, `LlmError` mapping); still planned: schema-validated structured output with bounded retries and explicit failure (Day 2).
- `JobsModule` — `POST /jobs`, `GET /jobs/:id`; requirement extraction and storage.
- `ProfileModule` — CV ingestion: PII redaction (phone, address, email), splitting into evidence items, embeddings stored in pgvector.
- `MatchModule` — `GET /jobs/:id/match`: vector search per requirement, LLM judgment (covered / partial / missing) citing evidence, red flags (US-only, work authorization, incompatible hours).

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
- LLM errors: `LlmService` throws `LlmError` (`kind`, `status`); its message never includes the API key or the raw SDK text. Unit tests inject a fake client via the `GEMINI_CLIENT` token and never touch the network. Model availability changes: a model can be listed yet return 404/503, so check with `npm run smoke:gemini` (ADR-014).
- NestJS Observe (shipped by the scaffold) was removed: no external telemetry service.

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
