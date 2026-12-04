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

**Day 0 — planning.** This directory has no application code yet: the NestJS scaffold is planned for Day 1. Run instructions will be added then.

## Planned API (draft)

- `POST /jobs` — submit a posting, extract requirements.
- `GET /jobs/:id` — job with its requirements.
- `GET /jobs/:id/match` — verdicts with cited evidence, and flags.
- `POST /profile/cv` (or equivalent) — ingest the CV.
- `GET /health` — liveness.

## Configuration

Copy the environment template (`.env.example`) to `.env` and fill in values. Never commit `.env`.

## Related

- Frontend: [`../web/`](../web/) (Next.js).
- Repository documents: [`../README.md`](../README.md), [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
