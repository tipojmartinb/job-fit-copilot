import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EVIDENCE_IDS, makeRequirement } from '@/test/fixtures';
import { RequirementRow } from './RequirementRow';

describe('RequirementRow', () => {
  it.each([
    ['covered', 'Covered'],
    ['partial', 'Partial'],
    ['missing', 'Missing'],
  ] as const)('shows the %s verdict as text', (verdict, label) => {
    render(
      <ul>
        <RequirementRow requirement={makeRequirement({ verdict })} />
      </ul>,
    );

    expect(screen.getByTestId('verdict')).toHaveTextContent(label);
  });

  it('shows name, category, importance, years and the rationale', () => {
    render(
      <ul>
        <RequirementRow
          requirement={makeRequirement({
            name: 'PostgreSQL',
            category: 'database',
            importance: 'preferred',
            minYears: 4,
            rationale: 'Two bullets show PostgreSQL in production.',
          })}
        />
      </ul>,
    );

    expect(
      screen.getByRole('heading', { level: 4, name: 'PostgreSQL' }),
    ).toBeInTheDocument();
    expect(screen.getByText('database')).toBeInTheDocument();
    expect(screen.getByText('Preferred')).toBeInTheDocument();
    expect(screen.getByText('4+ years')).toBeInTheDocument();
    expect(
      screen.getByText('Two bullets show PostgreSQL in production.'),
    ).toBeInTheDocument();
  });

  it('labels a required requirement and omits years when none are stated', () => {
    render(
      <ul>
        <RequirementRow
          requirement={makeRequirement({ importance: 'required', minYears: null })}
        />
      </ul>,
    );

    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(screen.queryByText(/\d+\+ years/)).not.toBeInTheDocument();
  });

  it('keeps the evidence collapsed until opened, with a count in the summary', async () => {
    const user = userEvent.setup();
    render(
      <ul>
        <RequirementRow requirement={makeRequirement()} />
      </ul>,
    );

    const details = screen.getByText('Evidence (3)').closest('details')!;
    expect(details).not.toHaveAttribute('open');

    await user.click(screen.getByText('Evidence (3)'));

    expect(details).toHaveAttribute('open');
    const list = within(details).getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  });

  it('shows the cited marker on the cited evidence only', async () => {
    const user = userEvent.setup();
    render(
      <ul>
        <RequirementRow
          requirement={makeRequirement({ citedEvidenceIds: [EVIDENCE_IDS[1]] })}
        />
      </ul>,
    );
    await user.click(screen.getByText('Evidence (3)'));

    const items = screen.getAllByTestId('evidence-item');
    expect(within(items[0]!).queryByText('Cited')).not.toBeInTheDocument();
    expect(within(items[1]!).getByText('Cited')).toBeInTheDocument();
    expect(within(items[2]!).queryByText('Cited')).not.toBeInTheDocument();
  });

  it('says so when there is no evidence at all', () => {
    render(
      <ul>
        <RequirementRow
          requirement={makeRequirement({
            verdict: 'missing',
            evidence: [],
            citedEvidenceIds: [],
          })}
        />
      </ul>,
    );

    expect(screen.getByText('No evidence was retrieved.')).toBeInTheDocument();
    expect(screen.queryByText(/Evidence \(/)).not.toBeInTheDocument();
  });
});
