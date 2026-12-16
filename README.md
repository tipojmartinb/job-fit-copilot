# Job Fit Copilot

[![CI](https://github.com/tipojmartinb/job-fit-copilot/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tipojmartinb/job-fit-copilot/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Paste a job posting, pick a CV, and get an evidence-backed answer to "should I apply?": which requirements the CV covers, which it only partly covers, which are missing, and whether a blocker (US-only role, work authorization, incompatible hours) makes the role a non-starter.

**Who it is for:** job seekers in Latin America who apply to jobs abroad, usually remote roles at foreign companies. For them the first question is often not "do I have the skills?" but "can I even be hired?": many postings are US-only, require work authorization, or assume working hours that do not fit. The tool answers both questions with evidence.

I built it from my own job search, where reading dozens of postings and checking each against my CV is slow and error-prone. It is also a portfolio project: a small, complete LLM application with schema-validated structured output, embeddings in pgvector, deterministic guardrails around the model, and evals that report their own limits.

**Status:** MVP feature-complete (Days 1–7 of the plan) plus loading the profile and a per-candidate history from the UI, runs locally with Docker Compose, not deployed. Optional next step: analyze a posting from a link (see [Limitations and roadmap](#limitations-and-roadmap)).

## Screenshots

All screenshots use a synthetic candidate and synthetic postings; no real CV or company appears.

**A role the CV mostly fits: "Apply with caveats".** The score, the verdict counts, the flags and, below them, every requirement with its cited evidence.

<img src="docs/images/analysis-apply.png" alt="Analysis result with the recommendation Apply with caveats, a 60% score, an informational time zone flag and the requirements list" width="760">

**A role the candidate cannot take: "Skip" despite an 85.7% score.** Two deterministic blockers (US-only role, US work authorization) override the score, and each one quotes the posting text that triggered it.

<img src="docs/images/analysis-blockers.png" alt="Analysis result with the recommendation Skip, an 85.7% score and two blocker flags: us_only and work_authorization" width="760">

**Loading a CV with a privacy review step.** The Profile page shows the redacted text and the redaction counts before anything is saved or sent to Gemini.

<img src="docs/images/profile-review.png" alt="Profile page review step showing what was removed from the CV and the redacted text" width="760">

## How it works

```mermaid
flowchart LR
    P["Job posting<br/>(pasted text)"] --> E["1. Extract requirements<br/>Gemini + Zod schema<br/>verbatim-quote grounding"]
    CV["CV (plain text)"] --> R["PII redaction"] --> M["2. Chunk + embed<br/>Postgres + pgvector"]
    E --> S["3. Per-requirement<br/>vector search (top 3)"]
    M --> S
    S --> J["4. ONE batched LLM judgment<br/>covered / partial / missing<br/>citations must be in the retrieved set"]
    E --> F["5. Flags, score, recommendation<br/>deterministic code"]
    J --> F
    F --> O["Result: verdicts with cited evidence,<br/>flags, score, apply / caveats / skip"]
```

| Step | What happens | Where the trust comes from |
| --- | --- | --- |
| 1. Extract | The LLM turns the posting into JSON (stack, years, location, work authorization, modality, hours). | Zod schema is the single source of truth, bounded retries plus one repair attempt, and every requirement needs a verbatim quote that is checked against the posting; ungrounded ones are dropped and counted. The posting is treated as untrusted data. |
| 2. Ingest the CV | Personal data is redacted first, then the CV is split into self-contained evidence items and embedded. | Redaction runs before anything is embedded or sent to an LLM; there is no code path that embeds raw CV text. You can load a CV from the UI (`/profile`): paste or import it, **review the redacted text**, then save. |
| 3. Retrieve | One query per requirement, all embedded in one call; exact cosine search returns the 3 closest evidence items each. | Relative ranking only, because cosine distances were in a narrow band on real runs. |
| 4. Judge | One LLM call judges every requirement and cites evidence ids. | Code checks the answer: one judgment per requirement, cited ids must belong to that requirement's retrieved items, and an uncited `covered` / `partial` is downgraded to `missing`. |
| 5. Decide | Flags (`us_only`, `work_authorization`, `timezone_overlap`), score and recommendation are computed in plain TypeScript. | Reproducible and unit-tested; each flag quotes the posting text that triggered it. The LLM never decides a flag or the score. |

A match costs 2 Gemini calls regardless of how many requirements the posting has (one embedding batch, one judgment), plus the extraction call.

## Architecture and stack

```
Next.js UI (web/)  ──HTTP/JSON──▶  NestJS API (api/)  ──SQL + vectors──▶  Postgres 17 + pgvector
                                         │
                                         └──────────▶  Gemini (generation + embeddings)
```

| Layer | Choice |
| --- | --- |
| API | NestJS 12, TypeScript (strict), Zod for env, request and LLM-output validation |
| Data | Postgres 17 + pgvector, TypeORM entities and migrations, raw parameterized SQL for vector columns (`vector(3072)`, exact cosine scan) |
| LLM | Google Gemini free tier for generation and embeddings, configurable models with an optional fallback chain |
| UI | Next.js 16 (App Router), React 19, Tailwind CSS 4; every API response is validated with Zod |
| Tests and CI | Vitest, React Testing Library, Supertest; GitHub Actions with `npm ci`, lint, build, unit and e2e tests against a pgvector service |
| Local environment | Docker Compose (Postgres only), Node 26 |

## Key design decisions

Full context, alternatives and trade-offs are in [`docs/DECISIONS.md`](docs/DECISIONS.md) (27 ADRs).

| Decision | Why | ADR |
| --- | --- | --- |
| Postgres + pgvector, exact search, no vector index | One datastore; 3072 dimensions exceed pgvector's 2000-dimension index limit and one CV needs no index | [ADR-004](docs/DECISIONS.md#adr-004--postgres--pgvector-instead-of-a-dedicated-vector-database), [ADR-019](docs/DECISIONS.md#adr-019--evidence-stored-as-vector3072-with-exact-cosine-search-and-no-vector-index) |
| TypeORM for entities, raw SQL for vectors | The ORM has no native pgvector operators | [ADR-005](docs/DECISIONS.md#adr-005--typeorm-with-raw-sql-for-vector-operations) |
| Zod schema as the single source for structured output | One definition gives the type, the Gemini JSON schema and the validation; retries are bounded | [ADR-016](docs/DECISIONS.md#adr-016--schema-validated-structured-output-zod-as-the-single-source-bounded-retries-and-one-repair) |
| Quote grounding, postings as untrusted data | Removes invented requirements without another LLM call; limits prompt injection to values inside the schema | [ADR-017](docs/DECISIONS.md#adr-017--grounding-check-on-verbatim-quotes-job-postings-are-untrusted-data) |
| One batched judgment call with validated citations | Constant cost per match on a rate-limited free tier; hallucinated citations are rejected by code | [ADR-021](docs/DECISIONS.md#adr-021--matching-one-retrieval-query-per-requirement-one-batched-judgment-call) |
| Flags and score are code, not LLM opinions | The outputs that decide "apply or not" must be reproducible and testable | [ADR-022](docs/DECISIONS.md#adr-022--flags-and-score-are-deterministic-code-not-llm-opinions) |
| `POST` computes a match, `GET` only reads it | A match spends quota and can change between runs, so a refresh must not trigger it | [ADR-023](docs/DECISIONS.md#adr-023--post-jobsjobidmatch-computes-get-reads-deviation-from-the-original-plan) |
| Redact PII before embedding, with stated limits | The free tier may use submitted content to improve models | [ADR-006](docs/DECISIONS.md#adr-006--gemini-free-tier-for-llm-and-embeddings-with-pii-redaction), [ADR-020](docs/DECISIONS.md#adr-020--redaction-before-embedding-policy-and-limits) |
| Model fallback chain for text generation only | The free tier leaves a model unusable for hours; embeddings never fall back because vectors from different models are not comparable | [ADR-026](docs/DECISIONS.md#adr-026--model-fallback-for-text-generation-gemini_fallback_models-only-for-transient-or-missing-model-failures) |
| Evals: deterministic checks decide, verdicts are indicative | LLM verdict splits vary by model and run; flags do not | [ADR-027](docs/DECISIONS.md#adr-027--evals-deterministic-checks-decide-llm-verdicts-are-only-indicative) |
| Browser calls the API directly, CORS for one origin | No secret lives in the web app, so a BFF adds a hop for nothing; CORS is not access control | [ADR-024](docs/DECISIONS.md#adr-024--web-ui-nextjs-app-router-client-side-calls-to-the-api-no-bff-zod-validated-responses), [ADR-025](docs/DECISIONS.md#adr-025--cors-restricted-to-one-configured-origin-the-api-stays-unauthenticated-and-local) |
| Monorepo, reproducible installs | One link to share; `npm ci` everywhere, Node pinned | [ADR-012](docs/DECISIONS.md#adr-012--single-repository-monorepo-with-api-web-and-docs), [ADR-013](docs/DECISIONS.md#adr-013--ci-ready-reproducible-builds) |

## LLM engineering: cost, hallucinations and context

How the model is kept cheap, honest and on a short leash. Each point links to the decision record.

**Cost.** The project spends nothing by design, and the number of model calls does not grow with the size of the input.

- Gemini free tier, no payment method ([ADR-006](docs/DECISIONS.md#adr-006--gemini-free-tier-for-llm-and-embeddings-with-pii-redaction)).
- A match is always 2 calls (one embedding batch, one judgment), whether the posting has 8 or 25 requirements. One call per requirement was rejected ([ADR-021](docs/DECISIONS.md#adr-021--matching-one-retrieval-query-per-requirement-one-batched-judgment-call)).
- Retries use backoff with jitter and one repair attempt, so a request makes at most 6 calls ([ADR-016](docs/DECISIONS.md#adr-016--schema-validated-structured-output-zod-as-the-single-source-bounded-retries-and-one-repair)).
- The fallback model is used only for rate limits, outages and missing models, never for invalid input, and embeddings never fall back because vectors from different models are not comparable ([ADR-026](docs/DECISIONS.md#adr-026--model-fallback-for-text-generation-gemini_fallback_models-only-for-transient-or-missing-model-failures)).
- Flags, score and recommendation are plain code, and the CV preview makes no model call. Evals are not in CI because they spend quota.
- Input is capped: postings 200 to 20,000 characters, CVs up to 30,000, search queries up to 500.

**Hallucinations.** The model proposes; code checks.

- Output must match a Zod schema, with bounded retries and one repair ([ADR-016](docs/DECISIONS.md#adr-016--schema-validated-structured-output-zod-as-the-single-source-bounded-retries-and-one-repair)).
- Every extracted requirement carries a verbatim quote from the posting. If the quote is not in the text, the requirement is dropped and counted ([ADR-017](docs/DECISIONS.md#adr-017--grounding-check-on-verbatim-quotes-job-postings-are-untrusted-data)).
- A verdict can only cite evidence that retrieval actually returned; a `covered` or `partial` without a valid citation is downgraded to `missing` ([ADR-021](docs/DECISIONS.md#adr-021--matching-one-retrieval-query-per-requirement-one-batched-judgment-call)).
- The model never decides a flag, the score or the recommendation, and each flag quotes the text that triggered it ([ADR-022](docs/DECISIONS.md#adr-022--flags-and-score-are-deterministic-code-not-llm-opinions)).
- Deterministic checks gate the evals; verdict splits are reported as indicative ([ADR-027](docs/DECISIONS.md#adr-027--evals-deterministic-checks-decide-llm-verdicts-are-only-indicative)).

**Context.** The prompt only holds what the answer needs.

- Retrieval, not the whole CV: only the 3 closest evidence items per requirement enter the judgment prompt, deduplicated and capped at about 700 characters each. The CV is split into self-contained evidence items first.
- Job postings are untrusted data: delimited in the prompt and never followed as instructions, so an injection attempt can only change values inside the schema ([ADR-017](docs/DECISIONS.md#adr-017--grounding-check-on-verbatim-quotes-job-postings-are-untrusted-data)).
- Personal data is redacted before anything is embedded or sent, and the UI asks for a review first ([ADR-020](docs/DECISIONS.md#adr-020--redaction-before-embedding-policy-and-limits)).

**What it does not do yet.** These are known gaps, not oversights:

- **No spend cap or token accounting.** Cost control comes from the design above, not from metrics. The service does not set `maxOutputTokens` or `temperature`, and it does not log token usage.
- **No rate limiting on the API**, because it has no authentication yet. It is meant for localhost.
- **The quote check proves the text exists, not that the requirement was derived correctly from it**, and facts outside the requirements list are not quote-checked ([ADR-017](docs/DECISIONS.md#adr-017--grounding-check-on-verbatim-quotes-job-postings-are-untrusted-data)).
- **One long judgment prompt can dilute the model's attention**, and if that call fails the whole match fails ([ADR-021](docs/DECISIONS.md#adr-021--matching-one-retrieval-query-per-requirement-one-batched-judgment-call)).
- **The evals are small and synthetic**: a regression harness, not a statistical sample (see [Evals](#evals)).

## Evals

`npm run eval` runs every fixture through the real pipeline (extraction, then match) against one synthetic candidate and compares the outcome with an expected file stored next to each posting. Only deterministic checks decide the exit code.

Last full run (2026-12-15), 8 fixtures, model `gemini-3.5-flash-lite` for every call:

| Check | Result | Threshold | Decides pass/fail |
| --- | --- | --- | --- |
| Recommendation accuracy | **8/8** | 80% | yes |
| Flags precision / recall | **100% / 100%** (TP 7, FP 0, FN 0) | 100% / 100% | yes |
| Extraction key facts | 7/8 (one mismatch, on `tz-cet-hours-platform`) | none | informational |
| covered / partial / missing verdicts and score | printed as INDICATIVE | none | no |

Read these numbers with the caveats:

- **Synthetic data.** The candidate and the 8 postings are synthetic (the postings are modeled on real ones, not copied). Eight fixtures are a regression harness, not a statistical sample.
- **Model variance.** The verdict split changes between models and runs, so the recommendation check lists several acceptable values where the split can legitimately decide it. Numbers are only comparable when the same model answered; the report prints the model per fixture.
- **Fallback not exercised.** The model fallback chain is unit-tested, but it was not triggered in this run: every call was answered by the same model.
- **Not in CI.** The eval needs a Gemini key and quota (about 3 calls per fixture; the run took about 12 minutes under free-tier rate limits). Its comparison, scoring and report logic is unit-tested and runs in CI.

## Privacy and safety

- **Redaction first.** Emails, phone numbers, links and caller-listed terms (name, address, ID numbers) are replaced before a CV is chunked, embedded or stored. The API and the CLI report counts only, never the values. Redaction is pattern-based and best-effort, not anonymization; its limits are written down in [ADR-020](docs/DECISIONS.md#adr-020--redaction-before-embedding-policy-and-limits).
- **Real CV stays local.** It lives in the git-ignored `api/data/`; tests, evals and demos use a synthetic CV only.
- **Review before anything leaves your machine.** The Profile page shows the redacted text and the redaction counts through a preview endpoint that embeds nothing, calls no LLM and writes nothing, and keeps **Save** disabled until the current text and terms have been reviewed; saving over an existing label warns first. PDF and DOCX files are converted to text in the browser and never uploaded (limits: 5 MB, 50 PDF pages, 30 s, and a cap on the size a DOCX declares).
- **Keys only in the environment file.** `.env` files are git-ignored and only `.env.example` templates are committed. CI uses a dummy key and never calls Gemini. Error messages carry the failure kind and status, never the key or raw SDK text.
- **Dev-only playground.** The `/llm/*` routes for trying Gemini from Postman answer 404 when `NODE_ENV=production`, unless explicitly enabled.
- **CORS for a single origin** (`WEB_ORIGIN`, no wildcard, no credentials). This only controls browsers: the API has no authentication yet, so keep it on localhost.
- **Free-tier data use.** Google may use content sent through the Gemini free tier to improve its models. That is why redaction comes first; for real use, a paid tier or a local model removes the risk.

## Use it with your own CV

Nothing here is tied to my CV. Any applicant, especially from Latin America, can run it locally with their own CV and their own Gemini key:

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com) and put it in `api/.env` as `GEMINI_API_KEY` (steps in [Run it locally](#run-it-locally)).
2. Load your CV on the Profile page (`/profile`) or with `npm run ingest:cv`. Set your country, the countries you are authorized to work in and your UTC offset, because the flags are computed from them.
3. Paste a job posting, pick your profile and read the result.

### The Gemini free tier

The free tier lets you call the Gemini API without paying; which models are free, and the per-minute and per-day limits, depend on the model and change over time (some models have no free tier at all). Check the current [pricing](https://ai.google.dev/gemini-api/docs/pricing) and [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) before relying on a number.

I chose it so the project costs nothing and anyone can reproduce it without a payment method. It has two consequences, and both shaped the design:

- **Rate limits.** A model can be unusable for hours. That is why a match costs a constant number of calls (batching), failures are retried with backoff, and there is an optional model fallback chain.
- **Data use.** Google may use content sent through the free tier to improve its models. That is why personal data is redacted before anything is embedded or sent, and why you should review the redacted text before saving ([Privacy and safety](#privacy-and-safety)).

For real use, a paid tier or another provider removes the data-use risk. The Gemini client sits behind one injectable service ([ADR-014](docs/DECISIONS.md)), so a different provider means changing that module; the 3072-dimension embedding column is tied to the current embedding model ([ADR-019](docs/DECISIONS.md)).

### Who it is built for

The goal is to help applicants in Latin America apply to jobs abroad, so the flag rules (`us_only`, `work_authorization`, `timezone_overlap`) were designed and tested for a candidate in the region looking at remote roles in other countries. The time zone table is small and daylight saving time is approximated. If your situation is different, check the flags and `api/src/matching/timezone.ts` and `countries.ts` before trusting them (see [Limitations and roadmap](#limitations-and-roadmap)).

## Run it locally

Prerequisites: Docker with Compose, Node 26 (`.nvmrc`), a Gemini API key (free tier, see above).

```bash
# 1. Postgres 17 + pgvector, image pgvector/pgvector:pg17 (repository root)
docker compose up -d --wait

# 2. API
cd api
cp .env.example .env                     # then set GEMINI_API_KEY in api/.env
npm ci
DATABASE_URL=postgres://jfc:jfc@localhost:5432/jfc npm run migration:run   # local-only value from docker-compose.yml

# 3. Load the synthetic candidate (real Gemini embedding calls)
npm run ingest:cv -- test/fixtures/cv/synthetic-cv.txt --label synthetic-alex \
  --redact "Alex Example" --redact "Calle Ficticia 4321" --redact "LIC-0000-FAKE-99" \
  --country AR --authorized AR --utc-offset-minutes -180

# 4. Start the API on :3001
npm run start:dev

# 5. Web UI on :3000 (another terminal)
cd web && npm ci && npm run dev
```

Open http://localhost:3000, pick `synthetic-alex`, and paste one of the synthetic postings in `api/test/fixtures/jobs/*.txt`. The **Recent analyses** list shows, for the selected candidate, each job's stored recommendation and score, or *Not analyzed yet* (a job is shared between candidates; only its match is per candidate).

You can also load your own CV from http://localhost:3000/profile instead of the CLI (step 3): add your name and city as terms to hide, press **Review**, check the redacted text, then **Save profile**. Run it on localhost only: the API has no authentication.

```bash
# Evals (real Gemini calls, free-tier quota; needs the candidate from step 3)
cd api && npm run eval

# Tests: no network, no API key
cd api && npm test                       # unit tests (752)
cd api && npm run test:e2e               # e2e, needs the database from step 1
cd web && npm test                       # UI tests (233)
npm run lint && npm run build            # in api/ and in web/
```

Without Docker Compose, any Postgres 17 that has the `vector` extension available works: create a database, run `CREATE EXTENSION IF NOT EXISTS vector;` (what `docker/db/init/01-extensions.sql` does) and point `DATABASE_URL` at it. The reference image is `pgvector/pgvector:pg17`, the same one CI uses; the Compose file creates the user, password and database `jfc` for local use only.

### Common problems

| Symptom | What to do |
| --- | --- |
| `docker compose up` fails because port 5432 is in use | Stop the other Postgres, or change the host port in `docker-compose.yml` (for example `"5433:5432"`) and use the same port in `DATABASE_URL`. |
| You want a clean database | `docker compose down -v` deletes the volume, so every stored profile, job and match is lost. Then repeat steps 1 to 3. |
| The UI says no CV has been loaded | Run step 3, or load a CV on the Profile page, then press **Reload candidates**. |
| Gemini answers 429 or 503 for hours (free-tier limits) | Set `GEMINI_FALLBACK_MODELS` in `api/.env` (comma-separated list) so the next model is tried; see "Model fallback" in [`api/README.md`](api/README.md). |
| Scripts spend quota | `ingest:cv`, `extract:fixtures`, `match:fixtures` and `eval` call Gemini for real; `npm test` and `npm run test:e2e` never do. |

Per-app details: [`api/README.md`](api/README.md) (endpoints, configuration, scripts) and [`web/README.md`](web/README.md).

## How this was built

I direct AI coding agents inside a controlled workflow and review what they produce; the code is not accepted on trust.

- **Specs first.** Requirements live in a task document that quotes my instructions verbatim, with numbered specs and a task table. It is internal working material and git-ignored, so it is not in this repository.
- **Tests first.** Behavior changes start with failing tests; each module was verified with lint, build, unit and e2e tests before moving on.
- **Small, verified commits.** One reviewable slice per day or task, in Conventional Commits; the history shows the steps.
- **Independent verification for risky changes.** For example, the CI pipeline change was checked by a separate verification pass, and each feature was also run against the real free-tier Gemini, to catch what fakes cannot, such as Gemini rejecting parts of a JSON schema.
- **I decide scope.** Examples: single repo instead of two, local-only instead of a deploy, a UI instead of a Postman script, synthetic-only evals, and the optional link feature.

The agent-facing guide for this repository is [`AGENTS.md`](AGENTS.md).

## Limitations and roadmap

Known limitations:

- Not deployed: local Docker Compose only, no public demo URL.
- No authentication. Keep the API on localhost; CORS does not protect it from non-browser clients. This matters more now that the UI can upload and delete profiles.
- The DOCX import checks the size a file declares, but a crafted DOCX that lies about it can still make the browser tab that opens it use a lot of memory (the data never leaves the browser). A hard fix needs a terminable Worker.
- Text files that are not UTF-8 are decoded with replacement characters; the UI warns when that happens.
- Flags do not read `location.allowedRegions` yet (a role open only to "Brazil" does not flag an Argentine candidate).
- Daylight saving time is approximated and the time zone table is small; unreadable zones are reported as `timezone_unparsed`.
- Verdicts vary by model and run; stored jobs and matches record the configured model, not the one that answered after a fallback.
- A repeated `POST` match spends quota and adds a row; there is no de-duplication.
- Free-tier rate limits and availability: the first model can be unusable for hours (the reason the fallback chain exists).

Roadmap:

- **T8 (optional): analyze by link.** Server-side fetch of public https postings only (structured data first, then public ATS APIs, then readable text), SSRF-safe, falling back to the paste flow. LinkedIn and other login-walled sites are excluded by design: automated access is blocked and its terms forbid scraping, so the UI will ask you to paste the text.
- **Phase 2** (see [`docs/PLAN.md`](docs/PLAN.md)): JWT authentication, a cover letter grounded on CV evidence with an anti-hallucination check, and a Cloud Run deploy.

## Repository layout

```
job-fit-copilot/
├── README.md                  this file
├── AGENTS.md                  guide for AI agents analyzing this repository
├── docs/
│   ├── PLAN.md                plan, daily outcomes, API and data model
│   ├── DECISIONS.md           architecture decision records (ADR-001 to ADR-027)
│   └── images/                README screenshots (synthetic data only)
├── api/                       NestJS 12 backend (README.md, AGENTS.md)
├── web/                       Next.js 16 frontend (README.md, AGENTS.md)
├── docker-compose.yml         local Postgres 17 + pgvector
└── .github/workflows/ci.yml   CI: api job (with pgvector) and web job
```

## License

[MIT](LICENSE) © 2026 Juan Martín Báscolo.
