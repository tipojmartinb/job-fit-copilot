# Plan — Job Fit Copilot MVP

Scope: a working MVP in one week, at roughly 1.5–2 hours per day. Anything not listed here is Phase 2.

## Daily checklist

- [ ] **Day 1** — Docker Compose (Postgres + pgvector, `docker-compose.yml` at the repository root), NestJS scaffold in `api/`, health endpoint, first Gemini call.
- [ ] **Day 2** — Job requirement extraction with schema validation, retries, error handling.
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

Planned NestJS modules: `LlmModule` (Gemini client, schema-validated output), `JobsModule`, `ProfileModule` (CV ingestion), `MatchModule`.

## Draft API

This is a draft; it will be refined while building.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/jobs` | Submit a job posting; extract requirements as validated JSON; return the job id. |
| `GET` | `/jobs/:id` | Return the job and its extracted requirements. |
| `GET` | `/jobs/:id/match` | Match requirements to CV evidence; return verdicts (covered / partial / missing) with cited evidence and flags. |
| `POST` | `/profile/cv` (or equivalent) | Ingest the CV: redact PII, split into evidence items, embed and store. |
| `GET` | `/health` | Liveness check (Day 1). |

## Draft data model

Draft; to be finalized in Days 2–4.

- `jobs` — id, source text, title/company (optional), created at.
- `requirements` — id, job id, category (stack, years, location, work authorization, modality, hours), value, raw excerpt from the posting.
- `evidence` — id, CV section, text (PII redacted), `embedding vector(N)`.
- `matches` — id, requirement id, verdict (covered / partial / missing), cited evidence ids, rationale, created at.

The vector dimension `N` is set by the chosen Gemini embedding model. **To verify in Day 1** (model name, output dimension, whether the dimension is configurable) before writing the first migration.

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
