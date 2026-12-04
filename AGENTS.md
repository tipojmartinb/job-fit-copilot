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
| `api/` | Backend: NestJS API, database access, LLM integration (not scaffolded yet) |
| `web/` | Frontend: minimal Next.js UI (not scaffolded yet) |
| `docker-compose.yml` | Planned for Day 1, at the repository root (not present yet) |

`api/` and `web/` each have their own `README.md` and `AGENTS.md`. Internal working notes are git-ignored and not part of the repository.

## Architecture summary

Next.js web → NestJS API → Postgres (pgvector). The API calls Gemini for generation and embeddings. Planned API modules: `LlmModule`, `JobsModule`, `ProfileModule`, `MatchModule`. Diagram and draft API/data model are in [`docs/PLAN.md`](docs/PLAN.md).

## Tech stack

- Backend: NestJS, TypeScript, TypeORM (raw SQL for vector operations), Postgres + pgvector.
- LLM: Google Gemini (free tier) for generation and embeddings; structured output validated with a schema (e.g. Zod).
- Frontend: Next.js (React), TypeScript.
- Local environment: Docker Compose.

## Current status

**Day 0 — planning.** Only the repository structure and documentation exist (no commits yet). There is no application code, no tests, and no running service yet. Daily progress is tracked in [`docs/PLAN.md`](docs/PLAN.md).

## How it is built

The author directs AI coding agents inside a controlled harness: written specs, small tasks, and review loops. Generated code is reviewed and tested by the author before it is accepted.

## Key decisions

See [`docs/DECISIONS.md`](docs/DECISIONS.md) (ADR-001 to ADR-012): single repository (monorepo; ADR-012 supersedes the original two-repo ADR-001), NestJS, Next.js, Postgres + pgvector, TypeORM with raw SQL, Gemini free tier with PII redaction, schema-validated LLM output, local Docker Compose only, evals on real postings, secrets only in `.env`, `docker-compose.yml` at the repository root.

## What to look at to evaluate the project

- [`docs/DECISIONS.md`](docs/DECISIONS.md) — rationale and trade-offs.
- [`docs/PLAN.md`](docs/PLAN.md) — scope, architecture, eval approach.
- In `api/` (once implemented): the `LlmModule` structured-output handling, PII redaction, pgvector queries, the match logic, and the eval suite built from real postings.
- Commit history, which should show small, reviewable steps.

## Conventions

- TypeScript in strict mode.
- Tests are written alongside behavior.
- Conventional Commits.
- No secrets in git; `.env` is ignored and `.env.example` templates are committed.
- Documentation in English.
