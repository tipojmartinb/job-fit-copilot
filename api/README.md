# Job Fit Copilot — API (`api/`)

Backend of **Job Fit Copilot**, an LLM-powered tool that analyzes job postings against a CV.

## Purpose

- Extract requirements from a job posting as schema-validated JSON (stack, years, location, work authorization, modality, hours).
- Ingest a CV, split it into evidence items and store embeddings in Postgres with pgvector.
- Match each requirement to CV evidence by vector search; an LLM judges coverage (covered / partial / missing) citing the evidence.
- Flag blockers such as US-only roles, work-authorization requirements and incompatible hours.

## Stack

NestJS 12, TypeScript (strict, ESM), Zod, TypeORM (raw SQL for vector operations), Postgres 17 + pgvector, Google Gemini (generation and embeddings), Vitest, Docker Compose for local runs.

## Status

**MVP feature-complete on the API side (Days 1–6; Day 7 is documentation).** Day 6 added the model fallback (`GEMINI_FALLBACK_MODELS`, ADR-026) and the evals (`npm run eval`, ADR-027): last full run on 8 synthetic fixtures with `gemini-3.5-flash-lite`: recommendation 8/8, flags precision 100% and recall 100% (TP 7, FP 0, FN 0), extraction key facts 7/8 (informational), verdicts indicative; see [Evals](#evals-day-6). The UI itself lives in `../web/` (Day 5). Next, optionally: analyze a posting from a link (T8, not started; LinkedIn excluded by design). Day 5 added CORS for one configured origin (`WEB_ORIGIN`, ADR-025) and the two list endpoints the UI needs, `GET /profile` and `GET /jobs`. Day 1: NestJS 12 scaffold, environment validation (Zod, fail fast), TypeORM connection to Postgres, `GET /health` (Terminus, database ping), `LlmModule` (Gemini text generation and embeddings behind dependency injection, typed `LlmError`) and a smoke test against the real API. Day 2: schema-validated structured output (`LlmService.generateJson` with bounded retries and one repair attempt), job requirement extraction (`JobsModule`: `POST /jobs`, `GET /jobs/:id`), the `jobs` table through TypeORM migrations, a grounding check on verbatim quotes, and 5 synthetic fixtures with a real-run script. Day 3: CV ingestion (`ProfileModule`): PII redaction (ADR-020), chunking into self-contained evidence items, embeddings with task types, `candidates` and `evidence` tables with `vector(3072)` and exact cosine search (ADR-019), `/profile/*` endpoints and the `npm run ingest:cv` CLI, verified with the real free-tier Gemini on a synthetic CV. Day 4: matching (`MatchingModule`): `POST /jobs/:jobId/match` (retrieval, one batched LLM judgment with validated citations, deterministic flags, score and recommendation, stored in `matches`) and `GET /jobs/:jobId/match?candidateId=` (latest stored result), candidate attributes (`PATCH /profile/:candidateId`), and `npm run match:fixtures`, verified with the real free-tier Gemini on the synthetic CV and fixtures (ADR-021 to ADR-023).

## API

- `POST /jobs` — submit a posting, extract requirements (implemented, see [Jobs API](#jobs-api-day-2)).
- `GET /jobs/:id` — job with its requirements (implemented).
- `POST /jobs/:jobId/match` (computes and stores) and `GET /jobs/:jobId/match?candidateId=` (latest stored result) — verdicts with cited evidence, flags, score and recommendation (implemented, see [Matching API](#matching-api-day-4)).
- `PATCH /profile/:candidateId` — candidate attributes used by the flags (implemented).
- `POST /profile/cv`, `GET /profile/:id/evidence`, `POST /profile/:id/search`, `DELETE /profile/:id` — CV ingestion and evidence search (implemented, see [CV ingestion API](#cv-ingestion-api-day-3)).
- `GET /profile` — candidates for the UI selector: `{ candidates: [{ id, label, evidenceCount, createdAt }] }` (implemented, see [Browser access](#browser-access-cors-and-list-endpoints-day-5)).
- `GET /jobs` — the 20 most recent jobs: `{ jobs: [{ id, title, company, createdAt }] }`; with `?candidateId=<uuid>` each job also has `match: { recommendation, score } | null` (implemented, ADR-029).
- `GET /health` — health check (implemented): Terminus standard response with a database ping.
- `POST /llm/generate`, `POST /llm/embed`, `GET /llm/models` — dev-only LLM playground (implemented), see [Trying the LLM from Postman/curl](#trying-the-llm-from-postmancurl).

## Configuration

Copy the environment template (`.env.example`) to `.env` and fill in values. Never commit `.env`.

| Key | Description | Default |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key (non-empty) | — |
| `GEMINI_MODEL` | Gemini model used for text generation | `gemini-3.5-flash` |
| `GEMINI_FALLBACK_MODELS` | Optional comma-separated list of text-generation models tried, in order, after `GEMINI_MODEL` has exhausted its retries with a 429, 5xx or 404 (other errors never fall back). Entries are trimmed; empty entries, duplicates and the primary model are dropped. Not used for embeddings. See [Model fallback](#model-fallback) and ADR-026 | empty (no fallback) |
| `GEMINI_EMBEDDING_MODEL` | Gemini model used for embeddings (`gemini-embedding-001` returns 3072 dimensions) | `gemini-embedding-001` |
| `DATABASE_URL` | Postgres URL, e.g. `postgres://jfc:jfc@localhost:5432/jfc` | — |
| `PORT` | HTTP port | `3001` |
| `NODE_ENV` | `development`, `test` or `production` | `development` |
| `LLM_PLAYGROUND_ENABLED` | `true` or `false`; in production the `/llm/*` routes answer 404 unless this is `true` | `false` |
| `WEB_ORIGIN` | The single browser origin allowed by CORS (the web UI), an `http(s)` URL; normalized to its origin (`http://localhost:3000/` becomes `http://localhost:3000`). Never a wildcard (ADR-025) | `http://localhost:3000` |
| `RUN_MIGRATIONS_ON_START` | `true` or `false`; run pending TypeORM migrations when the API starts (ADR-018). Keep `false` unless you want that; use `npm run migration:run` instead | `false` |

The app validates these at startup (`src/config/env.schema.ts`) and refuses to start if a key is missing or invalid. The error lists key names only, never values.

### Model fallback

With `GEMINI_FALLBACK_MODELS=gemini-3.5-flash-lite,other-model`, text generation (`generateText`, `generateJson`: job extraction, matching, the playground) tries `GEMINI_MODEL` first. Each model gets the usual retries with backoff; only if it still fails with `rate_limited` (429), `unavailable` (5xx) or `not_found` (404) does the next model run, and each hop is logged as a warning (from-model, to-model, kind). Invalid input (400), auth errors (401/403) and invalid model output do not fall back; the one repair attempt for invalid JSON stays on the model that answered. If every model fails, the last error is returned. Unset, behaviour is unchanged. Verdicts can differ per model, so scripts that report results should read which model answered: `LlmService.generateTextWithModel(prompt)` returns `{ text, model }` and `generateJsonWithModel(prompt, schema, options)` returns `{ value, model }`. Embeddings never fall back (ADR-026).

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

Runs the real extraction (no database) over the synthetic postings in `test/fixtures/jobs/` and prints one row per fixture (`usOnly`, work authorization, work model, employment type, minimum years, number of requirements, dropped requirements, match with `<name>.expected.json`). It exits non-zero if any expected key fact does not match or a call fails, and lists the mismatches. The `.expected.json` files hold only the key facts (dotted field paths, allowed values, expected requirements) and are also used as informational ground truth by `npm run eval` (Day 6). The postings are synthetic ("Company A", ...), not real text.

## CV ingestion API (Day 3)

`POST /profile/cv` takes the plain text of a CV, **redacts personal data**, splits it into evidence items, embeds them with Gemini and stores them in Postgres (needs the migrations applied and a working `GEMINI_API_KEY`).

| Request | Response |
| --- | --- |
| `POST /profile/cv` body `{ "label": "me", "text": "...", "redactTerms": ["Ann Doe", "Main Street 12"] }` — `label` 1–80 chars, `text` 200–30000 chars (trimmed), `redactTerms` optional, up to 20 terms of 1–200 chars | `201 { candidateId, chunks, redactions: { email, phone, url, term } }` — counts only, never the redacted values |
| `POST /profile/cv/preview` same body as `POST /profile/cv` (same validation) | `200 { redactedText, redactions: { email, phone, url, term }, chunkCount }` — the redacted text and chunk count an ingest would produce; **no** embedding, Gemini call or database write (ADR-028) |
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

### Preview before you ingest

`POST /profile/cv/preview` shows what an ingest would send to Gemini, without sending or storing anything: it runs the same redaction and chunking and returns the redacted text, the redaction counts (never the removed values) and the number of evidence items. Use it to check that your name, address or IDs are gone and add `redactTerms` until they are. Errors are the same as for `POST /profile/cv`.

```bash
curl -X POST localhost:3001/profile/cv/preview -H 'Content-Type: application/json' \
  -d "$(node -e "console.log(JSON.stringify({ label: 'synthetic', text: require('fs').readFileSync('test/fixtures/cv/synthetic-cv.txt', 'utf8'), redactTerms: ['Alex Example', 'Calle Ficticia 4321', 'LIC-0000-FAKE-99'] }))")"
# { "redactedText": "...", "redactions": { "email": 1, "phone": 2, "url": 2, "term": 3 }, "chunkCount": 20 }
```

### Ingest your real CV safely

**Free-tier warning:** on the Gemini free tier Google may use what you send to improve its models. Embeddings are computed by that API, so every evidence item is sent. The service always redacts first, but redaction is best-effort (ADR-020).

1. Convert your CV to plain text (`.txt`) and keep it **only** under `api/data/`, which is git-ignored (also in the root `.gitignore`). Never put it anywhere else in the repository.
2. List what patterns cannot find with `--redact`: your full name (and variants), street address, city if you want it hidden, license or ID numbers. Emails, phone numbers and links are removed automatically.
3. Run the CLI and read only its counts:

```bash
npm run ingest:cv -- data/my-cv.txt --label me --redact "Your Full Name" --redact "Your Street 123" --redact "ID-123456" --country AR --authorized AR --utc-offset-minutes -180
# candidateId: <uuid>
# chunks: <n>
# redactions: {"email":1,"phone":1,"url":2,"term":4}
```

The CLI loads the configuration the normal way (`.env`), reads the file, ingests it through `ProfileService` and prints only the candidate id, the number of chunks and the redaction counts: never CV content. Check what was stored with `GET /profile/<candidateId>/evidence` and confirm nothing personal remains before relying on it. The CLI warns when you pass no `--redact` terms. Ingesting again with the same `--label` replaces the previous evidence.

**Real run on the synthetic CV** (free tier, 20 evidence items): "message queues and retries" → the RabbitMQ bullet (distance 0.337); "Kubernetes and containers on GCP" → the GKE bullet (0.279); "loyalty program, coupons and points" → the loyalty app bullet (0.333); "serverless on AWS" → the AWS Lambda bullet (0.301). Full top-3 tables in [`../docs/PLAN.md`](../docs/PLAN.md).

## Matching API (Day 4)

Matches the requirements of a stored job against a candidate's CV evidence (needs the migrations applied, a job from `POST /jobs`, a candidate from `POST /profile/cv`, and a working `GEMINI_API_KEY`).

| Request | Response |
| --- | --- |
| `POST /jobs/:jobId/match` body `{ "candidateId": "<uuid>" }` — computes the match and stores it | `201` with the result below |
| `GET /jobs/:jobId/match?candidateId=<uuid>` — latest stored result, no LLM call, no side effects | `200` with the same shape, or `404` when no match is stored |
| `PATCH /profile/:candidateId` body with any of `countryCode`, `authorizedCountries`, `utcOffsetMinutes` | `200 { candidateId, countryCode, authorizedCountries, utcOffsetMinutes }` |

Result: `{ matchId, jobId, candidateId, flags: [{ code, severity, message, source }], requirements: [{ index, name, category, importance, minYears, verdict, rationale, citedEvidenceIds, evidence: [{ id, source, text, distance }] }], summary: { covered, partial, missing, scorePct, recommendation }, meta: { model, elapsedMs, downgradedUngrounded } }`. `evidence` holds the top 3 evidence items per requirement, closest first; `citedEvidenceIds` is the subset the verdict relies on. `scorePct` is 0–100 with one decimal (`null` without requirements); `recommendation` is `apply`, `apply_with_caveats` or `skip`.

Errors: invalid uuid or body → `400`; unknown job or candidate → `404` (before any LLM call); Gemini failures → `{ statusCode, error: "llm_error", kind, message }` (`429` rate limited, `502` otherwise, including `invalid_output` when the model's judgment is unusable after the repair attempt); a failed match stores nothing.

How it works (ADR-021, ADR-022, ADR-023):

1. One retrieval query per requirement, all embedded in ONE `embed(..., { taskType: 'RETRIEVAL_QUERY' })` call; the top 3 evidence rows per requirement by exact cosine distance.
2. ONE `generateJson` call judges every requirement (`covered`, `partial`, `missing`, rationale ≤ 300 characters, cited evidence ids). Requirements and evidence are delimited data in the prompt, never instructions.
3. Code validates the answer: exactly one judgment per requirement, cited ids must belong to that requirement's retrieved evidence (others are dropped), and `covered` / `partial` without a valid citation becomes `missing` (`meta.downgradedUngrounded`).
4. Flags and the score are deterministic code, not LLM output: covered 1, partial 0.5, missing 0; weights required 2, preferred 1; `skip` with any blocker, else `apply` from 75, `apply_with_caveats` from 50 or any warning, else `skip`.

Flags (`src/matching/flags.ts`; each `source` quotes the job field that triggered it):

| Code | Severity | When |
| --- | --- | --- |
| `us_only` | blocker | the job is US-only and the candidate neither lives in nor is authorized for the US |
| `work_authorization` | blocker (warning if sponsorship is offered, or if the posting names no recognizable country) | the job requires work authorization in a country the candidate does not have |
| `timezone_overlap` | warning from a 4-hour gap, info from 2 hours | the job's time zone text (`EST`, `UTC-5`, `Mexico City`, ...) versus the candidate's UTC offset; daylight saving time is approximated (ADR-022) |
| `timezone_unparsed` | info | the job has a time zone text that cannot be read |
| `candidate_profile_incomplete` | info | the job triggers a rule and the candidate has no country / authorized countries / UTC offset to answer it |

### Candidate attributes

Optional, validated, and used only by the flags. Send them with the CV or later:

```bash
# With the CV: profile = { countryCode, authorizedCountries, utcOffsetMinutes } (two-letter ISO codes; UTC-3 is -180)
curl -X POST localhost:3001/profile/cv -H 'Content-Type: application/json' \
  -d '{ "label": "me", "text": "...", "profile": { "countryCode": "AR", "authorizedCountries": ["AR"], "utcOffsetMinutes": -180 } }'
# Later: only the given fields change; null (country, offset) or [] (authorized) clears
curl -X PATCH localhost:3001/profile/<candidateId> -H 'Content-Type: application/json' \
  -d '{ "authorizedCountries": ["AR", "US"] }'
```

`countryCode` / `authorizedCountries` entries: two letters, stored upper case; `utcOffsetMinutes`: integer from -720 to 840. Re-ingesting a label with `profile` updates those fields; without it they are kept. With the CLI: `--country AR --authorized AR [--authorized US] --utc-offset-minutes -180`.

### Real run on the fixtures

```bash
# 1. The synthetic candidate with its attributes (Argentina, authorized for AR, UTC-3)
npm run ingest:cv -- test/fixtures/cv/synthetic-cv.txt --label synthetic-alex \
  --redact "Alex Example" --redact "Calle Ficticia 4321" --redact "LIC-0000-FAKE-99" \
  --country AR --authorized AR --utc-offset-minutes -180
# 2. Real extraction + real match for the 5 synthetic job fixtures
npm run match:fixtures                                   # all fixtures
npm run match:fixtures -- us-only-node-fintech --details # one fixture, with per-requirement lines
```

Makes real Gemini calls (free tier): 3 per fixture (extraction, one batch of query embeddings, one judgment); synthetic data only. Prints one row per fixture (flags, `covered/partial/missing`, `scorePct`, recommendation) and checks the documented expectations (`src/matching/fixture-checks.ts`): the `us-*` fixtures must raise a `us_only` or `work_authorization` blocker and `skip`; the `latam-*` fixtures no blocker; `backend-node-est-hours` a `timezone_overlap` flag. It exits non-zero on a mismatch or a failed call. Options: `--candidate <label-or-id>` (default `synthetic-alex`), `--keep` (keep the created jobs and matches; by default they are deleted at the end), `--details`.

## Evals (Day 6)

`npm run eval` measures how the pipeline (extraction, then match) behaves on the synthetic job fixtures, for the **synthetic candidate only** (`synthetic-alex`; the real CV is never used). It makes real Gemini calls (about 3 per fixture, free tier) and needs the database and the candidate ingested as in "Real run on the fixtures" above (Argentina, authorized AR, UTC-3; the script checks it).

```bash
docker compose up -d --wait                  # from the repository root
npm run eval                                 # every fixture
npm run eval -- --fixture work-auth-germany-backend            # one fixture (repeat --fixture for more)
npm run eval -- --json out/report.json --min-recommendation 60 # other report path / thresholds
```

Fixtures: `test/fixtures/jobs/*.txt` and `test/fixtures/jobs/eval/*.txt` (synthetic postings modeled on real ones, never copied); `extract:fixtures` and `match:fixtures` only read the Day 2 set in `test/fixtures/jobs/`. Each has `<name>.expected.json` (extraction key facts) and `<name>.eval.json` (expected outcome): `recommendation` (a value or a list of acceptable ones; omitted means not measured) and `flags`, the exact list of flags the match must raise (`code`, optional `severity`; unlisted flags must not be raised).

Last full run (2026-12-15, 8 fixtures, `gemini-3.5-flash-lite` answered every call; the fallback chain was not triggered): recommendation 8/8, flags precision 100% and recall 100% (TP 7, FP 0, FN 0), extraction key facts 7/8 (informational; mismatch on `tz-cet-hours-platform`). Synthetic candidate and fixtures only, so it is a regression check, not a statistical measure.

How to read the report: per fixture, `PASS` / `FAIL` for the recommendation and for each flag (a flag raised but not expected is a `FAIL`), then the aggregate. Only these **deterministic checks** decide the result:

| Check | Default threshold | Option |
| --- | --- | --- |
| Flags: precision and recall over (code, severity) | 100% | `--min-flags <0-100>` |
| Recommendation accuracy | 80% | `--min-recommendation <0-100>` |

The covered / partial / missing verdicts and the score are printed as **INDICATIVE** and the extraction key facts as informational: neither ever changes the result. The report also prints the configured model chain (`GEMINI_MODEL`, then `GEMINI_FALLBACK_MODELS`, names only) and the models that actually answered, per fixture and in total. **Results depend on the model**: compare runs only when the same model(s) answered (ADR-027).

Exit code: `0` thresholds met, `1` not met, `2` the run could not be completed (bad arguments or fixtures, candidate missing, LLM or database unavailable, quota). `--json <path>` writes the machine-readable report (default `data/eval-report.json`, inside the git-ignored `data/`). The jobs and matches created by a run are deleted at the end. The eval is not part of CI (it needs a Gemini key and quota); its pure logic is covered by unit tests (`src/scripts/eval-*.spec.ts`).

## Browser access (CORS) and list endpoints (Day 5)

The web UI (`../web/`) calls this API directly from the browser (ADR-024), so the API sends CORS headers (ADR-025):

- **Exactly one allowed origin**, `WEB_ORIGIN` (default `http://localhost:3000`, validated as an `http(s)` URL, key name only in errors). Any other origin gets no `Access-Control-Allow-Origin` header, so the browser blocks it. No wildcard, no cookies or credentials.
- Methods `GET`, `POST`, `PATCH`, `DELETE`; the only allowed request header is `Content-Type` (JSON).
- Requests without an `Origin` header (curl, Postman, the CLI scripts) are unaffected.
- To serve the UI from another origin, set `WEB_ORIGIN` for the API process and restart it (`WEB_ORIGIN=http://localhost:3100 npm run start:dev`).
- The API still has **no authentication** until phase 2: CORS only controls which web pages may read the answers in a browser, it does not protect the API from other clients. Keep it on localhost.

| Request | Response |
| --- | --- |
| `GET /profile` | `200 { candidates: [{ id, label, evidenceCount, createdAt }] }`, newest first. No CV text, no attributes, no vectors; `[]` when no CV was ingested |
| `GET /jobs` | `200 { jobs: [{ id, title, company, createdAt }] }`, the latest 20, newest first. `title` and `company` come from the stored extraction (`company` can be `null`); the posting text is never returned |
| `GET /jobs?candidateId=<uuid>` | The same list, and every job also has `match`: the latest stored match of that candidate, `{ recommendation, score }` (`recommendation` is `apply`, `apply_with_caveats` or `skip`; `score` is the match `scorePct`, 0-100, or `null`), or `null` when that candidate has no match for the job. An unknown candidate gives `match: null` everywhere; an invalid UUID gives `400`. Without the parameter there is no `match` key (ADR-029) |

```bash
curl localhost:3001/profile
curl localhost:3001/jobs
curl "localhost:3001/jobs?candidateId=<uuid>"
# Preflight as the browser sends it (allowed origin: Access-Control-Allow-Origin is echoed; another origin: header absent)
curl -si -X OPTIONS localhost:3001/jobs -H 'Origin: http://localhost:3000' \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type'
```

## Gemini smoke test

```bash
npm run smoke:gemini   # builds, then runs dist/scripts/smoke-gemini.js with node
```

Reads your `.env`, lists the models (names only) your key can use for `generateContent` / `embedContent` and marks the configured ones, asks the model `Reply with exactly one word: pong`, embeds two short strings and prints the vector dimension (not the vectors). It needs only `GEMINI_API_KEY` (no database) and exits non-zero with a short message on failure; the message never includes the key. Set `SMOKE_LIST_LIMIT=100` to print more model names.

Model availability changes, and a model can appear in the listing yet fail with 404 or 503 (this happened on Day 1). If the configured model fails, pick another from the listing, set `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` in `.env` and re-run. See ADR-014 in [`../docs/DECISIONS.md`](../docs/DECISIONS.md).

**Free-tier data usage:** on the Gemini free tier, Google may use the content you send to improve its models. The smoke test sends no personal data; never send unredacted CV text or other personal data through the free tier (see ADR-006).

## Trying the LLM from Postman/curl

A dev-only playground lets you call Gemini through the API and see the answer (ADR-015). Start the API (see [How to run](#how-to-run)); the Gemini key stays in the API's environment, so requests need no key or auth.

**Postman:** *Import* → choose [`postman/job-fit-copilot.postman_collection.json`](postman/job-fit-copilot.postman_collection.json). The collection variable `baseUrl` is `http://localhost:3001`; change it if you set another `PORT`. It has these requests (the table lists the first four; the collection also has the profile, match and list requests, including `GET profile (candidates)` and `GET jobs (recent)`):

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

## Scripts

| Script | What it does |
| --- | --- |
| `npm run start:dev` / `npm run start:prod` | Watch mode / run the compiled build (`dist/main`) |
| `npm run build` | Compile with the Nest CLI |
| `npm run lint` / `npm run format` | oxlint (type-aware) / Prettier |
| `npm test` / `npm run test:e2e` / `npm run test:cov` | Unit tests / e2e tests (need the database) / unit tests with coverage |
| `npm run migration:run` (also `:revert`, `:show`, `:generate`) | TypeORM migrations, see [Database migrations](#database-migrations) |
| `npm run ingest:cv` | Ingest a CV text file (real Gemini embedding calls) |
| `npm run extract:fixtures` / `npm run match:fixtures` | Real runs on the Day 2 synthetic fixtures (free tier) |
| `npm run eval` | Evals on all synthetic fixtures (free tier), see [Evals](#evals-day-6) |
| `npm run smoke:gemini` | Check the key and the configured models |

## How to test

Last run: 752 unit tests passing in 36 files.

```bash
npm test          # unit tests (no external services, no network: the Gemini client is faked)
npm run test:e2e  # e2e tests: require the database (`docker compose up -d --wait` from the repo root); they apply the migrations themselves and delete their rows
npm run lint
npm run build
```

The e2e tests (including `test/matching.e2e-spec.ts`: ingest with attributes, match, flags, stored reads, 404/400, cascades) set their own environment values (local dev `DATABASE_URL`, dummy `GEMINI_API_KEY`) and replace the LLM with a fake, so they do not read your `.env` and make no network call.

## Related

- Frontend: [`../web/`](../web/) (Next.js).
- Repository documents: [`../README.md`](../README.md), [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
