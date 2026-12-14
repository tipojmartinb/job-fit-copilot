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

## ADR-014 — LLM client behind dependency injection, models configurable by env

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** Gemini model availability changes over time and per key: on Day 1 the listing of the free-tier key showed `gemini-2.5-flash` as supporting `generateContent`, yet calling it returned HTTP 404, and `gemini-3.8-flash` returned HTTP 503. Documentation examples used names that did not match reality. Unit tests must never call the network or need a key.
- **Decision:** The `GoogleGenAI` client is created by a provider under a DI token (`GEMINI_CLIENT`) from `GEMINI_API_KEY`, and `LlmService` receives it by injection, so tests inject a fake. Model names are not hard-coded: `GEMINI_MODEL` (default `gemini-3.5-flash`) and `GEMINI_EMBEDDING_MODEL` (default `gemini-embedding-001`) are validated env keys, and `npm run smoke:gemini` lists the models the key can see and makes one real call to verify the configured ones. Every SDK failure is mapped to a typed `LlmError` with a `kind` (`rate_limited` for 429, `unavailable` for 5xx, `invalid_request` for 400/404, `empty_response` for blank output or incomplete embeddings, `unknown` otherwise) and the HTTP status. The error message is built only from the operation, kind and status; the raw SDK text is dropped and the original error is not attached as `cause`, so the API key cannot leak into logs or responses. No retries at this point: bounded retries and schema validation arrived on Day 2 (ADR-016, implementing ADR-007).
- **Consequences:** Models can be swapped without code changes, and the service is fully unit-testable. A model listed as available may still fail, so the smoke test is the source of truth, not the listing. Dropping the raw SDK message loses some diagnostic detail (for example the provider's explanation of a 400); the kind and status remain. Free-tier output can differ in quality between models (on Day 1 `gemini-3.1-flash-lite` answered "ping" to a "reply pong" prompt), so prompt changes stay gated by evals (ADR-009).

## ADR-015 — Dev-only LLM playground endpoints

- **Date:** 2026-12-10
- **Status:** Accepted
- **Context:** Day 1 could only exercise Gemini through the smoke script. The author wants to call the LLM from Postman/curl and see what it answers, before the Day 2 features exist, and to try prompts and model choices (ADR-014) interactively.
- **Decision:** Add `POST /llm/generate`, `POST /llm/embed` and `GET /llm/models` to the API. Request bodies are validated with Zod through Nest's `StandardSchemaValidationPipe` (no class-validator): `prompt` is trimmed, 1–4000 characters; `texts` has 1–8 items of 1–2000 characters, so a single call cannot burn the free-tier quota or send large documents. `/llm/embed` returns only the model, count, dimension and the first 5 numbers of the first vector, never full 3072-dimension vectors. `/llm/models` lists only models supporting `generateContent` or `embedContent`. A `PlaygroundGuard` answers 404, exactly like a missing route, when `NODE_ENV=production` unless `LLM_PLAYGROUND_ENABLED=true` (both validated env keys; the flag defaults to false). An exception filter maps `LlmError` to `{ statusCode, error: 'llm_error', kind, message }`: `rate_limited` → 429, `unavailable`, `empty_response` and `invalid_request` → 502, `unknown` → 500. `invalid_request` is a 502 because the client's body already passed validation, so it signals a bad server-side model configuration (for example a model name that returns 404), not a client mistake. The message comes from `LlmError` only and never contains the API key or raw SDK text. A Postman collection (`api/postman/`) with a `baseUrl` variable and no keys documents the requests.
- **Consequences:** The LLM can be tried and demoed without code or scripts. Disabled in production by default, so a future deploy does not expose a free LLM proxy. Trade-off: the routes are unauthenticated until auth is added in phase 2 (see PLAN), so `LLM_PLAYGROUND_ENABLED=true` in production is an explicit, temporary risk, and anyone who can reach the API in development can spend the free-tier quota. Prompts sent through the free tier may be used by Google to improve its models (ADR-006): do not send personal data.

## ADR-016 — Schema-validated structured output: Zod as the single source, bounded retries and one repair

- **Date:** 2026-12-11
- **Status:** Accepted (implements ADR-007)
- **Context:** Day 2 needs the LLM to return the requirements of a job posting as data the rest of the system can trust. Free-form text is not enough, Gemini enforces only part of a JSON Schema, and the free tier returns HTTP 429 and 503 regularly (ADR-014).
- **Decision:** A Zod schema (`JobRequirementsSchema`, `api/src/jobs/job-requirements.schema.ts`) is the single source of truth: the TypeScript type, the JSON Schema sent to Gemini (`z.toJSONSchema`, passed as `responseJsonSchema` with `responseMimeType: 'application/json'`) and the validation of the answer all derive from it. Gemini only accepts a subset of JSON Schema, so `LlmService` removes the keywords it rejects (`$schema`, `minLength`, `maxLength`, `pattern`, `const`, `default`, exclusive bounds, `multipleOf`, `uniqueItems`) and, learned from a real HTTP 400 ("too many states for serving"), also numeric `minimum`/`maximum` and `minItems`/`maxItems`; Zod still enforces every constraint on the way back, so nothing relies on Gemini enforcing them. `LlmService.generateJson(prompt, schema, options)` retries only `rate_limited` and `unavailable` (3 attempts, base 500 ms, factor 2, cap 8 s, equal jitter between half and the full delay; configurable, with injectable `sleep`/`random` so tests are instant); it never retries `invalid_request`, `empty_response` or `unknown`, and it ignores any retry hint in the provider's raw text. Invalid JSON or a schema mismatch gets exactly one repair attempt: the prompt is repeated with the Zod issue paths and messages and the rejected answer (capped), then `LlmError('invalid_output')` is thrown, mapped to HTTP 502. Each retry is logged with the attempt number and kind only. `LlmError` messages now include the model name (not secret) while still excluding the API key and raw SDK text. `null` means "not stated" and the prompt forbids guessing.
- **Consequences:** Callers get a validated object or a typed error, never unvalidated data. A bad answer costs at most one extra call and a transient failure at most two extra calls per step (the repair call has its own retries), so a worst-case request can make up to six Gemini calls and take tens of seconds on a struggling free tier. Because numeric bounds and array limits are not sent to Gemini, the model can violate them and the repair path absorbs it. The Gemini schema subset can change: the real-run script (`npm run extract:fixtures`) is the check that the schema is still accepted.

## ADR-017 — Grounding check on verbatim quotes; job postings are untrusted data

- **Date:** 2026-12-11
- **Status:** Accepted
- **Context:** An LLM can invent requirements that are not in the posting, and a posting is text written by a third party that may contain instructions aimed at the model ("ignore previous instructions ..."). Later days judge the CV against these requirements, so a made-up requirement or a hijacked extraction would corrupt every verdict.
- **Decision:** (1) Every extracted requirement must carry a short verbatim `quote` copied from the posting. After schema validation the service normalizes both texts (Unicode NFKC, typographic quotes and dashes to ASCII, lowercase, collapsed whitespace) and keeps only the requirements whose quote appears in the posting; the others are dropped and counted in `meta.droppedUngrounded`, so the loss is visible rather than silent. (2) The posting is treated as untrusted data: the prompt states the rules first, then places the posting between start and end markers that carry a random per-call nonce (a posting cannot forge the closing marker), and tells the model that everything inside is data to analyze and never instructions. The output is schema-bound, so even a successful injection can only change values inside the schema, never trigger another action: the extraction has no tools, no side effects and returns only validated JSON. (3) Input is trimmed and limited to 200–20000 characters.
- **Consequences:** Hallucinated requirements are removed with a deterministic check that needs no extra LLM call. Limits: the check proves the quote exists, not that the requirement is derived correctly from it, and the extracted facts outside `requirements` (for example `usOnly`) are not quote-grounded, so evals on real postings (ADR-009) remain the quality gate. A slightly altered quote (paraphrase, different spelling) is dropped even if the requirement is real, which favors precision over recall. Prompt injection is mitigated, not eliminated: a posting could still push a wrong value into a field, which the evals and later human review catch.

## ADR-018 — TypeORM migrations with `synchronize` off, optional run on start

- **Date:** 2026-12-11
- **Status:** Accepted
- **Context:** Day 1 wired TypeORM with `synchronize: false` and no migrations. Day 2 adds the first table (`jobs`), and Day 3 will add pgvector columns, where schema drift or silent auto-sync would be risky. The project must also run from the compiled build in CI.
- **Decision:** The schema changes only through migrations. `api/src/database/typeorm.options.ts` builds the TypeORM options shared by the app and by the CLI data source (`api/src/database/data-source.ts`); entities and migrations are listed explicitly (`migrations/index.ts`), not by globs, so the same code works from tests, the compiled build and the CLI. The data source reads `DATABASE_URL` from the process environment (falling back to the local config file through Node's loader, which never overrides shell values) and fails with a clear message if it is missing. npm scripts `migration:run`, `migration:revert`, `migration:show` and `migration:generate` build first and run the TypeORM CLI against `dist/` (type stripping cannot run decorated entities). Ids use the built-in `gen_random_uuid()` (`uuidExtension: 'pgcrypto'`, `installExtensions: false`: no extension is installed at connect). The API runs pending migrations on start only when `RUN_MIGRATIONS_ON_START=true` (validated boolean, default false). CI runs `npm run migration:run` before the e2e tests; the e2e suite also applies the migrations itself.
- **Consequences:** Explicit, reviewable schema history and a check that entities and migrations agree (`migration:generate` reports "No changes" when they do). Adding a migration means adding it to `migrations/index.ts` too. Running migrations at startup is convenient locally but unsafe with several instances starting at once, so it is opt-in and off by default; production-like runs should use the CLI.

## ADR-019 — Evidence stored as `vector(3072)` with exact cosine search and no vector index

- **Date:** 2026-12-14
- **Status:** Accepted (implements ADR-004 and ADR-005)
- **Context:** Day 3 stores CV evidence items with their embeddings. `gemini-embedding-001` returns 3072 dimensions by default, and pgvector can only build HNSW or IVFFlat indexes on `vector` columns up to 2000 dimensions. The data set is one CV: tens of items per candidate.
- **Decision:** Two tables created by the migration `CreateCandidatesAndEvidence`: `candidates (id, label, created_at)` and `evidence (id, candidate_id → candidates ON DELETE CASCADE, source, text, embedding vector(3072) NOT NULL, created_at)` with a btree index on `evidence(candidate_id)`. The migration runs `CREATE EXTENSION IF NOT EXISTS vector` itself, because CI service containers do not run the docker init scripts. **No vector index:** search is an exact scan, `ORDER BY embedding <=> $query::vector` (cosine distance, ascending, ties broken by id) filtered by `candidate_id`, which is instant at this scale and gives exact results. Following ADR-005, the plain columns are TypeORM entities, and vectors are written and searched with raw parameterized SQL through the `DataSource`: the embedding goes in as a `[n,n,...]` text literal cast with `::vector`, never interpolated into the SQL. The `embedding` column is also mapped in the `Evidence` entity (`type: 'vector'`, `length: 3072`, `select/insert/update: false`) so that `npm run migration:generate` sees the schema and reports "No changes" (verified); the ORM never reads or writes it. Re-ingesting a label replaces that candidate's evidence in one transaction (an advisory lock per label serializes concurrent ingestions), and `evidence.created_at` uses `clock_timestamp()` so rows keep CV order. Embeddings use task types: `RETRIEVAL_DOCUMENT` for evidence, `RETRIEVAL_QUERY` for search queries; evidence is embedded as `source + "\n" + text`, so the company and dates of an entry travel with each bullet.
- **Alternatives considered:** (1) request `outputDimensionality` ≤ 2000 from the embedding model and add an HNSW index: smaller and faster at scale, but lowers embedding quality for no gain with one CV, and any later change of dimension re-embeds everything. (2) Store a `halfvec(3072)` column, which pgvector can index up to 4000 dimensions: halves the storage, but adds a second vector type and approximate search for no benefit here. (3) Truncate or project the vectors: loses information silently.
- **Consequences:** Exact, simple and testable search. Cost grows linearly with the number of evidence rows scanned per query, which is irrelevant for one CV but would matter with thousands of candidates; at that point option (1) or (2) is the way out, with a re-embedding migration. Changing `GEMINI_EMBEDDING_MODEL` to a model with another dimension requires a new migration and re-ingesting. The service rejects vectors whose size is not 3072 before touching the database. The `embedding` column is mapped in the entity only for drift detection, which is a small trick that a reader must know about (documented in the entity).

## ADR-020 — Redaction before embedding: policy and limits

- **Date:** 2026-12-14
- **Status:** Accepted (implements ADR-006)
- **Context:** The CV is the most personal input of the project, and the Gemini free tier may use submitted content to improve Google's models (ADR-006). Embeddings are computed by that same API, so any text embedded is text sent to Google.
- **Decision:** `ProfileService.ingestCv` always runs the pure `redact()` (`api/src/profile/pii-redactor.ts`) before chunking, and only redacted text is embedded or stored; there is no code path that embeds raw CV text. `redact()` replaces emails (`[EMAIL]`), URLs including scheme-less profile links such as `github.com/user` (`[URL]`), phone numbers in common formats (`[PHONE]`), and every caller-supplied term (`[REDACTED]`): name, street address, license or ID numbers, matched case- and accent-insensitively on word boundaries. Detection runs on the original text and overlapping matches merge, so placeholders are never scanned again (redaction is idempotent). Numbers that are not phones survive (year ranges, dates, versions such as `Node 22.6`, "15+ years", `3072`). The result carries counts per type, never the values; the API and the CLI return only counts, and errors never echo the CV or the terms. Search queries are redacted too (without terms, which are not stored). Free-form personal data cannot be recognized by patterns, so the author passes it explicitly (`redactTerms` / `--redact`); real CV files are kept as text under the git-ignored `api/data/`, and tests and demos use a synthetic CV only.
- **Limits (explicit):** Regex redaction is best-effort. It does not find a name, a city or an employer that identifies the person unless the caller lists it; a phone number written in an unusual way, or a long list of numbers separated by spaces, can be missed or, rarely, a number can be redacted by mistake; bare domains are recognized only for a short list of top-level domains (so `portfolio.io` without a path survives, while `Node.js` and `ASP.NET` are kept on purpose). Employment history (company names, dates) is kept on purpose because it is the evidence, and together with other details it can still identify a person. Redaction is not anonymization, and the free-tier data usage remains a risk the author accepts for a portfolio project; for real use, a paid tier with no-training terms or a local model removes it.
- **Consequences:** The privacy rule of ADR-006 is enforced in one place and tested: a test ingests a synthetic CV full of fake PII and asserts that none of it reaches the fake LLM or the database. The cost is a manual step for the author (listing the terms to redact) and some lost context (for example `[REDACTED]` where a name was). Job postings are still not redacted (public text).
