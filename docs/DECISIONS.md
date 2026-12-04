# Decisions

Architecture decision records for Job Fit Copilot. Each entry has an ID, date, status, context, decision, and consequences/trade-offs. Add new entries at the end; do not rewrite accepted ones — supersede them with a new ADR.

## ADR-001 — Two repositories, workspace docs outside both

- **Date:** 2026-12-04
- **Status:** Superseded by ADR-012
- **Context:** The project has a backend and a frontend. Plan and decisions concern both.
- **Decision:** Keep the frontend (`job-fit-copilot-web`) and backend (`job-fit-copilot-api`) in separate git repositories. Keep plan and decision documents in the workspace root (`job-fit-copilot/`), outside both repositories.
- **Consequences:** Each repo can be published and reviewed on its own. Cross-cutting docs are not versioned by either repo, so each repo's README and AGENTS.md must summarize what it needs to stand alone. Changes spanning both repos need two commits.

## ADR-002 — NestJS for the backend

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The author wants a TypeScript backend framework that many target positions ask for.
- **Decision:** Use NestJS.
- **Consequences:** Modules, dependency injection and decorators give a clear structure for `LlmModule`, `JobsModule`, `ProfileModule` and `MatchModule`. More boilerplate than a minimal Express/Fastify app.

## ADR-003 — Next.js for the frontend

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** Several target positions ask for "React" and others for "React/Next.js". The UI is minimal.
- **Decision:** Use Next.js (a React framework), kept minimal.
- **Consequences:** One frontend covers both "React" and "React/Next.js" requirements. Framework conventions (routing, build) come for free; server-side features are not needed for the MVP.

## ADR-004 — Postgres + pgvector instead of a dedicated vector database

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The app needs similarity search over a small set of CV evidence items, alongside relational data (jobs, requirements, matches).
- **Decision:** Use Postgres with the pgvector extension as the only datastore.
- **Consequences:** One datastore, SQL joins between vectors and relational data, fewer moving parts. Scale and indexing options are more limited than a dedicated vector DB; acceptable for an MVP with a single CV.

## ADR-005 — TypeORM with raw SQL for vector operations

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The backend needs an ORM integrated with NestJS, but ORMs have limited native support for pgvector types and operators.
- **Decision:** Use TypeORM for entities and migrations; write raw SQL for vector columns and similarity queries.
- **Consequences:** Standard CRUD stays concise. Vector queries are explicit and testable but bypass the ORM's type safety, so they need their own tests.

## ADR-006 — Gemini free tier for LLM and embeddings, with PII redaction

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The MVP needs generation and embeddings at no cost. The Gemini free tier may use submitted data to improve models, and the CV contains personal data.
- **Decision:** Use Google Gemini (free tier) for both generation and embeddings. Redact PII (phone, address, email) from CV text before sending it to the API.
- **Consequences:** No cost for the MVP, one provider. Rate limits and free-tier terms apply. Redaction is pattern-based and may miss unusual formats, so it needs tests. Job postings are public text and are not redacted.

## ADR-007 — Schema-validated structured LLM output

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** LLM output is free-form and can be malformed or incomplete; downstream code needs reliable structure.
- **Decision:** Validate every structured LLM response against a schema (e.g. Zod). On validation failure, retry a bounded number of times, then fail explicitly with an error instead of passing unvalidated data on.
- **Consequences:** Predictable data and clear failure modes. Extra latency and token cost on retries; some requests will fail visibly.

## ADR-008 — Local Docker Compose only for the MVP

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The MVP is scoped to one week and a single user.
- **Decision:** Run locally with Docker Compose. Defer Cloud Run deployment to Phase 2.
- **Consequences:** No cloud cost or deployment work now. No public demo URL until Phase 2.

## ADR-009 — Evals on real postings as the quality gate for prompts

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** Prompt changes can silently degrade extraction and flagging.
- **Decision:** Maintain eval fixtures from real postings (LATAM-eligible: Kake, Webflow, Svitla, Velozient; US-only negatives: Alkami, Lively) and use them as the gate for prompt changes.
- **Consequences:** Realistic quality signal. The fixture set is small, so it detects regressions but does not measure accuracy statistically. Fixtures contain third-party posting text and must be reviewed before publishing.

## ADR-010 — Secrets only in `.env`

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The API key and database credentials must not leak, especially as the repos may be published.
- **Decision:** Keep secrets only in untracked `.env` files. Commit `.env.example` with placeholders.
- **Consequences:** Safe to publish; each setup needs a manual `.env` copy.

## ADR-011 — docker-compose lives at the repository root

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The repository is a single monorepo (ADR-012). Postgres is consumed by the API today, and the web and api apps will be orchestrated together later.
- **Decision:** Place `docker-compose.yml` at the repository root. It orchestrates Postgres and, later, `api/` and `web/`.
- **Consequences:** One command starts the whole local stack, and run instructions live in one place. The file is created on Day 1 (T1).

## ADR-012 — Single repository (monorepo) with `api/`, `web/` and `docs/`

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The portfolio needs a single link to share, and the plan and decision docs must be published alongside the code. Splitting into two repositories (ADR-001) left cross-cutting docs outside both.
- **Decision:** Use one git repository containing `api/` (NestJS), `web/` (Next.js) and `docs/` (plan and decisions). This supersedes ADR-001.
- **Consequences:** Simpler review, and docs and `docker-compose.yml` are shared across both apps. Trade-off: no independent versioning or deployment per app; acceptable for the MVP.

## ADR-013 — CI-ready, reproducible builds

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** The project must be ready for a CI/CD flow. `npm install` may update `package-lock.json` and produce different dependency trees on different machines or days.
- **Decision:** Install with `npm ci` everywhere (docs and pipelines) so installs match the committed lockfile exactly; `npm install` is only used to add or upgrade dependencies, committing the updated lockfile. Pin the Node.js major in `.nvmrc` (used by CI) and `engines` in `package.json`. Run GitHub Actions on pushes to `main` and `feat/**` branches and on every pull request: `npm ci` → lint → build → unit tests → e2e tests against a `pgvector/pgvector:pg17` service container, with a dummy `GEMINI_API_KEY` (no real secrets in CI).
- **Consequences:** Same dependency tree locally, in CI and in a future deploy; regressions are caught before merging. Trade-off: e2e tests need a database service in CI (slower pipeline). Deploy (CD) stays out of scope for the MVP (ADR-008).
