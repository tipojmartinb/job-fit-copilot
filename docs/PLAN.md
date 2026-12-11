# Plan — Job Fit Copilot MVP

Scope: a working MVP in one week, at roughly 1.5–2 hours per day. Anything not listed here is Phase 2.

## Daily checklist

- [x] **Day 1** — Docker Compose (Postgres + pgvector, `docker-compose.yml` at the repository root), NestJS scaffold in `api/`, health endpoint, first Gemini call.
- [x] **Day 2** — Job requirement extraction with schema validation, retries, error handling (`POST /jobs`, `GET /jobs/:id`, `jobs` table via migration, grounding check, 5 synthetic fixtures; ADR-016 to ADR-018).
- [ ] **Day 3** — CV ingestion (PII redaction), evidence embeddings in pgvector.
- [ ] **Day 4** — Matching (vector search + LLM judgment with citations) and flags.
- [ ] **Day 5** — Minimal Next.js UI in `web/`.
- [ ] **Day 6** — Evals with real postings + tests.
- [ ] **Day 7** — README/AGENTS polish, publish readiness (push/publish is the author's decision).

## Architecture

```mermaid
flowchart LR
    Web["Next.js web<br/>(web/)"] -->|HTTP/JSON| Api["NestJS API<br/>(api/)"]
    Api -->|SQL + vector search| Db[("Postgres + pgvector")]
    Api -->|generation| Gemini["Gemini API"]
    Api -->|embeddings| Gemini
```

NestJS modules: `LlmModule` (Gemini client, schema-validated output with bounded retries; implemented), `JobsModule` (requirement extraction and storage; implemented on Day 2), `ProfileModule` (CV ingestion, planned), `MatchModule` (planned).

## Draft API

This is a draft; it will be refined while building.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/jobs` | Day 2, implemented. Body `{ text }` (trimmed, 200–20000 chars). Extracts requirements as validated JSON and stores the job. `201 { id, requirements, meta: { model, droppedUngrounded, elapsedMs } }`; `400` invalid body; LLM failures: `429` rate limited, `502` unavailable / invalid output. |
| `GET` | `/jobs/:id` | Day 2, implemented. `200 { id, requirements, model, createdAt }`, `404` unknown id, `400` invalid uuid. |
| `GET` | `/jobs/:id/match` | Match requirements to CV evidence; return verdicts (covered / partial / missing) with cited evidence and flags. |
| `POST` | `/profile/cv` (or equivalent) | Ingest the CV: redact PII, split into evidence items, embed and store. |
| `GET` | `/health` | Liveness check (Day 1). |

## Draft data model

Partly implemented (Day 2); the rest is finalized in Days 3–4.

- `jobs` (implemented, migration `CreateJobsTable1797005115112`) — `id uuid` primary key (`gen_random_uuid()`), `raw_text text`, `requirements jsonb` (the whole validated extraction), `model text`, `created_at timestamptz` (default `now()`). Requirements live inside the jsonb column; there is no separate `requirements` table (decision: the extraction is read and written as one unit; matching on Day 4 iterates the array).
- `evidence` — id, CV section, text (PII redacted), `embedding vector(3072)`.
- `matches` — id, requirement id, verdict (covered / partial / missing), cited evidence ids, rationale, created at.

The vector dimension is set by the Gemini embedding model. Verified on Day 1 with the free-tier key (`npm run smoke:gemini`): `gemini-embedding-001` returns **3072**-dimensional vectors by default, so the column is `vector(3072)`. Notes for the first migration (Day 3):

- pgvector's `vector` type can only be indexed (HNSW/IVFFlat) up to 2000 dimensions. With a single CV (tens to hundreds of evidence items) an exact scan without an index is fast enough, so the MVP does not need one.
- The SDK accepts `outputDimensionality` for embeddings (not exercised yet). If an index is ever needed, use a smaller output dimension or a `halfvec` column; changing the dimension requires re-embedding all evidence.
- Model names come from `GEMINI_MODEL` / `GEMINI_EMBEDDING_MODEL` (ADR-014). Changing the embedding model means re-embedding.

### Extraction schema (Day 2)

`JobRequirementsSchema` (`api/src/jobs/job-requirements.schema.ts`, Zod, single source of truth; `null` means "not stated"):

- `title`, `company`, `seniority`, `minYearsExperience`, `employmentType` (`employee | contractor | unknown`), `workModel` (`remote | hybrid | onsite | unknown`), `timezone`, `englishLevel`, `salary`.
- `location { allowedRegions[], usOnly, notes }` and `workAuthorization { required, country, sponsorshipOffered }`: the inputs of the US-only and work-authorization flags.
- `requirements[] { category (language | framework | database | cloud | practice | domain | soft | other), name, importance (required | preferred), minYears, quote }`. `quote` is a verbatim excerpt; requirements whose quote is not in the posting are dropped and counted in `meta.droppedUngrounded` (ADR-017).

Day 2 result on the 5 synthetic fixtures with `gemini-3.5-flash` (`npm run extract:fixtures`, free tier): all 5 matched their expected key facts, 0 requirements dropped (see `api/test/fixtures/jobs/`). The fixtures are synthetic stand-ins; the real postings stay the Day 6 eval set.

## Eval approach

Quality of prompts is gated by evals on real postings, not by impressions.

- Fixtures are real postings I analyzed during my job search.
- LATAM-eligible (expected: no blocking flag): Kake, Webflow, Svitla, Velozient.
- US-only (expected: US-only / work-authorization flag raised): Alkami, Lively.
- Checks: extracted requirements conform to the schema; expected flags are raised or not raised; verdicts cite existing evidence items.
- Run on every prompt change; record results in the repository.

## Phase 2 (not in the MVP)

- JWT authentication.
- Grounded cover-letter generation with an anti-hallucination check against CV evidence.
- Deployment to Cloud Run.
