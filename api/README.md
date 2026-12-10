# Job Fit Copilot — API (`api/`)

Backend of **Job Fit Copilot**, an LLM-powered tool that analyzes job postings against a CV.

## Purpose

- Extract requirements from a job posting as schema-validated JSON (stack, years, location, work authorization, modality, hours).
- Ingest a CV, split it into evidence items and store embeddings in Postgres with pgvector.
- Match each requirement to CV evidence by vector search; an LLM judges coverage (covered / partial / missing) citing the evidence.
- Flag blockers such as US-only roles, work-authorization requirements and incompatible hours.

## Planned stack

NestJS, TypeScript (strict), TypeORM (raw SQL for vector operations), Postgres + pgvector, Google Gemini (generation and embeddings), Docker Compose for local runs.

## Status

**Day 1 — complete.** Done: NestJS 12 scaffold, environment validation (Zod, fail fast), TypeORM connection to Postgres, `GET /health` (Terminus, database ping), `LlmModule` (Gemini text generation and embeddings behind dependency injection, typed `LlmError`) and a smoke test against the real API. The other endpoints below are planned.

## Planned API (draft)

- `POST /jobs` — submit a posting, extract requirements.
- `GET /jobs/:id` — job with its requirements.
- `GET /jobs/:id/match` — verdicts with cited evidence, and flags.
- `POST /profile/cv` (or equivalent) — ingest the CV.
- `GET /health` — health check (implemented): Terminus standard response with a database ping.

## Configuration

Copy the environment template (`.env.example`) to `.env` and fill in values. Never commit `.env`.

| Key | Description | Default |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key (non-empty) | — |
| `GEMINI_MODEL` | Gemini model used for text generation | `gemini-3.5-flash` |
| `GEMINI_EMBEDDING_MODEL` | Gemini model used for embeddings (`gemini-embedding-001` returns 3072 dimensions) | `gemini-embedding-001` |
| `DATABASE_URL` | Postgres URL, e.g. `postgres://jfc:jfc@localhost:5432/jfc` | — |
| `PORT` | HTTP port | `3001` |

The app validates these at startup (`src/config/env.schema.ts`) and refuses to start if a key is missing or invalid. The error lists key names only, never values.

## How to run

```bash
# 1. From the repository root: start Postgres + pgvector and wait until healthy
docker compose up -d --wait

# 2. From api/ — `npm ci` installs exactly what package-lock.json pins (reproducible, same as CI)
npm ci
npm run start:dev

# 3. Check it
curl localhost:3001/health
# {"status":"ok","info":{"database":{"status":"up"}},"error":{},"details":{"database":{"status":"up"}}}
```

## Gemini smoke test

```bash
npm run smoke:gemini   # builds, then runs dist/scripts/smoke-gemini.js with node
```

Reads your `.env`, lists the models (names only) your key can use for `generateContent` / `embedContent` and marks the configured ones, asks the model `Reply with exactly one word: pong`, embeds two short strings and prints the vector dimension (not the vectors). It needs only `GEMINI_API_KEY` (no database) and exits non-zero with a short message on failure; the message never includes the key. Set `SMOKE_LIST_LIMIT=100` to print more model names.

Model availability changes, and a model can appear in the listing yet fail with 404 or 503 (this happened on Day 1). If the configured model fails, pick another from the listing, set `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` in `.env` and re-run. See ADR-014 in [`../docs/DECISIONS.md`](../docs/DECISIONS.md).

**Free-tier data usage:** on the Gemini free tier, Google may use the content you send to improve its models. The smoke test sends no personal data; never send unredacted CV text or other personal data through the free tier (see ADR-006).

## How to test

```bash
npm test          # unit tests (no external services, no network: the Gemini client is faked)
npm run test:e2e  # e2e tests: require the database, run `docker compose up -d --wait` from the repo root first
npm run lint
npm run build
```

The e2e test sets its own environment values (local dev `DATABASE_URL`, dummy `GEMINI_API_KEY`), so it does not read your `.env`.

## Related

- Frontend: [`../web/`](../web/) (Next.js).
- Repository documents: [`../README.md`](../README.md), [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
