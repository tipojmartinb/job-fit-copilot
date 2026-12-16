import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError, type ApiClient } from '@/lib/api';
import {
  CANDIDATE_ID,
  JOB_ID,
  makeCandidate,
  makeFlag,
  makeJobSummary,
  makeMatch,
  makeRequirement,
  makeStoredJob,
} from '@/test/fixtures';
import { AnalyzerApp } from './AnalyzerApp';

const POSTING = 'We need a backend engineer with RabbitMQ. '.repeat(8);

function fakeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  const job = makeStoredJob();
  return {
    baseUrl: 'http://api.test',
    listCandidates: vi.fn(async () => ({ candidates: [makeCandidate()] })),
    listJobs: vi.fn(async () => ({ jobs: [makeJobSummary()] })),
    createJob: vi.fn(async () => ({
      id: JOB_ID,
      requirements: job.requirements,
      meta: { model: 'm', droppedUngrounded: 0, elapsedMs: 1 },
    })),
    getJob: vi.fn(async () => job),
    createMatch: vi.fn(async () => makeMatch()),
    getMatch: vi.fn(async () => makeMatch()),
    ...overrides,
  };
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('option', { name: /synthetic-alex/ });
  await user.click(screen.getByLabelText('Job posting'));
  await user.paste(POSTING);
  await user.click(screen.getByRole('button', { name: 'Analyze' }));
}

describe('AnalyzerApp', () => {
  it('has one h1 and loads the candidates and recent jobs on start', async () => {
    const client = fakeClient();
    render(<AnalyzerApp client={client} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Job Fit Copilot' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'synthetic-alex (20 evidence items)' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Senior Backend Engineer/ })).toBeInTheDocument();
    expect(client.listCandidates).toHaveBeenCalledTimes(1);
    expect(client.listJobs).toHaveBeenCalledTimes(1);
  });

  it('links to the Profile page from the header and from the empty candidate list', async () => {
    const client = fakeClient({ listCandidates: vi.fn(async () => ({ candidates: [] })) });
    render(<AnalyzerApp client={client} />);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Analyze' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
    expect(
      await screen.findByRole('link', { name: 'Or load your CV on the Profile page' }),
    ).toHaveAttribute('href', '/profile');
  });

  it('runs extract then match and shows the result, flags and requirements', async () => {
    const user = userEvent.setup();
    const match = makeMatch({
      flags: [
        makeFlag({ severity: 'info', message: 'info flag' }),
        makeFlag({ severity: 'blocker', message: 'blocker flag' }),
      ],
      requirements: [
        makeRequirement({ index: 0, name: 'Preferred thing', importance: 'preferred', verdict: 'missing' }),
        makeRequirement({ index: 1, name: 'Required thing', importance: 'required', verdict: 'covered' }),
      ],
      summary: { covered: 1, partial: 0, missing: 1, scorePct: 66.7, recommendation: 'skip' },
    });
    const client = fakeClient({ createMatch: vi.fn(async () => match) });
    render(<AnalyzerApp client={client} />);

    await fillAndSubmit(user);

    expect(await screen.findByRole('heading', { level: 2, name: /Senior Backend Engineer/ })).toBeInTheDocument();
    expect(client.createJob).toHaveBeenCalledWith(POSTING, expect.any(AbortSignal));
    expect(client.createMatch).toHaveBeenCalledWith(JOB_ID, CANDIDATE_ID, expect.any(AbortSignal));
    expect(screen.getByTestId('recommendation')).toHaveTextContent('Skip');
    expect(screen.getByText('66.7%')).toBeInTheDocument();
    const flags = screen.getAllByTestId('severity').map((el) => el.textContent);
    expect(flags[0]).toContain('Blocker');
    expect(flags[1]).toContain('Info');
    const names = screen
      .getAllByRole('heading', { level: 4 })
      .map((el) => el.textContent);
    expect(names).toEqual(['Required thing', 'Preferred thing']);
    // Re-enabled afterwards and the recent list was refreshed.
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeEnabled();
    await waitFor(() => expect(client.listJobs).toHaveBeenCalledTimes(2));
  });

  it('announces each step while running and disables the form', async () => {
    const user = userEvent.setup();
    let finishJob!: () => void;
    const client = fakeClient({
      createJob: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<ApiClient['createJob']>>>((resolve) => {
            finishJob = () =>
              resolve({
                id: JOB_ID,
                requirements: makeStoredJob().requirements,
                meta: { model: 'm', droppedUngrounded: 0, elapsedMs: 1 },
              });
          }),
      ),
    });
    render(<AnalyzerApp client={client} />);

    await fillAndSubmit(user);

    const status = await screen.findByText('Extracting requirements…');
    expect(status.closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Analyzing…' })).toBeDisabled();
    finishJob();
    expect(await screen.findByTestId('recommendation')).toBeInTheDocument();
  });

  it('shows the friendly rate-limit message when extraction fails and no result', async () => {
    const user = userEvent.setup();
    const client = fakeClient({
      createJob: vi.fn(async () => {
        throw new ApiError('rate_limited', 'Gemini rate limit reached. Wait a minute and retry.', { status: 429 });
      }),
    });
    render(<AnalyzerApp client={client} />);

    await fillAndSubmit(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini rate limit reached. Wait a minute and retry.');
    expect(client.createMatch).not.toHaveBeenCalled();
    expect(screen.queryByTestId('recommendation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry the match' })).not.toBeInTheDocument();
  });

  it('after a match failure offers to retry only the match', async () => {
    const user = userEvent.setup();
    const createMatch = vi
      .fn<ApiClient['createMatch']>()
      .mockRejectedValueOnce(
        new ApiError('llm_error', 'The language model could not complete the request (unavailable).', { status: 502, llmKind: 'unavailable' }),
      )
      .mockResolvedValueOnce(makeMatch());
    const client = fakeClient({ createMatch });
    render(<AnalyzerApp client={client} />);

    await fillAndSubmit(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('(unavailable)');
    await user.click(within(alert).getByRole('button', { name: 'Retry the match' }));

    expect(await screen.findByTestId('recommendation')).toBeInTheDocument();
    expect(client.createJob).toHaveBeenCalledTimes(1);
    expect(createMatch).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('cancels a running analysis with the Cancel button', async () => {
    const user = userEvent.setup();
    const client = fakeClient({
      createJob: vi.fn(
        (_text: string, signal?: AbortSignal) =>
          new Promise<Awaited<ReturnType<ApiClient['createJob']>>>((_resolve, reject) => {
            signal?.addEventListener('abort', () =>
              reject(new ApiError('aborted', 'Cancelled.')),
            );
          }),
      ),
    });
    render(<AnalyzerApp client={client} />);

    await fillAndSubmit(user);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('Analysis cancelled.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(client.createMatch).not.toHaveBeenCalled();
  });

  it('loads a recent analysis for the selected candidate', async () => {
    const user = userEvent.setup();
    const client = fakeClient();
    render(<AnalyzerApp client={client} />);

    await user.click(await screen.findByRole('button', { name: /Senior Backend Engineer/ }));

    expect(await screen.findByTestId('recommendation')).toHaveTextContent('Apply');
    expect(client.getJob).toHaveBeenCalledWith(JOB_ID, expect.any(AbortSignal));
    expect(client.getMatch).toHaveBeenCalledWith(JOB_ID, CANDIDATE_ID, expect.any(AbortSignal));
    expect(client.createMatch).not.toHaveBeenCalled();
  });

  it('hides an opened analysis with the Hide result button and keeps the recent list', async () => {
    const user = userEvent.setup();
    render(<AnalyzerApp client={fakeClient()} />);

    const recent = await screen.findByRole('button', { name: /Senior Backend Engineer/ });
    await user.click(recent);
    expect(await screen.findByTestId('recommendation')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide result' }));

    expect(screen.queryByTestId('recommendation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hide result' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Senior Backend Engineer/ })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('hides the analysis when the selected recent analysis is clicked again, without reloading', async () => {
    const user = userEvent.setup();
    const client = fakeClient();
    render(<AnalyzerApp client={client} />);

    const recent = await screen.findByRole('button', { name: /Senior Backend Engineer/ });
    await user.click(recent);
    expect(await screen.findByTestId('recommendation')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Senior Backend Engineer/ }));

    expect(screen.queryByTestId('recommendation')).not.toBeInTheDocument();
    expect(client.getJob).toHaveBeenCalledTimes(1);
    expect(client.getMatch).toHaveBeenCalledTimes(1);
  });

  it('loads the recent list for the selected candidate and again when the candidate changes', async () => {
    const user = userEvent.setup();
    const other = makeCandidate({ id: '99999999-9999-4999-8999-999999999999', label: 'other' });
    const client = fakeClient({
      listCandidates: vi.fn(async () => ({ candidates: [makeCandidate(), other] })),
    });
    render(<AnalyzerApp client={client} />);

    await waitFor(() =>
      expect(client.listJobs).toHaveBeenLastCalledWith(expect.any(AbortSignal), CANDIDATE_ID),
    );

    await user.selectOptions(screen.getByLabelText('Candidate'), other.id);

    await waitFor(() =>
      expect(client.listJobs).toHaveBeenLastCalledWith(expect.any(AbortSignal), other.id),
    );
  });

  it('shows the result of the chosen candidate on each recent job', async () => {
    const client = fakeClient({
      listJobs: vi.fn(async () => ({
        jobs: [
          makeJobSummary({ match: { recommendation: 'apply', score: 80 } }),
          makeJobSummary({ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', title: 'Platform Engineer', match: null }),
        ],
      })),
    });
    render(<AnalyzerApp client={client} />);

    expect(await screen.findByText('80%')).toBeInTheDocument();
    expect(await screen.findByText('Not analyzed yet')).toBeInTheDocument();
  });

  it('ignores a slow list response for a candidate that is no longer selected', async () => {
    const user = userEvent.setup();
    const other = makeCandidate({ id: '99999999-9999-4999-8999-999999999999', label: 'other' });
    let releaseFirst: (value: { jobs: ReturnType<typeof makeJobSummary>[] }) => void = () => {};
    const first = new Promise<{ jobs: ReturnType<typeof makeJobSummary>[] }>((resolve) => {
      releaseFirst = resolve;
    });
    const listJobs = vi
      .fn()
      .mockImplementationOnce(() => first) // slow: the first candidate
      .mockImplementation(async () => ({
        jobs: [makeJobSummary({ title: 'Fresh for other', match: null })],
      }));
    const client = fakeClient({
      listCandidates: vi.fn(async () => ({ candidates: [makeCandidate(), other] })),
      listJobs,
    });
    render(<AnalyzerApp client={client} />);
    await waitFor(() => expect(listJobs).toHaveBeenCalledTimes(1));

    await user.selectOptions(screen.getByLabelText('Candidate'), other.id);
    expect(await screen.findByText('Fresh for other')).toBeInTheDocument();

    releaseFirst({ jobs: [makeJobSummary({ title: 'Stale for the first one', match: null })] });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByText('Fresh for other')).toBeInTheDocument();
    expect(screen.queryByText('Stale for the first one')).not.toBeInTheDocument();
  });

  it('offers to run the match when none is stored (404) and shows it afterwards', async () => {
    const user = userEvent.setup();
    const client = fakeClient({
      getMatch: vi.fn(async () => {
        throw new ApiError('not_found', 'Not found.', { status: 404 });
      }),
    });
    render(<AnalyzerApp client={client} />);

    await user.click(await screen.findByRole('button', { name: /Senior Backend Engineer/ }));
    expect(await screen.findByText(/No match is stored for this job/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run match' }));

    expect(await screen.findByTestId('recommendation')).toBeInTheDocument();
    expect(client.createMatch).toHaveBeenCalledWith(JOB_ID, CANDIDATE_ID, expect.any(AbortSignal));
  });

  it('shows the CLI instructions when no CV has been loaded', async () => {
    const client = fakeClient({ listCandidates: vi.fn(async () => ({ candidates: [] })) });
    render(<AnalyzerApp client={client} />);

    expect(await screen.findByText(/No CV has been loaded yet/)).toBeInTheDocument();
    expect(screen.getByText(/npm run ingest:cv/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeDisabled();
  });

  it('shows "API not reachable" for the candidate list and the recent list', async () => {
    const down = () => {
      throw new ApiError('network', 'API not reachable at http://api.test.');
    };
    const client = fakeClient({
      listCandidates: vi.fn(async () => down()),
      listJobs: vi.fn(async () => down()),
    });
    render(<AnalyzerApp client={client} />);

    // The recent list is requested once the candidate list has answered, so
    // its alert appears a moment after the first one.
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    const alerts = screen.getAllByRole('alert');
    for (const alert of alerts) {
      expect(alert).toHaveTextContent('API not reachable at http://api.test.');
    }
  });
});
