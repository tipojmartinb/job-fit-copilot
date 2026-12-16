# AGENTS.md — api/

Guide for AI agents analyzing this directory of the Job Fit Copilot repository. Facts only.

## Role of this directory

Backend of Job Fit Copilot. It owns the database, the LLM integration (Gemini), requirement extraction, CV ingestion, and matching. The frontend lives in `../web/`.

## Current status

**MVP feature-complete (Days 1–7), plus the profile preview and the per-candidate recent list.** Later additions are listed after the day summaries below: model fallback (ADR-026), evals (`npm run eval`, ADR-027), `POST /profile/cv/preview` (ADR-028) and `GET /jobs?candidateId=` (ADR-029). Day 5 added CORS restricted to one configured origin (`WEB_ORIGIN`, default `http://localhost:3000`; `src/config/cors.ts`, `enableWebCors(app)` called in `main.ts`; ADR-025) and the list endpoints for the UI (`GET /profile`, `GET /jobs`); the UI lives in `../web/` (ADR-024). Day 1: NestJS 12 scaffold; environment validation with Zod (`src/config/env.schema.ts`, fails fast, error lists key names only; includes `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL`, `NODE_ENV`, `LLM_PLAYGROUND_ENABLED`, `RUN_MIGRATIONS_ON_START`); TypeORM connection (`src/database/`, `synchronize: false`, `autoLoadEntities: true`); `GET /health` via Terminus with a database ping (`src/health/`); `LlmModule` (`src/llm/`); smoke test `npm run smoke:gemini`. Day 2: `LlmService.generateJson` (Zod schema → Gemini JSON schema, bounded retries for `rate_limited`/`unavailable`, one repair attempt, `LlmError('invalid_output')`, model name in error messages; ADR-016); `JobsModule` (`src/jobs/`: `JobRequirementsSchema`, `JobExtractionService` with untrusted-posting prompt and quote grounding check (ADR-017), `Job` entity, `JobsService`, `JobsController`); TypeORM migrations (`src/database/migrations/`, CLI data source `src/database/data-source.ts`, npm scripts `migration:*`, optional `RUN_MIGRATIONS_ON_START`; ADR-018); 5 synthetic fixtures with expected key facts in `test/fixtures/jobs/` and `npm run extract:fixtures` (real Gemini run, no database). Verified with the free-tier key: all 5 fixtures matched their expected facts. Postgres + pgvector runs via `docker compose up -d --wait` from the repository root (required for `npm run test:e2e` and for the migrations). Day 3: `ProfileModule` (`src/profile/`): `redact()` PII redaction (emails, URLs, phones, caller terms; ADR-020), `chunkCv()` evidence chunking, `LlmService.embed(texts, { taskType })` with `RETRIEVAL_DOCUMENT` / `RETRIEVAL_QUERY` and groups of 50, `Candidate` and `Evidence` entities with the `candidates` / `evidence` tables (`vector(3072)`, exact cosine search, no vector index; ADR-019), `ProfileService` (ingest in one transaction, same `label` replaces), `/profile/*` endpoints and the `npm run ingest:cv` CLI. Verified with the real free-tier Gemini on a synthetic CV (4 of 4 queries ranked the expected item first). Day 4: `MatchingModule` (`src/matching/`): `POST /jobs/:jobId/match` computes and stores, `GET /jobs/:jobId/match?candidateId=` reads the latest (ADR-023); ONE `embed` call (`RETRIEVAL_QUERY`) and ONE `generateJson` judgment call per match (ADR-021); pure deterministic `computeFlags` (`flags.ts`, `timezone.ts`, `countries.ts`), `scoreVerdicts`/`recommend` (`scoring.ts`) (ADR-022); `Match` entity and `matches` table; candidate attributes (`country_code`, `authorized_countries`, `utc_offset_minutes`) on `candidates`, set through `POST /profile/cv` (`profile`) or `PATCH /profile/:candidateId`; `npm run match:fixtures` (real run on the synthetic fixtures: all 5 expectations met, US-only fixtures blocked and `skip`, LATAM fixtures without blockers, the EST fixture with a `timezone_overlap` info flag; see `../docs/PLAN.md`). The dev-only LLM playground (see Endpoints) predates Day 2.

## Endpoints (implemented)

- `GET /profile` → `200 { candidates: [{ id, label, evidenceCount, createdAt }] }`, newest first; no CV text, attributes or vectors (`ProfileService.listCandidates`, one `LEFT JOIN` count).
- `GET /jobs` → `200 { jobs: [{ id, title, company, createdAt }] }`, latest 20, newest first; `title` / `company` come from the stored `requirements` JSON; no posting text (`JobsService.listRecent`). With `?candidateId=<uuid>` every job also carries `match`: that candidate's latest stored `{ recommendation, score }` (`score` is `scorePct`, or `null` when nothing could be scored) or `null` when it was never matched; `400` for an invalid uuid; the response is unchanged without the parameter (ADR-029).
- CORS: only `WEB_ORIGIN` (one-item `origin` list, so other origins get no `Access-Control-Allow-Origin`), methods GET/POST/PATCH/DELETE, header `Content-Type`; no credentials. Requests without `Origin` are unaffected.
- `GET /health` — Terminus with a database ping.
- `POST /jobs/:jobId/match` `{ candidateId (uuid) }` → `201 { matchId, jobId, candidateId, flags: [{ code, severity, message, source }], requirements: [{ index, name, category, importance, minYears, verdict, rationale, citedEvidenceIds, evidence: [{ id, source, text, distance }] }], summary: { covered, partial, missing, scorePct, recommendation }, meta: { model, elapsedMs, downgradedUngrounded } }`; computes and stores; `400` invalid ids/body, `404` unknown job or candidate (before any LLM call), LLM errors through `LlmErrorFilter`, nothing stored on failure.
- `GET /jobs/:jobId/match?candidateId=<uuid>` → `200` latest stored result (same shape), `404` none stored or unknown job/candidate, `400` invalid or missing ids; no LLM call, no side effects.
- `PATCH /profile/:candidateId` `{ countryCode?, authorizedCountries?, utcOffsetMinutes? }` (at least one; `null` or `[]` clears) → `200 { candidateId, countryCode, authorizedCountries, utcOffsetMinutes }`, `404` unknown, `400` invalid. `POST /profile/cv` accepts the same fields in `profile`.
- `POST /jobs` `{ text }` (trimmed, 200–20000 chars) → `201 { id, requirements, meta: { model, droppedUngrounded, elapsedMs } }`; `400` invalid body; LLM errors through `LlmErrorFilter` (`rate_limited` 429; `unavailable`, `invalid_request`, `empty_response`, `invalid_output` 502; `unknown` 500).
- `GET /jobs/:id` → `200 { id, requirements, model, createdAt }`, `404` unknown id, `400` invalid uuid. The raw posting text is stored in the `jobs` table but not returned.
- `POST /profile/cv/preview` (same body as `POST /profile/cv`) → `200 { redactedText, redactions: { email, phone, url, term }, chunkCount }`: redacts and chunks only, with no embedding, no LLM call and no database write (ADR-028).
- `POST /profile/cv` `{ label (1–80), text (200–30000, trimmed), redactTerms? (≤ 20 × 1–200) }` → `201 { candidateId, chunks, redactions: { email, phone, url, term } }` (counts only); same `label` replaces its evidence; `400` invalid body (messages never echo text or terms); LLM errors through `LlmErrorFilter`.
- `GET /profile/:candidateId/evidence` → `200 { count, evidence: [{ id, source, text }] }` (CV order, no vectors), `404` unknown, `400` invalid uuid.
- `POST /profile/:candidateId/search` `{ query (1–500), limit? (1–10, default 3) }` → `200 { results: [{ id, source, text, distance }] }`, cosine distance ascending; the query is redacted and embedded as `RETRIEVAL_QUERY`.
- `DELETE /profile/:candidateId` → `204` (evidence cascades), `404` unknown, `400` invalid uuid.
- `POST /llm/generate` `{ prompt }` (trimmed, 1–4000 chars) → `200 { model, text, elapsedMs }`.
- `POST /llm/embed` `{ texts }` (1–8 items, 1–2000 chars each) → `200 { model, count, dimension, preview }`; `preview` is the first 5 numbers of the first vector only, never full vectors.
- `GET /llm/models` → `200 { count, models: [{ name, supportedActions }] }`, only models supporting `generateContent` or `embedContent`.
- The `/llm/*` routes are the **LLM playground** (`src/llm/llm.controller.ts`, ADR-015), unauthenticated and meant for Postman/curl. `PlaygroundGuard` (`src/llm/playground.guard.ts`) answers 404 as if the route did not exist when `NODE_ENV=production` unless `LLM_PLAYGROUND_ENABLED=true`. Bodies are validated with Zod through `StandardSchemaValidationPipe` (`@Body({ schema })`), failures return 400 listing the fields. `LlmErrorFilter` (`src/llm/llm-error.filter.ts`) maps `LlmError` to `{ statusCode, error: 'llm_error', kind, message }`: rate_limited 429; unavailable, invalid_request, empty_response 502; unknown 500.
- Postman collection: `postman/job-fit-copilot.postman_collection.json` (variable `baseUrl`, no keys). Controller tests use Supertest with a fake `LlmService` (`src/llm/llm.controller.spec.ts`), no database or network.
- Env additions (Day 5): `WEB_ORIGIN` (`http(s)` URL, normalized to an origin, default `http://localhost:3000`, never `*`). Earlier: `NODE_ENV` (`development|test|production`, default `development`) and `LLM_PLAYGROUND_ENABLED` (`true|false`, default `false`).

## Module layout

- `LlmModule` (implemented) — Gemini client for generation and embeddings; `generateJson` for schema-validated output with bounded retries and one repair attempt; `LlmError` kinds `rate_limited`, `unavailable`, `not_found`, `invalid_request`, `empty_response`, `invalid_output`, `unknown`; optional model fallback (`GEMINI_FALLBACK_MODELS`: after a model exhausts its retries on `rate_limited`, `unavailable` or `not_found`, the next one is tried; never for invalid input or auth; ADR-026); dev-only playground controller.
- `JobsModule` (implemented, Day 2) — `src/jobs/`: `job-requirements.schema.ts` (Zod single source of truth), `job-extraction.service.ts` (prompt + `generateJson` + grounding), `grounding.ts`, `job.entity.ts`, `jobs.service.ts`, `jobs.controller.ts`, `fixture-expectations.ts` (compares an extraction with `test/fixtures/jobs/*.expected.json`).
- `src/config/` — `env.schema.ts` (Zod env validation, key names only in errors) and `cors.ts` (`corsOptions`, `enableWebCors`; unit-tested with Supertest in `cors.spec.ts` and against the real app in `test/cors.e2e-spec.ts`).
- `DatabaseModule` — `src/database/`: `typeorm.options.ts` (shared by app and CLI), `data-source.ts` (TypeORM CLI, reads `DATABASE_URL`), `migrations/` (explicit list in `migrations/index.ts`; add new migrations there).
- `ProfileModule` (implemented, Day 3) — `src/profile/`: `pii-redactor.ts` (pure `redact(text, { terms })` → `{ text, counts }`), `cv-chunker.ts` (pure `chunkCv(text)` → `{ source, text }[]`), `candidate.entity.ts`, `evidence.entity.ts` (the `embedding` column is mapped only so `migration:generate` sees no drift; `select/insert/update: false`), `profile.service.ts` (`ingestCv`, `listEvidence`, `search`, `remove`; raw parameterized SQL with `::vector` for vectors), `profile.controller.ts`. CLI: `src/scripts/ingest-cv.ts` (+ `ingest-cv.args.ts`), `npm run ingest:cv -- <file> --label <label> [--redact "term" ...] [--country <ISO2>] [--authorized <ISO2> ...] [--utc-offset-minutes <n>]`; real CV text files live in the git-ignored `api/data/`.
- `MatchingModule` (implemented, Day 4) — `src/matching/`: `matching.service.ts` (`match`, `findLatest`; reuses `JobsService.findOne`, `ProfileService.getProfile` and `ProfileService.searchByVector`), `judgment.ts` (per-call Zod schema requiring one judgment per index, delimited-data prompt, citation grounding), `flags.ts` + `timezone.ts` + `countries.ts` (deterministic flags; the time zone table is documented in `timezone.ts`, DST is approximated), `scoring.ts`, `match.entity.ts`, `matching.controller.ts`, `fixture-checks.ts` (expectations used by `npm run match:fixtures`, `src/scripts/match-fixtures.ts`). Candidate attributes live in `src/profile/profile-attributes.ts` (Zod schema shared by the endpoints and `ingest:cv`).

## Tech stack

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
- Privacy rule: nothing derived from a CV or a search query reaches Gemini without going through `redact()` first; never log or return CV text or `redactTerms`; tests and real runs use only the synthetic CV `test/fixtures/cv/synthetic-cv.txt` (`test/support/synthetic-cv.ts` lists its fake PII strings). `test/support/fake-embeddings.ts` gives deterministic 3072-dimension vectors for e2e tests. The `evidence.embedding` column has no vector index on purpose (3072 > 2000 dimensions, ADR-019).
- `npm run ingest:cv` and the real-run searches make real Gemini calls (free tier); unit and e2e tests never do.
- `npm run match:fixtures` makes real Gemini calls (3 per fixture: extraction, one query-embedding batch, one judgment; synthetic data only; needs a candidate ingested with `npm run ingest:cv`, label `synthetic-alex` by default; it deletes the jobs and matches it creates unless `--keep`). Free-tier quota for the configured model can run out (429/503): re-run later or override `GEMINI_MODEL` for that one run.
- `npm run eval` makes real Gemini calls and spends free-tier quota (8 synthetic fixtures against the candidate `synthetic-alex`; thresholds: flags precision and recall 100%, recommendation accuracy at least 80%; exit code 0 passes, 1 fails the thresholds, 2 is a setup error; options `--fixture`, `--json`; verdict-level results are indicative only). Code in `src/scripts/eval*.ts`, extra fixtures in `test/fixtures/jobs/eval/`.
- `npm run extract:fixtures` makes real Gemini calls (5, free tier); unit tests never do. Shared test helper: `test/support/valid-requirements.ts`.

## Conventions

- TypeScript in strict mode.
- Tests alongside behavior; `npm run eval` (synthetic fixtures modeled on real postings, ADR-027) gates prompt changes.
- Conventional Commits.
- No secrets in git: `.env` is ignored; the `.env.example` template is committed.
- CV text is redacted of PII before being sent to Gemini.

## How it is built

The author directs AI coding agents using written specs, small tasks and review loops; generated code is reviewed and tested by the author before acceptance.

## Repository context

Plan, decisions and the repository-level agent guide: [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
