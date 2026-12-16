import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { JOB_ID, makeJobSummary } from '@/test/fixtures';
import { RecentJobs } from './RecentJobs';

const base = {
  status: 'ready' as const,
  error: null,
  selectedJobId: null,
  onSelect: () => {},
  onRefresh: () => {},
  disabled: false,
};

describe('RecentJobs', () => {
  it('lists the jobs as buttons with title and company', () => {
    render(
      <RecentJobs
        {...base}
        jobs={[
          makeJobSummary({ title: 'Senior Backend Engineer', company: 'Company A' }),
          makeJobSummary({ id: 'b'.repeat(8) + '-bbbb-4bbb-8bbb-bbbbbbbbbbbb', title: 'Platform Engineer', company: null }),
        ]}
      />,
    );

    expect(
      screen.getByRole('button', { name: /Senior Backend Engineer.*Company A/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Platform Engineer.*Company not stated/ }),
    ).toBeInTheDocument();
  });

  it('calls onSelect with the job id when a job is clicked', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<RecentJobs {...base} jobs={[makeJobSummary()]} onSelect={onSelect} />);

    await user.click(screen.getByRole('button', { name: /Senior Backend Engineer/ }));

    expect(onSelect).toHaveBeenCalledWith(JOB_ID);
  });

  it('shows the recommendation and the score of the chosen candidate on each job', () => {
    render(
      <RecentJobs
        {...base}
        jobs={[makeJobSummary({ match: { recommendation: 'apply', score: 72.5 } })]}
      />,
    );

    const item = screen.getByRole('button', { name: /Senior Backend Engineer/ });
    expect(within(item).getByTestId('job-recommendation')).toHaveTextContent('Apply');
    expect(within(item).getByText('72.5%')).toBeInTheDocument();
  });

  it('shows only the recommendation when the stored score is null', () => {
    render(
      <RecentJobs
        {...base}
        jobs={[makeJobSummary({ match: { recommendation: 'skip', score: null } })]}
      />,
    );

    const item = screen.getByRole('button', { name: /Senior Backend Engineer/ });
    expect(within(item).getByTestId('job-recommendation')).toHaveTextContent('Skip');
    expect(within(item).queryByText(/%/)).not.toBeInTheDocument();
  });

  it('says "Not analyzed yet" for a job the chosen candidate has no match for', () => {
    render(<RecentJobs {...base} jobs={[makeJobSummary({ match: null })]} />);

    const item = screen.getByRole('button', { name: /Senior Backend Engineer/ });
    expect(within(item).getByText('Not analyzed yet')).toBeInTheDocument();
    expect(within(item).queryByTestId('job-recommendation')).not.toBeInTheDocument();
  });

  it('shows no result information when the list came without a candidate', () => {
    render(<RecentJobs {...base} jobs={[makeJobSummary()]} />);

    expect(screen.queryByText('Not analyzed yet')).not.toBeInTheDocument();
    expect(screen.queryByTestId('job-recommendation')).not.toBeInTheDocument();
  });

  it('marks the selected job with aria-current', () => {
    render(<RecentJobs {...base} jobs={[makeJobSummary()]} selectedJobId={JOB_ID} />);

    expect(
      screen.getByRole('button', { name: /Senior Backend Engineer/ }),
    ).toHaveAttribute('aria-current', 'true');
  });

  it('disables the buttons while another operation runs', () => {
    render(<RecentJobs {...base} jobs={[makeJobSummary()]} disabled />);

    expect(screen.getByRole('button', { name: /Senior Backend Engineer/ })).toBeDisabled();
  });

  it('shows an empty state, a loading state and an error with refresh', async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    const { rerender } = render(<RecentJobs {...base} jobs={[]} />);
    expect(screen.getByText('No analyses yet. Paste a posting above to start.')).toBeInTheDocument();

    rerender(<RecentJobs {...base} jobs={[]} status="loading" />);
    expect(screen.getByText('Loading recent analyses…')).toBeInTheDocument();

    rerender(
      <RecentJobs {...base} jobs={[]} status="error" error="API not reachable at http://localhost:3001." onRefresh={onRefresh} />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('API not reachable at http://localhost:3001.');
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
