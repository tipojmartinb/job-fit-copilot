# Job Fit Copilot

An LLM-powered tool that analyzes job postings against a CV and reports, with cited evidence, how well the candidate fits.

## What it does

1. **Requirement extraction.** Given a job posting, an LLM extracts requirements (stack, years of experience, location, work authorization, modality, hours) as JSON that is validated against a schema.
2. **Semantic matching.** The CV is split into evidence items, embedded, and stored in Postgres with pgvector. Each requirement is matched to the most similar CV evidence by vector search.
3. **Coverage verdicts.** The LLM judges each requirement as `covered`, `partial` or `missing`, citing the CV evidence it relied on.
4. **Red flags.** The tool flags blockers such as US-only roles, work-authorization requirements, and incompatible working hours.

## Why it exists

I built it for my own job search: reading many postings and deciding which ones are worth applying to is repetitive and error-prone. It is also a portfolio project that shows shipped LLM features, embeddings and vector search, evals on real data, and a workflow where I direct AI coding agents and review their output.

## Repository layout

This is a single repository (monorepo) containing the backend, the frontend and the project documentation.

```
job-fit-copilot/
├── README.md                  this file
├── AGENTS.md                  guide for AI agents analyzing this repository
├── docs/
│   ├── PLAN.md                one-week MVP plan, architecture, draft API and data model
│   └── DECISIONS.md           architecture decision records (ADRs)
├── api/                       backend (NestJS 12, TypeORM, Gemini)
├── web/                       frontend (Next.js) — not scaffolded yet
├── docker-compose.yml         local Postgres 17 + pgvector
└── .github/workflows/ci.yml   CI pipeline
```

See [`docs/PLAN.md`](docs/PLAN.md) for the plan and [`docs/DECISIONS.md`](docs/DECISIONS.md) for the decisions and trade-offs.

## Status

**Day 4 — complete.** The API runs locally with Postgres + pgvector, validates its configuration, exposes `GET /health`, and can call Gemini for text generation and embeddings. `POST /jobs` extracts the requirements of a job posting as schema-validated JSON (Zod + Gemini structured output, bounded retries, one repair attempt, a grounding check on verbatim quotes) and stores it; `GET /jobs/:id` returns it. The schema is managed by TypeORM migrations. Verified on 5 synthetic postings with the real Gemini free tier. CV ingestion (Day 3): `POST /profile/cv` (or `npm run ingest:cv`) redacts personal data (emails, phones, links and the names or addresses you list), splits the CV into evidence items, embeds them and stores them in Postgres with pgvector; `POST /profile/:id/search` returns the closest evidence by cosine distance. Verified with a synthetic CV on the real Gemini free tier. Matching (Day 4): `POST /jobs/:jobId/match` embeds one query per requirement, retrieves the top 3 evidence items each, makes one batched LLM judgment (covered / partial / missing, citing evidence ids that code validates against the retrieved set), and computes red flags (US-only, work authorization, incompatible hours), a score and a recommendation deterministically; `GET /jobs/:jobId/match` reads the latest stored result; `npm run match:fixtures` runs it for real on the synthetic postings (all 5 expectations met). Next: the Next.js UI.
