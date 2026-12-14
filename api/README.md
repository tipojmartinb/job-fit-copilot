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

**Day 3 — complete.** Day 1: NestJS 12 scaffold, environment validation (Zod, fail fast), TypeORM connection to Postgres, `GET /health` (Terminus, database ping), `LlmModule` (Gemini text generation and embeddings behind dependency injection, typed `LlmError`) and a smoke test against the real API. Day 2: schema-validated structured output (`LlmService.generateJson` with bounded retries and one repair attempt), job requirement extraction (`JobsModule`: `POST /jobs`, `GET /jobs/:id`), the `jobs` table through TypeORM migrations, a grounding check on verbatim quotes, and 5 synthetic fixtures with a real-run script. Day 3: CV ingestion (`ProfileModule`): PII redaction (ADR-020), chunking into self-contained evidence items, embeddings with task types, `candidates` and `evidence` tables with `vector(3072)` and exact cosine search (ADR-019), `/profile/*` endpoints and the `npm run ingest:cv` CLI, verified with the real free-tier Gemini on a synthetic CV. Matching (`/jobs/:id/match`) is planned.

## Planned API (draft)

- `POST /jobs` — submit a posting, extract requirements (implemented, see [Jobs API](#jobs-api-day-2)).
- `GET /jobs/:id` — job with its requirements (implemented).
- `GET /jobs/:id/match` — verdicts with cited evidence, and flags.
- `POST /profile/cv`, `GET /profile/:id/evidence`, `POST /profile/:id/search`, `DELETE /profile/:id` — CV ingestion and evidence search (implemented, see [CV ingestion API](#cv-ingestion-api-day-3)).
- `GET /health` — health check (implemented): Terminus standard response with a database ping.
- `POST /llm/generate`, `POST /llm/embed`, `GET /llm/models` — dev-only LLM playground (implemented), see [Trying the LLM from Postman/curl](#trying-the-llm-from-postmancurl).

## Configuration

Copy the environment template (`.env.example`) to `.env` and fill in values. Never commit `.env`.

| Key | Description | Default |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key (non-empty) | — |
| `GEMINI_MODEL` | Gemini model used for text generation | `gemini-3.5-flash` |
| `GEMINI_EMBEDDING_MODEL` | Gemini model used for embeddings (`gemini-embedding-001` returns 3072 dimensions) | `gemini-embedding-001` |
| `DATABASE_URL` | Postgres URL, e.g. `postgres://jfc:jfc@localhost:5432/jfc` | — |
| `PORT` | HTTP port | `3001` |
| `NODE_ENV` | `development`, `test` or `production` | `development` |
| `LLM_PLAYGROUND_ENABLED` | `true` or `false`; in production the `/llm/*` routes answer 404 unless this is `true` | `false` |
| `RUN_MIGRATIONS_ON_START` | `true` or `false`; run pending TypeORM migrations when the API starts (ADR-018). Keep `false` unless you want that; use `npm run migration:run` instead | `false` |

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

## Database migrations

The schema changes only through TypeORM migrations (`synchronize` is off, ADR-018). Run them before starting the API for the first time and after pulling new migrations. From the repository root start the database, then from `api/`:

```bash
docker compose up -d --wait
DATABASE_URL=postgres://jfc:jfc@localhost:5432/jfc npm run migration:run
```

That `DATABASE_URL` is the public local development value from `docker-compose.yml`. If `DATABASE_URL` is not set in the shell, the data source (`src/database/data-source.ts`) falls back to your local config file, so `npm run migration:run` also works when your `.env` has it.

| Script | What it does |
| --- | --- |
| `npm run migration:run` | Builds, then applies pending migrations |
| `npm run migration:revert` | Builds, then reverts the last migration |
| `npm run migration:show` | Builds, then lists migrations (`[X]` applied) |
| `npm run migration:generate -- src/database/migrations/Name` | Builds, then writes a migration for the difference between the entities and the database. Add the new class to `src/database/migrations/index.ts`. `No changes ... were found` means entities and migrations agree |

The scripts run the TypeORM CLI against the compiled build (`dist/`) because Node type stripping cannot run decorated entities. Migrations and entities are listed explicitly in `src/database/migrations/index.ts` and `src/database/typeorm.options.ts`. To run pending migrations at API startup instead, set `RUN_MIGRATIONS_ON_START=true` (off by default).

## Jobs API (Day 2)

`POST /jobs` extracts the requirements of a job posting with Gemini and stores the job (needs the migrations applied and a working `GEMINI_API_KEY`).

```bash
curl -X POST localhost:3001/jobs -H 'Content-Type: application/json' \
  -d "$(node -e "console.log(JSON.stringify({ text: require('fs').readFileSync('test/fixtures/jobs/us-only-node-fintech.txt', 'utf8') }))")"
curl localhost:3001/jobs/<id>
```

| Request | Response |
| --- | --- |
| `POST /jobs` body `{ "text": "..." }` (trimmed, 200–20000 characters) | `201 { id, requirements, meta: { model, droppedUngrounded, elapsedMs } }` |
| `GET /jobs/:id` | `200 { id, requirements, model, createdAt }` (the raw posting text is stored but not returned) |

Errors: invalid body or invalid uuid → `400` (field list); unknown id → `404`; Gemini failures → `{ statusCode, error: "llm_error", kind, message }` with `rate_limited` → `429`, `unavailable`, `invalid_request`, `empty_response` and `invalid_output` → `502`, `unknown` → `500`.

`requirements` follows `JobRequirementsSchema` (`src/jobs/job-requirements.schema.ts`; `null` means "not stated"): `title`, `company`, `seniority`, `minYearsExperience`, `employmentType`, `workModel`, `location { allowedRegions, usOnly, notes }`, `workAuthorization { required, country, sponsorshipOffered }`, `timezone`, `englishLevel`, `salary` and `requirements[] { category, name, importance, minYears, quote }`. Requirements whose `quote` is not found verbatim in the posting are dropped and counted in `meta.droppedUngrounded` (ADR-017). The posting is treated as untrusted data in the prompt. Transient Gemini failures (429, 5xx) are retried with exponential backoff and jitter, invalid output gets one repair attempt (ADR-016). **Free-tier warning:** the posting text is sent to Gemini; do not post personal data.

### Real run on the fixtures

```bash
npm run extract:fixtures              # all 5 fixtures, real Gemini calls (free tier)
npm run extract:fixtures -- us-only-node-fintech   # only the named fixtures
```

Runs the real extraction (no database) over the synthetic postings in `test/fixtures/jobs/` and prints one row per fixture (`usOnly`, work authorization, work model, employment type, minimum years, number of requirements, dropped requirements, match with `<name>.expected.json`). It exits non-zero if any expected key fact does not match or a call fails, and lists the mismatches. The `.expected.json` files hold only the key facts (dotted field paths, allowed values, expected requirements) and are meant to be reused as ground truth for the Day 6 evals. The postings are synthetic ("Company A", ...), not real text.

## CV ingestion API (Day 3)

`POST /profile/cv` takes the plain text of a CV, **redacts personal data**, splits it into evidence items, embeds them with Gemini and stores them in Postgres (needs the migrations applied and a working `GEMINI_API_KEY`).

| Request | Response |
| --- | --- |
| `POST /profile/cv` body `{ "label": "me", "text": "...", "redactTerms": ["Ann Doe", "Main Street 12"] }` — `label` 1–80 chars, `text` 200–30000 chars (trimmed), `redactTerms` optional, up to 20 terms of 1–200 chars | `201 { candidateId, chunks, redactions: { email, phone, url, term } }` — counts only, never the redacted values |
| `GET /profile/:candidateId/evidence` | `200 { count, evidence: [{ id, source, text }] }` in CV order, no vectors |
| `POST /profile/:candidateId/search` body `{ "query": "...", "limit": 3 }` — `query` 1–500 chars, `limit` 1–10 (default 3) | `200 { results: [{ id, source, text, distance }] }` ordered by cosine distance ascending (smaller is closer) |
| `DELETE /profile/:candidateId` | `204`; the evidence is deleted with the candidate |

Errors: invalid body or invalid uuid → `400` (field list; messages never echo the text or the terms); unknown candidate → `404`; Gemini failures → `{ statusCode, error: "llm_error", kind, message }` as for jobs (`429` rate limited, `502` otherwise). Ingesting the same `label` again **replaces** that candidate's evidence in one transaction, so there are no duplicates; if embedding fails the old evidence stays. Search queries are redacted (emails, phones, links) before embedding.

How it works: `redact()` (`src/profile/pii-redactor.ts`) → `chunkCv()` (`src/profile/cv-chunker.ts`: sections, each employment entry header kept in `source` with every bullet, short fragments merged, long ones split on sentences) → `LlmService.embed(texts, { taskType })` (`RETRIEVAL_DOCUMENT` for evidence, `RETRIEVAL_QUERY` for searches, groups of 50) → one transaction. Evidence is embedded as `source + "\n" + text`. The tables are `candidates` and `evidence` (`vector(3072)`, no vector index: exact scan, ADR-019).

```bash
docker compose up -d --wait                       # from the repository root
DATABASE_URL=postgres://jfc:jfc@localhost:5432/jfc npm run migration:run
npm run start:dev
# Try it with the synthetic CV (Postman works too):
curl -X POST localhost:3001/profile/cv -H 'Content-Type: application/json' \
  -d "$(node -e "console.log(JSON.stringify({ label: 'synthetic', text: require('fs').readFileSync('test/fixtures/cv/synthetic-cv.txt', 'utf8'), redactTerms: ['Alex Example', 'Calle Ficticia 4321', 'LIC-0000-FAKE-99'] }))")"
curl -X POST localhost:3001/profile/<candidateId>/search -H 'Content-Type: application/json' \
  -d '{"query":"message queues and retries"}'
```

### Ingest your real CV safely

**Free-tier warning:** on the Gemini free tier Google may use what you send to improve its models. Embeddings are computed by that API, so every evidence item is sent. The service always redacts first, but redaction is best-effort (ADR-020).

1. Convert your CV to plain text (`.txt`) and keep it **only** under `api/data/`, which is git-ignored (also in the root `.gitignore`). Never put it anywhere else in the repository.
2. List what patterns cannot find with `--redact`: your full name (and variants), street address, city if you want it hidden, license or ID numbers. Emails, phone numbers and links are removed automatically.
3. Run the CLI and read only its counts:

```bash
npm run ingest:cv -- data/my-cv.txt --label me --redact "Your Full Name" --redact "Your Street 123" --redact "ID-123456"
# candidateId: <uuid>
# chunks: <n>
# redactions: {"email":1,"phone":1,"url":2,"term":4}
```

The CLI loads the configuration the normal way (`.env`), reads the file, ingests it through `ProfileService` and prints only the candidate id, the number of chunks and the redaction counts: never CV content. Check what was stored with `GET /profile/<candidateId>/evidence` and confirm nothing personal remains before relying on it. The CLI warns when you pass no `--redact` terms. Ingesting again with the same `--label` replaces the previous evidence.

**Real run on the synthetic CV** (free tier, 20 evidence items): "message queues and retries" → the RabbitMQ bullet (distance 0.337); "Kubernetes and containers on GCP" → the GKE bullet (0.279); "loyalty program, coupons and points" → the loyalty app bullet (0.333); "serverless on AWS" → the AWS Lambda bullet (0.301). Full top-3 tables in [`../docs/PLAN.md`](../docs/PLAN.md).

## Gemini smoke test

```bash
npm run smoke:gemini   # builds, then runs dist/scripts/smoke-gemini.js with node
```

Reads your `.env`, lists the models (names only) your key can use for `generateContent` / `embedContent` and marks the configured ones, asks the model `Reply with exactly one word: pong`, embeds two short strings and prints the vector dimension (not the vectors). It needs only `GEMINI_API_KEY` (no database) and exits non-zero with a short message on failure; the message never includes the key. Set `SMOKE_LIST_LIMIT=100` to print more model names.

Model availability changes, and a model can appear in the listing yet fail with 404 or 503 (this happened on Day 1). If the configured model fails, pick another from the listing, set `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` in `.env` and re-run. See ADR-014 in [`../docs/DECISIONS.md`](../docs/DECISIONS.md).

**Free-tier data usage:** on the Gemini free tier, Google may use the content you send to improve its models. The smoke test sends no personal data; never send unredacted CV text or other personal data through the free tier (see ADR-006).

## Trying the LLM from Postman/curl

A dev-only playground lets you call Gemini through the API and see the answer (ADR-015). Start the API (see [How to run](#how-to-run)); the Gemini key stays in the API's environment, so requests need no key or auth.

**Postman:** *Import* → choose [`postman/job-fit-copilot.postman_collection.json`](postman/job-fit-copilot.postman_collection.json). The collection variable `baseUrl` is `http://localhost:3001`; change it if you set another `PORT`. It has four requests:

| Request | Body | Response |
| --- | --- | --- |
| `GET /health` | — | Terminus status with the database ping |
| `GET /llm/models` | — | `{ count, models: [{ name, supportedActions }] }` (models supporting `generateContent` or `embedContent`) |
| `POST /llm/generate` | `{ "prompt": "..." }` (1–4000 chars) | `{ model, text, elapsedMs }` |
| `POST /llm/embed` | `{ "texts": ["...", "..."] }` (1–8 items, 1–2000 chars each) | `{ model, count, dimension, preview }` — `preview` is only the first 5 numbers of the first vector, never the full 3072 |

**curl:**

```bash
curl localhost:3001/health
curl localhost:3001/llm/models
curl -X POST localhost:3001/llm/generate -H 'Content-Type: application/json' \
  -d '{"prompt":"Reply with exactly one word: pong"}'
curl -X POST localhost:3001/llm/embed -H 'Content-Type: application/json' \
  -d '{"texts":["NestJS developer","Postgres and pgvector"]}'
```

**Errors:** an invalid body returns 400 with the failing fields (`{"statusCode":400,"error":"Bad Request","message":["prompt: ..."]}`). Gemini failures return `{ statusCode, error: "llm_error", kind, message }`: `rate_limited` → 429, `unavailable`, `invalid_request` (bad server-side model configuration) and `empty_response` → 502, `unknown` → 500.

**Availability:** the routes are always on in development and test. With `NODE_ENV=production` they answer 404 unless `LLM_PLAYGROUND_ENABLED=true`. They have no authentication until auth is added in phase 2, so do not expose them publicly.

**Free tier warning:** Google may use content sent through the free tier to improve its models: do not send personal data or unredacted CV text. The free tier also has rate limits; a 429 means wait and retry.

## How to test

```bash
npm test          # unit tests (no external services, no network: the Gemini client is faked)
npm run test:e2e  # e2e tests: require the database (`docker compose up -d --wait` from the repo root); they apply the migrations themselves and delete their rows
npm run lint
npm run build
```

The e2e tests set their own environment values (local dev `DATABASE_URL`, dummy `GEMINI_API_KEY`) and replace the LLM with a fake, so they do not read your `.env` and make no network call.

## Related

- Frontend: [`../web/`](../web/) (Next.js).
- Repository documents: [`../README.md`](../README.md), [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
