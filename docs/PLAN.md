# Plan — Job Fit Copilot MVP

Scope: a working MVP in one week, at roughly 1.5–2 hours per day. Anything not listed here is Phase 2.

## Daily checklist

- [x] **Day 1** — Docker Compose (Postgres + pgvector, `docker-compose.yml` at the repository root), NestJS scaffold in `api/`, health endpoint, first Gemini call.
- [x] **Day 2** — Job requirement extraction with schema validation, retries, error handling (`POST /jobs`, `GET /jobs/:id`, `jobs` table via migration, grounding check, 5 synthetic fixtures; ADR-016 to ADR-018).
- [x] **Day 3** — CV ingestion (PII redaction), evidence embeddings in pgvector (`POST /profile/cv`, `GET /profile/:id/evidence`, `POST /profile/:id/search`, `DELETE /profile/:id`, `npm run ingest:cv`, `candidates` and `evidence` tables; ADR-019, ADR-020).
- [x] **Day 4** — Matching (vector search + LLM judgment with citations) and flags (`POST /jobs/:jobId/match`, `GET /jobs/:jobId/match?candidateId=`, `PATCH /profile/:candidateId`, `matches` table, deterministic flags and score, `npm run match:fixtures`; ADR-021 to ADR-023).
- [x] **Day 5** — Minimal Next.js UI in `web/` (paste a posting, pick a candidate, analyze, see recommendation, flags and per-requirement verdicts with cited evidence, recent analyses), plus CORS for one configured origin and `GET /profile` / `GET /jobs` in the API; `web` job in CI (ADR-024, ADR-025).
- [x] **Day 6** — Model fallback and evals. Fallback: optional `GEMINI_FALLBACK_MODELS`, tried after a model exhausts its retries on 429 / 5xx / 404, never for embeddings (ADR-026). Evals: `npm run eval` on 8 synthetic fixtures against the synthetic candidate; deterministic checks (flags precision/recall, recommendation accuracy) decide the exit code, verdicts are indicative (ADR-027). Last full run: recommendation 8/8, flags precision 100% and recall 100% (TP 7, FP 0, FN 0), extraction 7/8 informational, `gemini-3.5-flash-lite`; see [Evals (Day 6)](#evals-day-6).
- [x] **Day 7** — README/AGENTS polish: recruiter-oriented root README, agent guide, per-app docs aligned with the code. Publishing (push, public repository) is the author's decision; README screenshots are added together with the author.

## Architecture

```mermaid
flowchart LR
    Web["Next.js web<br/>(web/)"] -->|HTTP/JSON| Api["NestJS API<br/>(api/)"]
    Api -->|SQL + vector search| Db[("Postgres + pgvector")]
    Api -->|generation| Gemini["Gemini API"]
    Api -->|embeddings| Gemini
```

The browser calls the API directly: CORS allows only the configured `WEB_ORIGIN` (default `http://localhost:3000`), see ADR-024 and ADR-025.

NestJS modules: `LlmModule` (Gemini client, schema-validated output with bounded retries; implemented), `JobsModule` (requirement extraction and storage; implemented on Day 2), `ProfileModule` (CV ingestion and evidence search; implemented on Day 3), `MatchingModule` (retrieval, one batched LLM judgment, deterministic flags and score; implemented on Day 4). The web app (`web/`, Day 5) is one page: form, results, recent analyses.

## API

Implemented endpoints; the dev-only `/llm/*` playground routes are described in `api/README.md`.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/jobs` | Day 2, implemented. Body `{ text }` (trimmed, 200–20000 chars). Extracts requirements as validated JSON and stores the job. `201 { id, requirements, meta: { model, droppedUngrounded, elapsedMs } }`; `400` invalid body; LLM failures: `429` rate limited, `502` unavailable / invalid output. |
| `GET` | `/jobs/:id` | Day 2, implemented. `200 { id, requirements, model, createdAt }`, `404` unknown id, `400` invalid uuid. |
| `POST` | `/jobs/:jobId/match` | Day 4, implemented. Body `{ candidateId }` (uuid). Embeds one query per requirement (one call), fetches the top 3 evidence rows each, makes ONE LLM judgment call, validates citations, computes flags, score and recommendation, stores the result and answers `201 { matchId, jobId, candidateId, flags, requirements, summary, meta }`; `400` invalid ids/body, `404` unknown job or candidate, `429`/`502` LLM failures. Replaces the original `GET /jobs/:id/match` (ADR-023). |
| `GET` | `/jobs/:jobId/match?candidateId=` | Day 4, implemented. Latest stored result (same shape); `404` when none is stored or the job/candidate is unknown; `400` invalid uuid. No LLM call, no side effects. |
| `PATCH` | `/profile/:candidateId` | Day 4, implemented. Body with any of `countryCode`, `authorizedCountries`, `utcOffsetMinutes` (null / `[]` clear); `200 { candidateId, countryCode, authorizedCountries, utcOffsetMinutes }`. `POST /profile/cv` also accepts them in `profile`. |
| `POST` | `/profile/cv` | Day 3, implemented. Body `{ label (1–80), text (200–30000 chars), redactTerms? (≤ 20 terms of 1–200) }`. Redacts PII, splits into evidence items, embeds (`RETRIEVAL_DOCUMENT`) and stores them in one transaction; the same `label` replaces its evidence. `201 { candidateId, chunks, redactions }` (counts only). |
| `GET` | `/profile/:candidateId/evidence` | Day 3, implemented. `200 { count, evidence: [{ id, source, text }] }` in CV order, no vectors; `404` unknown, `400` invalid uuid. |
| `POST` | `/profile/:candidateId/search` | Day 3, implemented. Body `{ query (1–500), limit? (1–10, default 3) }`. `200 { results: [{ id, source, text, distance }] }` ordered by cosine distance ascending (exact scan, `RETRIEVAL_QUERY`). |
| `DELETE` | `/profile/:candidateId` | Day 3, implemented. `204`; evidence is deleted with the candidate (cascade); `404` unknown. |
| `GET` | `/profile` | Day 5, implemented. `200 { candidates: [{ id, label, evidenceCount, createdAt }] }`, newest first; no CV text, attributes or vectors. For the UI's candidate selector. |
| `GET` | `/jobs` | Day 5, implemented. `200 { jobs: [{ id, title, company, createdAt }] }`, latest 20, newest first (title and company from the stored extraction; no posting text). For the UI's "Recent analyses". |
| `GET` | `/health` | Liveness check (Day 1). |

## Data model

Implemented on Days 2–4.

- `jobs` (implemented, migration `CreateJobsTable1797005115112`) — `id uuid` primary key (`gen_random_uuid()`), `raw_text text`, `requirements jsonb` (the whole validated extraction), `model text`, `created_at timestamptz` (default `now()`). Requirements live inside the jsonb column; there is no separate `requirements` table (decision: the extraction is read and written as one unit; matching on Day 4 iterates the array).
- `candidates` (implemented, migrations `CreateCandidatesAndEvidence` and `AddCandidateProfileAttributes`) — `id uuid` primary key (`gen_random_uuid()`), `label text` (free-form name chosen by the caller; re-ingesting a label replaces its evidence), `created_at timestamptz`, and three nullable attributes for the flags: `country_code text` (ISO-3166 alpha-2), `authorized_countries text[]` (default `{}`), `utc_offset_minutes int`.
- `evidence` (implemented, same migration) — `id uuid` primary key, `candidate_id uuid NOT NULL` → `candidates(id)` `ON DELETE CASCADE` (btree index), `source text` (section plus entry header, for example `Experience — Company | Role | Jan 2021 – Mar 2025`), `text text` (PII redacted), `embedding vector(3072) NOT NULL`, `created_at timestamptz` (`clock_timestamp()`, keeps CV order). No vector index: exact cosine scan (ADR-019).
- `matches` (implemented, migration `CreateMatchesTable`) — `id uuid` primary key, `job_id` → `jobs(id)` and `candidate_id` → `candidates(id)`, both `ON DELETE CASCADE`, `result jsonb` (flags, per-requirement verdicts with rationale, cited ids and retrieved evidence, summary, meta), `created_at timestamptz`, index on `(job_id, candidate_id, created_at DESC)`. The original per-requirement table was dropped: a match is read and written as one document, like the job's requirements.

The vector dimension is set by the Gemini embedding model. Verified on Day 1 with the free-tier key (`npm run smoke:gemini`): `gemini-embedding-001` returns **3072**-dimensional vectors by default, so the column is `vector(3072)`. Decisions taken in the Day 3 migration (ADR-019):

- pgvector's `vector` type can only be indexed (HNSW/IVFFlat) up to 2000 dimensions. With a single CV (tens to hundreds of evidence items) an exact scan without an index is fast enough, so the MVP does not need one.
- The SDK accepts `outputDimensionality` for embeddings (not exercised yet). If an index is ever needed, use a smaller output dimension or a `halfvec` column; changing the dimension requires re-embedding all evidence.
- Model names come from `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` (ADR-014). Changing the embedding model means re-embedding.

### Evidence ingestion (Day 3)

Pipeline (`api/src/profile/`): `redact()` (emails, URLs, phones, caller terms; ADR-020) → `chunkCv()` (sections, entry header kept in `source`, fragments under 40 characters merged, items over 700 split on sentences, duplicates dropped) → `LlmService.embed(..., { taskType: 'RETRIEVAL_DOCUMENT' })` in groups of 50 → one transaction that replaces the candidate's evidence. Search embeds the (redacted) query as `RETRIEVAL_QUERY` and orders by cosine distance.

Real run (free tier, `gemini-embedding-001`, the synthetic CV `api/test/fixtures/cv/synthetic-cv.txt` ingested with `npm run ingest:cv`: 20 evidence items; redactions `{ email: 1, phone: 2, url: 2, term: 3 }`). Top-3 cosine distances (smaller is closer):

| Query | 1st | 2nd | 3rd |
| --- | --- | --- | --- |
| message queues and retries | 0.337 Northwind — RabbitMQ pipeline with dead-letter queues and retries | 0.363 Skills — infrastructure and messaging line | 0.398 Summary |
| Kubernetes and containers on GCP | 0.279 Northwind — Kubernetes clusters in GCP (GKE) | 0.315 Skills — infrastructure line | 0.324 Courses — Advanced Kubernetes Operations |
| loyalty program, coupons and points | 0.333 Contoso — loyalty program mobile app | 0.371 Contoso — coupon redemption API | 0.416 Skills — frameworks line |
| serverless on AWS | 0.301 Fabrikam — AWS Lambda image processing | 0.362 Fabrikam — Terraform / CloudFormation | 0.367 Skills — infrastructure line |

The top result is the expected item for all four queries. The distances are close together (0.28–0.42) because the CV is small and every item is about software; Day 4 should rank by relative order and a margin, not by an absolute cut-off.

### Matching (Day 4)

Pipeline (`api/src/matching/`): `MatchingService.match(jobId, candidateId)` loads the job and the candidate (404 before any LLM call) → `computeFlags()` (pure, no LLM: `us_only`, `work_authorization`, `timezone_overlap`, `timezone_unparsed`, `candidate_profile_incomplete`; ADR-022) → one query per requirement embedded in ONE `RETRIEVAL_QUERY` call → exact cosine top 3 evidence per requirement → ONE `generateJson` call judging all requirements (data blocks delimited with random markers) → code checks the answer (one judgment per index, cited ids must belong to that requirement's retrieved evidence, ungrounded `covered`/`partial` becomes `missing`; ADR-021) → deterministic score (covered 1, partial 0.5, missing 0; required 2, preferred 1) and recommendation (`skip` with a blocker, `apply` from 75, `apply_with_caveats` from 50 or with a warning) → stored in `matches` (ADR-023).

Real run (free tier, synthetic CV `synthetic-alex`: Argentina, authorized AR, UTC-3, and the 5 synthetic job fixtures; `npm run match:fixtures`, extraction and match both real). Run with `GEMINI_MODEL=gemini-3.5-flash-lite` because the configured `gemini-3.5-flash` kept answering 429/503 for hours (ADR-014); all 5 rows come from that one run:

| Fixture | Flags | covered / partial / missing | scorePct | Recommendation | Expectation |
| --- | --- | --- | --- | --- | --- |
| `backend-node-est-hours` | `timezone_overlap` (info) | 6 / 1 / 1 | 80 | `apply` | OK (UTC-3 vs EST is a 2-hour gap) |
| `latam-ai-agents-builder` | none | 2 / 1 / 3 | 45.5 | `skip` | OK (no blocker) |
| `latam-fullstack-react-go` | `timezone_unparsed` (info) | 4 / 0 / 2 | 60 | `apply_with_caveats` | OK (no blocker) |
| `us-employees-node-typescript` | `us_only` (blocker) | 4 / 0 / 1 | 80 | `skip` | OK |
| `us-only-node-fintech` | `us_only`, `work_authorization` (blockers) | 6 / 0 / 1 | 91.7 | `skip` | OK |

With the configured `gemini-3.5-flash`, two fixtures went through in separate runs: `us-employees-node-typescript` (`us_only`, 5 / 1 / 0, 91.7, `skip`) and `us-only-node-fintech` (both blockers, 5 / 1 / 1, 78.6, `skip`); the other three hit 429/503. Observations: the flags are stable but the LLM verdicts are not: the same fixture gave a different split on another run or model (extraction and judgment both vary), so the scores are indicative and the Day 6 evals must compare flags and citations rather than exact counts. `latam-ai-agents-builder` scores 45.5 because the candidate has no Go, English or evaluation-suite evidence; `latam-fullstack-react-go` has a free-text time zone ("overlapping local afternoons") that the table cannot read, reported honestly as `timezone_unparsed`. No judgment was downgraded for ungrounded citations (`downgradedUngrounded` 0 in all runs).

### Extraction schema (Day 2)

`JobRequirementsSchema` (`api/src/jobs/job-requirements.schema.ts`, Zod, single source of truth; `null` means "not stated"):

- `title`, `company`, `seniority`, `minYearsExperience`, `employmentType` (`employee | contractor | unknown`), `workModel` (`remote | hybrid | onsite | unknown`), `timezone`, `englishLevel`, `salary`.
- `location { allowedRegions[], usOnly, notes }` and `workAuthorization { required, country, sponsorshipOffered }`: the inputs of the US-only and work-authorization flags.
- `requirements[] { category (language | framework | database | cloud | practice | domain | soft | other), name, importance (required | preferred), minYears, quote }`. `quote` is a verbatim excerpt; requirements whose quote is not in the posting are dropped and counted in `meta.droppedUngrounded` (ADR-017).

Day 2 result on the 5 synthetic fixtures with `gemini-3.5-flash` (`npm run extract:fixtures`, free tier): all 5 matched their expected key facts, 0 requirements dropped (see `api/test/fixtures/jobs/`). The fixtures are synthetic stand-ins modeled on real postings, never copied; Day 6 extended the set to 8 (see below).

## Evals (Day 6)

Quality of prompts is gated by evals, not by impressions (ADR-009, implemented as ADR-027). Deviation from the original idea: the committed fixtures are **synthetic** postings modeled on real ones (no third-party text is published), and the only candidate is the synthetic `synthetic-alex` (Argentina, authorized for AR, UTC-3); the real CV is never used by the evals.

- 8 fixtures: 5 in `api/test/fixtures/jobs/` (Day 2) and 3 in `api/test/fixtures/jobs/eval/` (a work-authorization blocker without a US-only role, a time zone warning, a strong LATAM match). Each has `<name>.expected.json` (extraction key facts) and `<name>.eval.json` (expected recommendation, one value or a list of acceptable ones, and the exact set of expected flags).
- `npm run eval` (in `api/`) runs the real extraction and match for each fixture. **Decides the exit code:** flags precision and recall (default 100%) and recommendation accuracy (default 80%). **Informational only:** per-requirement verdicts, the score and the extraction key facts. The report names the model chain and the model that answered each call.
- Not part of CI (needs a Gemini key and quota); the comparison and report logic is unit-tested.

Last full run (2026-12-15, `gemini-3.5-flash-lite` answered every call, free tier, about 12 minutes under rate limits):

| Check | Result |
| --- | --- |
| Recommendation accuracy | 8/8 (threshold 80%) |
| Flags precision / recall | 100% / 100%, TP 7, FP 0, FN 0 (threshold 100%) |
| Extraction key facts | 7/8, informational (mismatch on `tz-cet-hours-platform`) |
| Verdicts and score | indicative only |

Caveats: synthetic candidate and fixtures, eight fixtures are a regression harness and not a statistical sample, results vary by model and run, and the fallback chain (unit-tested) was not triggered in this run.

## Phase 2 (not in the MVP)

- JWT authentication.
- Grounded cover-letter generation with an anti-hallucination check against CV evidence.
- Deployment to Cloud Run.

## Later

Optional or deferred, in rough priority order:

- **T8 — analyze a posting by link** (optional, not started). Server-side fetch of public https postings only (JSON-LD `JobPosting` first, then Greenhouse / Lever / Ashby public APIs, readable text last), SSRF-safe (https only, private, loopback and link-local ranges blocked also after redirects, size and time limits, no cookies), falling back to the paste flow. LinkedIn and other login-walled hosts are rejected by design with a "paste the text" message. Needs independent security verification.
- README screenshots, taken together with the author.
- Flags that read `location.allowedRegions`; fewer approximations in the time zone table (daylight saving time).
- Store the model that answered (after a fallback) in `jobs` and `matches` instead of the configured one.
- De-duplicate repeated `POST /jobs/:jobId/match` calls.
- Phase 2 items above.
