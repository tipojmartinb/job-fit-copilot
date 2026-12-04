# Job Fit Copilot — Web (`web/`)

Frontend of **Job Fit Copilot**, an LLM-powered tool that analyzes job postings against a CV.

## Purpose

A minimal Next.js UI to submit a job posting and view the result: extracted requirements, coverage verdicts (covered / partial / missing) with the CV evidence cited, and red flags (US-only, work authorization, incompatible hours). All analysis is done by the backend API.

## Planned stack

Next.js (React), TypeScript (strict).

## Status

**Day 0 — planning.** This directory has no application code yet: the Next.js scaffold is planned for Day 5.

## Configuration

Copy the environment template (`.env.example`) to `.env.local` and adjust. `NEXT_PUBLIC_API_URL` points to the backend (default `http://localhost:3001`). Never commit real secrets.

## Related

- Backend: [`../api/`](../api/) (NestJS, Postgres + pgvector, Gemini).
- Repository documents: [`../README.md`](../README.md), [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
