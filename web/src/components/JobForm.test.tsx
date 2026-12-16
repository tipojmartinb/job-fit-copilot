import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { CANDIDATE_ID, makeCandidate } from '@/test/fixtures';
import { JobForm } from './JobForm';

type Props = Partial<Parameters<typeof JobForm>[0]>;

function Harness({ initialText = '', ...overrides }: Props & { initialText?: string }) {
  const [text, setText] = useState(initialText);
  const [candidateId, setCandidateId] = useState(
    overrides.candidateId ?? CANDIDATE_ID,
  );
  return (
    <JobForm
      candidates={[makeCandidate()]}
      candidatesStatus="ready"
      candidatesError={null}
      onReloadCandidates={() => {}}
      candidateId={candidateId}
      onCandidateChange={setCandidateId}
      text={text}
      onTextChange={setText}
      onSubmit={() => {}}
      onCancel={() => {}}
      running={false}
      progress={null}
      {...overrides}
    />
  );
}

const valid = 'a'.repeat(200);

describe('JobForm', () => {
  it('labels the candidate select and the posting textarea', () => {
    render(<Harness />);

    expect(screen.getByLabelText('Candidate')).toBeInstanceOf(HTMLSelectElement);
    expect(screen.getByLabelText('Job posting')).toBeInstanceOf(HTMLTextAreaElement);
  });

  it('shows each candidate with its label and evidence count', () => {
    render(
      <Harness
        candidates={[
          makeCandidate({ label: 'synthetic-alex', evidenceCount: 20 }),
          makeCandidate({ id: 'b'.repeat(8) + '-bbbb-4bbb-8bbb-bbbbbbbbbbbb', label: 'second', evidenceCount: 1 }),
        ]}
      />,
    );

    expect(
      screen.getByRole('option', { name: 'synthetic-alex (20 evidence items)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'second (1 evidence item)' }),
    ).toBeInTheDocument();
  });

  it('explains how to load a CV when there are no candidates', () => {
    render(<Harness candidates={[]} candidateId="" />);

    expect(screen.getByText(/No CV has been loaded yet/)).toBeInTheDocument();
    expect(screen.getByText(/npm run ingest:cv/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Candidate')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeDisabled();
  });

  it('shows the candidates error with a reload button', async () => {
    const user = userEvent.setup();
    const onReload = vi.fn();
    render(
      <Harness
        candidates={[]}
        candidateId=""
        candidatesStatus="error"
        candidatesError="API not reachable at http://localhost:3001."
        onReloadCandidates={onReload}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('API not reachable at http://localhost:3001.');
    await user.click(screen.getByRole('button', { name: 'Reload candidates' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('shows a live counter with the limits and disables Analyze when empty', () => {
    render(<Harness />);

    expect(screen.getByText('0 / 20000 characters (minimum 200)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeDisabled();
  });

  it('updates the counter as the user types and shows why it is too short', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    await user.type(screen.getByLabelText('Job posting'), 'hello');

    expect(screen.getByText('5 / 20000 characters (minimum 200)')).toBeInTheDocument();
    expect(screen.getByText('Too short: add 195 more characters (minimum 200).')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeDisabled();
  });

  it('enables Analyze at exactly 200 characters and calls onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<Harness initialText={valid} onSubmit={onSubmit} />);

    const button = screen.getByRole('button', { name: 'Analyze' });
    expect(button).toBeEnabled();
    await user.click(button);

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disables Analyze above 20000 characters and says by how many', () => {
    render(<Harness initialText={'a'.repeat(20002)} />);

    expect(screen.getByText('Too long: remove 2 characters (maximum 20000).')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeDisabled();
  });

  it('marks the textarea invalid and links it to its hint', () => {
    render(<Harness initialText="short text" />);

    const textarea = screen.getByLabelText('Job posting');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    const describedBy = textarea.getAttribute('aria-describedby')!;
    for (const id of describedBy.split(' ')) {
      expect(document.getElementById(id)).not.toBeNull();
    }
  });

  it('while running: disables the form, announces the step and offers Cancel', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <Harness
        initialText={valid}
        running
        progress="Extracting requirements…"
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole('button', { name: 'Analyzing…' })).toBeDisabled();
    expect(screen.getByLabelText('Job posting')).toBeDisabled();
    expect(screen.getByLabelText('Candidate')).toBeDisabled();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Extracting requirements…');
    expect(status).toHaveAttribute('aria-live', 'polite');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('does not show Cancel when idle', () => {
    render(<Harness initialText={valid} />);

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
  });

  it('has no Clear button while the posting is empty', () => {
    render(<Harness />);

    expect(screen.queryByRole('button', { name: 'Clear job posting' })).not.toBeInTheDocument();
  });

  it('empties the posting with Clear and keeps the candidate', async () => {
    const user = userEvent.setup();
    render(<Harness initialText={valid} />);

    await user.click(screen.getByRole('button', { name: 'Clear job posting' }));

    expect(screen.getByLabelText('Job posting')).toHaveValue('');
    expect(screen.getByLabelText('Candidate')).toHaveValue(CANDIDATE_ID);
    expect(screen.queryByRole('button', { name: 'Clear job posting' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Analyze' })).toBeDisabled();
  });

  it('disables Clear while an analysis is running', () => {
    render(<Harness initialText={valid} running progress="Extracting" />);

    expect(screen.getByRole('button', { name: 'Clear job posting' })).toBeDisabled();
  });
});
