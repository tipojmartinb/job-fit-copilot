import { render, screen, within } from '@testing-library/react';
import { makeMatch } from '@/test/fixtures';
import { SummaryCard } from './SummaryCard';

describe('SummaryCard', () => {
  it.each([
    ['apply', 'Apply'],
    ['apply_with_caveats', 'Apply with caveats'],
    ['skip', 'Skip'],
  ] as const)('shows the %s recommendation as text', (recommendation, label) => {
    const { summary, meta } = makeMatch();
    render(
      <SummaryCard summary={{ ...summary, recommendation }} meta={meta} />,
    );

    expect(screen.getByText('Recommendation')).toBeInTheDocument();
    expect(screen.getByTestId('recommendation')).toHaveTextContent(label);
  });

  it('shows the score, the three counts, the model and the elapsed time', () => {
    render(
      <SummaryCard
        summary={{
          covered: 6,
          partial: 1,
          missing: 2,
          scorePct: 78.6,
          recommendation: 'apply',
        }}
        meta={{ model: 'gemini-test', elapsedMs: 12345, downgradedUngrounded: 0 }}
      />,
    );

    expect(screen.getByText('78.6%')).toBeInTheDocument();
    expect(screen.getByText('Score')).toBeInTheDocument();
    const counts = screen.getByRole('list', { name: 'Requirement counts' });
    expect(within(counts).getByText('Covered')).toBeInTheDocument();
    expect(within(counts).getByText('Partial')).toBeInTheDocument();
    expect(within(counts).getByText('Missing')).toBeInTheDocument();
    expect(counts).toHaveTextContent('6');
    expect(counts).toHaveTextContent('1');
    expect(counts).toHaveTextContent('2');
    expect(screen.getByText(/gemini-test/)).toBeInTheDocument();
    expect(screen.getByText(/12\.3 s/)).toBeInTheDocument();
  });

  it('shows "n/a" when there is no score (a job without requirements)', () => {
    render(
      <SummaryCard
        summary={{
          covered: 0,
          partial: 0,
          missing: 0,
          scorePct: null,
          recommendation: 'skip',
        }}
        meta={{ model: 'm', elapsedMs: 900, downgradedUngrounded: 0 }}
      />,
    );

    expect(screen.getByText('n/a')).toBeInTheDocument();
    expect(screen.getByText(/900 ms/)).toBeInTheDocument();
  });

  it('explains downgraded verdicts only when there are some', () => {
    const { summary, meta } = makeMatch();
    const { rerender } = render(<SummaryCard summary={summary} meta={meta} />);
    expect(screen.queryByText(/downgraded/i)).not.toBeInTheDocument();

    rerender(
      <SummaryCard
        summary={summary}
        meta={{ ...meta, downgradedUngrounded: 2 }}
      />,
    );

    expect(
      screen.getByText(/2 verdict\(s\) were downgraded to missing/i),
    ).toBeInTheDocument();
  });
});
