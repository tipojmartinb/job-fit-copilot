# Job Fit Copilot — Web (`web/`)

Frontend of **Job Fit Copilot**, an LLM-powered tool that analyzes job postings against a CV.

## Purpose

A small Next.js UI (the analyzer page, plus a Profile page to load your CV) to paste a job posting, pick a candidate (a CV already loaded in the API) and see the result: the recommendation and score, red flags (US-only, work authorization, incompatible hours), and one verdict per requirement (covered / partial / missing) with the CV evidence cited. All analysis is done by the backend API; the web app holds no secrets and no business logic.

## Status

**Day 5 — complete; MVP feature-complete.** Later days changed the API (model fallback, evals) and the documentation, not the UI's behaviour; the interface was restyled afterwards (violet accent, light and dark themes, reduced-motion support) with behaviour and copy unchanged. 228 tests passing in 18 files at the last run. After Day 5 the Profile page was added, and the Recent analyses list now shows, for the selected candidate, each job's stored recommendation and score (or *Not analyzed yet*). Optional next step: a link field next to the paste flow (T8, not started; LinkedIn links will be rejected by design with a "paste the text" message). The main page (`src/app/page.tsx`) has:

- a form: candidate selector (from `GET /profile`), a textarea with a live character counter (200–20000, enforced before submit), an **Analyze** button that runs `POST /jobs` then `POST /jobs/:id/match` with step-by-step progress (`aria-live`) and a **Cancel** option;
- results: summary card (recommendation, score, counts, model, elapsed time), flags ordered blocker → warning → info with their quoted source, requirements ordered required first with verdict badges (text + icon + color), rationale and a collapsible **Evidence** list marking the cited items;
- **Recent analyses** (`GET /jobs`): click one to load the stored job and its latest match for the selected candidate (no LLM call); when no match is stored, a **Run match** button computes it.

A second page, **Profile** (`/profile`), loads your CV from the interface instead of the CLI:

- paste the text or pick a `.txt`, `.pdf` or `.docx` file (up to 5 MB). The file is converted to text **in the browser and never uploaded**; the text appears in an editable box, with an in-app guide to export a CV as text. Scanned PDFs (no text layer), encrypted or corrupt files, legacy `.doc`, oversized and implausibly large files get a clear message;
- settings: label, terms to hide, country, authorized countries, UTC offset;
- **Review** (`POST /profile/cv/preview`) shows the redacted text and what was removed; **Save profile** (`POST /profile/cv`) is enabled only after a review of the current text and terms, and warns before replacing an existing label;
- **Stored profiles**: list, view the stored evidence, delete with a confirmation.

Local use only: the API has no authentication yet, and the page says so. `pdfjs-dist` and `mammoth` are loaded with a dynamic `import()` only when a PDF or DOCX is picked (they are not part of the initial JavaScript of either page; the PDF.js worker is served as a static asset of the app, not from a CDN).

Errors are mapped to friendly messages: validation (400, with the field messages), not found, Gemini rate limit (429: wait a minute and retry), model failures (502, showing the failure kind), and "API not reachable at <url>". If the match step fails after the posting was extracted, **Retry the match** repeats only the match.

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind CSS 4, Zod (every API response is validated), Vitest + React Testing Library + jsdom. No state library and no UI kit: React state and hooks only. Fonts are the system fonts (no font request at build or run time).

## How to run

```bash
# 1. From the repository root: Postgres + pgvector
docker compose up -d --wait

# 2. API (see ../api/README.md): migrations, a CV, then start it on port 3001
cd api && npm ci
DATABASE_URL=postgres://jfc:jfc@localhost:5432/jfc npm run migration:run
npm run ingest:cv -- data/my-cv.txt --label me --redact "Your Full Name" --country AR --authorized AR --utc-offset-minutes -180
npm run start:dev

# 3. Web, in another terminal — `npm ci` installs exactly what package-lock.json pins (same as CI)
cd web && npm ci && npm run dev
# open http://localhost:3000
```

To try it without your own CV, ingest the synthetic one (`api/test/fixtures/cv/synthetic-cv.txt`, see the API README) and paste one of the synthetic postings in `api/test/fixtures/jobs/*.txt`.

## Configuration

Copy the environment template (`.env.example`) to `.env.local` and adjust. Never commit real secrets.

| Key | Where | Description | Default |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `web/` (inlined into the browser bundle when the dev server or the build starts) | Base URL of the API | `http://localhost:3001` |
| `WEB_ORIGIN` | `api/` (not a web setting) | The single origin the API allows through CORS: it must equal the origin where this app is served | `http://localhost:3000` |

`NEXT_PUBLIC_*` values are public by design (they end up in the JavaScript sent to every browser): the web app has no secret, and the Gemini key lives only in the API's environment. The browser calls the API directly (ADR-024), so if you serve the web app from another origin (for example `http://localhost:3100`), set `WEB_ORIGIN` to that origin in the API's environment and restart the API, otherwise the browser blocks the calls (the page then shows "API not reachable"). If the API is not on port 3001, set `NEXT_PUBLIC_API_URL` and restart the web server.

Next.js sends anonymous telemetry by default; set `NEXT_TELEMETRY_DISABLED=1` or run `npx next telemetry disable` to turn it off.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (jsdom): API client, helpers, components, the page flow. `fetch` is faked: no network, no API needed |

## Structure

```
src/
├── app/                page.tsx (renders <AnalyzerApp />), profile/page.tsx (renders <ProfileApp />),
│                       layout.tsx, globals.css
├── components/         AnalyzerApp (state + flow), JobForm, RecentJobs, ResultView,
│                       SummaryCard, FlagList, RequirementRow, EvidenceList, Badge, ErrorNotice,
│                       BrandMark, Spinner, ui.ts (shared class strings);
│                       Profile page: ProfileApp (state + flow), AppHeader, CvInput, CvHowTo,
│                       ProfileSettings, ChipInput, ReviewPanel, StoredProfiles, ConfirmDialog
├── lib/
│   ├── schemas.ts      Zod schemas of every API response (single file, mirrors api/)
│   ├── api.ts          typed client + error mapping (ApiError kinds)
│   ├── analysis.ts     the UI flows: analyze (POST /jobs + match), load stored, retry match
│   ├── ordering.ts     flags by severity, required requirements first
│   ├── validation.ts   posting length limits (200–20000, trimmed like the API)
│   ├── cv-import.ts    browser-side CV file import: limits, type and signature checks, errors
│   ├── extract-pdf.ts  PDF.js text extraction (lazy, dynamic import)
│   ├── extract-docx.ts mammoth plain-text extraction (lazy, dynamic import)
│   └── profile-form.ts Profile form limits, validation and request builder
└── test/               fixtures.ts (synthetic data builders), file-fixtures.ts (tiny synthetic PDF/DOCX)
```

## Related

- Backend: [`../api/`](../api/) (NestJS, Postgres + pgvector, Gemini).
- Repository documents: [`../README.md`](../README.md), [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
