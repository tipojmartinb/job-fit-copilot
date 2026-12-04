# AGENTS.md — web/

Guide for AI agents analyzing this directory of the Job Fit Copilot repository. Facts only.

## Role of this directory

Frontend of Job Fit Copilot: a minimal Next.js UI that calls the backend API (`../api/`) and displays requirements, coverage verdicts with cited evidence, and red flags. It holds no business logic and no LLM access.

## Current status

**Day 0 — planning.** No application code and no tests yet. The Next.js scaffold is planned for Day 5. How to run will be added then.

## Planned scope

- A page to submit a job posting text.
- A results view: requirements, verdict per requirement (covered / partial / missing) with cited CV evidence, and flags.
- Backend URL read from `NEXT_PUBLIC_API_URL`.

## Tech stack (planned)

Next.js (React), TypeScript (strict).

## Conventions

- TypeScript in strict mode.
- Tests alongside behavior.
- Conventional Commits.
- No secrets in git: `.env*` is ignored, the `.env.example` template is committed. `NEXT_PUBLIC_*` values are exposed to the browser, so never put secrets in them.

## How it is built

The author directs AI coding agents using written specs, small tasks and review loops; generated code is reviewed and tested by the author before acceptance.

## Repository context

Plan, decisions and the repository-level agent guide: [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
