# AGENTS.md — api/

Guide for AI agents analyzing this directory of the Job Fit Copilot repository. Facts only.

## Role of this directory

Backend of Job Fit Copilot. It owns the database, the LLM integration (Gemini), requirement extraction, CV ingestion, and matching. The frontend lives in `../web/`.

## Current status

**Day 0 — planning.** No application code and no tests yet. The NestJS scaffold is planned for Day 1. How to run will be added then.

## Planned module layout

- `LlmModule` — Gemini client for generation and embeddings; schema-validated structured output with bounded retries and explicit failure.
- `JobsModule` — `POST /jobs`, `GET /jobs/:id`; requirement extraction and storage.
- `ProfileModule` — CV ingestion: PII redaction (phone, address, email), splitting into evidence items, embeddings stored in pgvector.
- `MatchModule` — `GET /jobs/:id/match`: vector search per requirement, LLM judgment (covered / partial / missing) citing evidence, red flags (US-only, work authorization, incompatible hours).

## Tech stack (planned)

NestJS, TypeScript (strict), TypeORM with raw SQL for vector operations, Postgres + pgvector, Gemini free tier, Docker Compose (`docker-compose.yml` at the repository root; see ADR-011 in [`../docs/DECISIONS.md`](../docs/DECISIONS.md)).

## Conventions

- TypeScript in strict mode.
- Tests alongside behavior; evals built from real job postings gate prompt changes.
- Conventional Commits.
- No secrets in git: `.env` is ignored; the `.env.example` template is committed.
- CV text is redacted of PII before being sent to Gemini.

## How it is built

The author directs AI coding agents using written specs, small tasks and review loops; generated code is reviewed and tested by the author before acceptance.

## Repository context

Plan, decisions and the repository-level agent guide: [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
