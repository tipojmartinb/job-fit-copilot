# AGENTS.md — web/

Guide for AI agents analyzing this directory of the Job Fit Copilot repository. Facts only.

## Role of this directory

Frontend of Job Fit Copilot: a one-page Next.js UI that calls the backend API (`../api/`) directly from the browser and displays the recommendation, red flags, and coverage verdicts with cited evidence. It holds no business logic, no secrets and no LLM access.

## Current status

**Day 5 — complete.** One page: a form (candidate `<select>` from `GET /profile`, posting textarea with a live counter and the 200–20000 limit enforced client-side, **Analyze** = `POST /jobs` then `POST /jobs/:id/match` with `aria-live` step progress and Cancel through `AbortController`), a results view (summary card, flags ordered blocker > warning > info with severity text and quoted source, requirements ordered required first with verdict badges, collapsible evidence with the cited items marked) and a **Recent analyses** list (`GET /jobs`; selecting one loads `GET /jobs/:id` and `GET /jobs/:id/match?candidateId=`; 404 offers **Run match**). If the match step fails after the job was stored, **Retry the match** repeats only the match. Unit and component tests (Vitest, React Testing Library, jsdom, fake `fetch` / fake client). Verified against the real API and Gemini on a synthetic CV and posting, including CORS from `http://localhost:3000` in a real browser (headless Chrome).

**Profile page (T9b, S10) — implemented.** Route `/profile` (`src/app/profile/page.tsx` renders `<ProfileApp />`), reachable from the **Analyze / Profile** switch in `AppHeader`. The user pastes a CV or picks a `.txt`, `.pdf` or `.docx` file (up to 5 MB); the text is extracted **in the browser and the file is never uploaded**, then shown in an editable textarea. Settings: label, terms to hide (chips), country, authorized countries, UTC offset. **Review** calls `POST /profile/cv/preview` (redacts and chunks only) and shows the redacted text and the counts; **Save profile** (`POST /profile/cv`) is enabled only for a review that matches the current text and terms (editing either invalidates it). Saving over an existing label shows a replace warning first. **Stored profiles** lists `GET /profile`, shows the stored evidence (`GET /profile/:id/evidence`) and deletes (`DELETE /profile/:id`) after a `ConfirmDialog`. A banner says the API has no authentication (local use only). Nothing is sent to the API before the user presses Review or Save (only `GET /profile` runs on load).

## Structure

- `src/app/` — `page.tsx` renders `<AnalyzerApp />`; `layout.tsx` (system fonts, no `next/font/google`); `globals.css` (Tailwind 4, dark mode through `prefers-color-scheme`).
- `src/components/` — `AnalyzerApp` (all state, React hooks only; takes an optional `client` prop for tests), `JobForm`, `RecentJobs`, `ResultView`, `SummaryCard`, `FlagList`, `RequirementRow`, `EvidenceList`, `Badge` (verdict, severity and recommendation badges: text + icon + color), `ErrorNotice`, `ClearButton` (empties the posting and CV text fields; shown only while the field has text, disabled during an analysis), `BrandMark` (inline SVG logo tile), `Spinner` (decorative, spins only with `motion-safe`) and `ui.ts` (shared class strings for cards, buttons, fields and notice tones: change the look there, not per component). Visual language: one violet accent, purple-to-black page gradient in dark mode and lavender-to-white in light mode (`src/app/globals.css`), translucent rounded surfaces, status colours (emerald, amber, red) always paired with a text label and an icon.
- `src/app/profile/page.tsx` — the Profile page. `src/components/` also holds the Profile UI: `ProfileApp` (state and flow; optional `client` and `extractors` props for tests), `AppHeader` (title and page switch, shared by both pages), `CvInput` (textarea and file picker), `CvHowTo` (how to get a CV as text), `ProfileSettings` and `ChipInput`, `ReviewPanel`, `StoredProfiles`, `ConfirmDialog`.
- `src/lib/cv-import.ts` — `importCvFile(file, extractors)`: size limit (5 MB, checked before reading), type by extension and by content signature (`%PDF-`, zip `PK`), UTF-8/UTF-16 text, a 30 s timeout, a zip-bomb guard for DOCX (declared unpacked size from the central directory, max 50 MB), `CvImportError` with fixed messages that never echo file content. `extract-pdf.ts` (PDF.js "legacy" build; worker emitted as a build asset through `new URL(..., import.meta.url)`, no CDN; max 50 pages) and `extract-docx.ts` (mammoth `extractRawText`, plain text only) are loaded with a dynamic `import()` only when such a file is picked, so `pdfjs-dist` and `mammoth` are not in the initial bundle of either page. `profile-form.ts` holds the form limits and request builder (mirrors the API's limits). Extracted text is plain text and is never rendered as HTML.
- `src/lib/schemas.ts` — Zod schemas of every response the UI reads; they mirror `../api/src/**` and are the only copy.
- `src/lib/api.ts` — `createApiClient({ baseUrl, fetch })`, `ApiError` kinds (`validation`, `not_found`, `rate_limited`, `llm_error`, `server`, `network`, `aborted`, `invalid_response`). `API_URL` comes from `process.env.NEXT_PUBLIC_API_URL` (literal access so Next.js can inline it), default `http://localhost:3001`.
- `src/lib/analysis.ts` — `analyzePosting`, `matchStoredJob`, `loadStoredAnalysis`, `AnalysisFailure` (carries the failed step and the stored job).
- `src/lib/ordering.ts`, `src/lib/validation.ts` — pure helpers.
- `src/test/fixtures.ts` — synthetic builders used by tests; `src/test/file-fixtures.ts` builds tiny synthetic PDF and DOCX files (including an encrypted PDF and a PDF without text) so tests run the real libraries.

## Tech stack

Next.js 16 (App Router, Turbopack, `cacheComponents` and `partialPrefetching` as generated by the scaffold), React 19, TypeScript strict, Tailwind CSS 4 (`@tailwindcss/turbopack`), Zod 4, `pdfjs-dist` 6 and `mammoth` 1 (CV import, lazy), Vitest 5 + React Testing Library + jsdom (config in `vitest.config.mts`, `resolve.tsconfigPaths` for the `@/*` alias). Node 26 (`.nvmrc`, `engines >=26`; Vitest 5 and jsdom 31 need Node 24.15 or later, Next.js itself needs 20.9).

## Commands

`npm ci`, `npm run dev` (port 3000), `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`. CI runs `npm ci`, lint, build and test in a `web` job that needs no database (`../.github/workflows/ci.yml`).

## Conventions

- TypeScript in strict mode.
- Tests alongside behavior; tests never touch the network (inject a fake `fetch` or client).
- Conventional Commits.
- No secrets in git: `.env*` is ignored, the `.env.example` template is committed. `NEXT_PUBLIC_*` values are exposed to the browser, so never put secrets in them.
- Evidence and rationale texts come from the API and are rendered as plain text by React; never use `dangerouslySetInnerHTML`.
- The API has no authentication until phase 2 (ADR-025): keep it on localhost.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## How it is built

The author directs AI coding agents using written specs, small tasks and review loops; generated code is reviewed and tested by the author before acceptance.

## Repository context

Plan, decisions and the repository-level agent guide: [`../docs/PLAN.md`](../docs/PLAN.md), [`../docs/DECISIONS.md`](../docs/DECISIONS.md), [`../AGENTS.md`](../AGENTS.md).
