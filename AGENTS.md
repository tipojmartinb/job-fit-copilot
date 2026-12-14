# AGENTS.md — Job Fit Copilot

Guide for AI agents analyzing this repository. Facts only; update the status section as the project changes.

## Purpose

Job Fit Copilot analyzes a job posting against a CV. It extracts requirements as schema-validated JSON with an LLM, matches them to CV evidence via embeddings in Postgres + pgvector, returns coverage verdicts (covered / partial / missing) with cited evidence, and raises red flags (US-only, work authorization, incompatible hours). It is a portfolio project built from the author's own job search.

## Repository layout

This is a single git repository (monorepo).

| Path | Contents |
| --- | --- |
| `README.md` | Entry point for recruiters |
| `AGENTS.md` | This file |
| `docs/PLAN.md`, `docs/DECISIONS.md` | Plan and architecture decision records |
| `api/` | Backend: NestJS 12 API with config validation, `GET /health`, an LLM module (Gemini, schema-validated output) and job requirement extraction (`POST /jobs`, `GET /jobs/:id`) with TypeORM migrations |
| `web/` | Frontend: one-page Next.js 16 UI (App Router, Tailwind, Zod-validated API client, Vitest tests): paste a posting, pick a candidate, see recommendation, flags and verdicts with cited evidence, recent analyses |
| `docker-compose.yml` | Postgres 17 with pgvector for local development, at the repository root |
| `.github/workflows/ci.yml` | CI: an `api` job (`npm ci`, lint, build, unit tests, migrations and e2e tests against a pgvector service) and a `web` job (`npm ci`, lint, build, tests; no database) |

`api/` and `web/` each have their own `README.md` and `AGENTS.md`. Internal working notes are git-ignored and not part of the repository.

## Architecture summary

Next.js web → NestJS API → Postgres (pgvector). The API calls Gemini for generation and embeddings. API modules: `LlmModule` and `JobsModule` (implemented), `ProfileModule` (implemented, Day 3), `MatchingModule` (implemented, Day 4). Diagram and draft API/data model are in [`docs/PLAN.md`](docs/PLAN.md).

## Tech stack

- Backend: NestJS, TypeScript, TypeORM (raw SQL for vector operations), Postgres + pgvector.
- LLM: Google Gemini (free tier) for generation and embeddings; structured output validated with a schema (e.g. Zod).
- Frontend: Next.js (React), TypeScript.
- Local environment: Docker Compose.

## Current status

**Day 5 — complete.** The API runs locally with Postgres + pgvector, validates its environment at startup, exposes `GET /health`, and has an LLM module (text generation, embeddings and schema-validated JSON output with bounded retries and one repair attempt). `POST /jobs` extracts job requirements (Zod schema, untrusted-posting prompt, quote grounding check) and stores them in the `jobs` table; `GET /jobs/:id` returns them. The schema is managed by TypeORM migrations (`npm run migration:run`). Five synthetic fixtures with expected key facts live in `api/test/fixtures/jobs/`, and `npm run extract:fixtures` runs the real extraction on them (all 5 matched on the free tier). Unit and e2e tests and the CI workflow exist. CV ingestion (Day 3) redacts PII (emails, phones, URLs and caller-supplied terms), chunks the CV into evidence items, embeds them with Gemini task types and stores them in `candidates` / `evidence` (`vector(3072)`, exact cosine search): `POST /profile/cv`, `GET /profile/:id/evidence`, `POST /profile/:id/search`, `DELETE /profile/:id` and `npm run ingest:cv`; real CV text stays in the git-ignored `api/data/`, and tests use a synthetic CV. Matching (Day 4): candidate attributes (country, authorized countries, UTC offset) on `candidates`; `POST /jobs/:jobId/match` (embeds one query per requirement in one call, exact cosine top 3 evidence each, ONE batched `generateJson` judgment, deterministic validation of cited ids, deterministic flags `us_only` / `work_authorization` / `timezone_overlap`, score and recommendation, stored in `matches`) and `GET /jobs/:jobId/match?candidateId=` (latest stored result, no LLM call); `npm run match:fixtures` ran for real on the synthetic fixtures and met all 5 expectations. Web UI (Day 5): `web/` is a one-page Next.js app (candidate selector from `GET /profile`, posting textarea with 200–20000 limits, Analyze = `POST /jobs` then `POST /jobs/:id/match` with progress and Cancel, results with summary / flags / per-requirement verdicts and cited evidence, "Recent analyses" from `GET /jobs`); the browser calls the API directly and the API allows CORS only for `WEB_ORIGIN` (default `http://localhost:3000`). Verified with the real free-tier Gemini on a synthetic CV and posting; the API is still unauthenticated (keep it local). Daily progress is tracked in [`docs/PLAN.md`](docs/PLAN.md).

## How it is built

The author directs AI coding agents inside a controlled harness: written specs, small tasks, and review loops. Generated code is reviewed and tested by the author before it is accepted.

## Key decisions

See [`docs/DECISIONS.md`](docs/DECISIONS.md) (ADR-001 to ADR-025): single repository (monorepo; ADR-012 supersedes the original two-repo ADR-001), NestJS, Next.js, Postgres + pgvector, TypeORM with raw SQL, Gemini free tier with PII redaction, schema-validated LLM output, local Docker Compose only, evals on real postings, secrets only in `.env`, `docker-compose.yml` at the repository root, schema-validated output with bounded retries (ADR-016), quote grounding and untrusted postings (ADR-017), TypeORM migrations (ADR-018), vector(3072) with exact search and no vector index (ADR-019), redaction before embedding and its limits (ADR-020), retrieval plus one batched judgment call (ADR-021), deterministic flags and score (ADR-022), `POST` computes / `GET` reads the match (ADR-023), Next.js App Router with client-side calls and Zod-validated responses, no BFF (ADR-024), CORS restricted to one configured origin (ADR-025).

## What to look at to evaluate the project

- [`docs/DECISIONS.md`](docs/DECISIONS.md) — rationale and trade-offs.
- [`docs/PLAN.md`](docs/PLAN.md) — scope, architecture, eval approach.
- In `api/`: the `LlmModule` structured-output handling (`generateJson`), the job extraction and grounding check (`src/jobs/`), the migrations; once implemented: PII redaction, pgvector queries, the match logic, and the eval suite built from real postings.
- Commit history, which should show small, reviewable steps.

## Conventions

- TypeScript in strict mode.
- Tests are written alongside behavior.
- Conventional Commits.
- No secrets in git; `.env` is ignored and `.env.example` templates are committed.
- Documentation in English.
