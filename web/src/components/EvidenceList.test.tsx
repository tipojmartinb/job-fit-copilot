import { render, screen, within } from '@testing-library/react';
import { EVIDENCE_IDS, makeEvidence } from '@/test/fixtures';
import { EvidenceList } from './EvidenceList';

describe('EvidenceList', () => {
  const evidence = [
    makeEvidence({ id: EVIDENCE_IDS[0], source: 'Source one', text: 'Text one', distance: 0.3371 }),
    makeEvidence({ id: EVIDENCE_IDS[1], source: 'Source two', text: 'Text two', distance: 0.4 }),
  ];

  it('lists each item in rank order with source, text and distance', () => {
    render(<EvidenceList evidence={evidence} citedIds={[]} />);

    const items = screen.getAllByTestId('evidence-item');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('#1')).toBeInTheDocument();
    expect(within(items[0]!).getByText('Source one')).toBeInTheDocument();
    expect(within(items[0]!).getByText('Text one')).toBeInTheDocument();
    expect(within(items[0]!).getByText('distance 0.337')).toBeInTheDocument();
    expect(within(items[1]!).getByText('#2')).toBeInTheDocument();
    expect(within(items[1]!).getByText('distance 0.400')).toBeInTheDocument();
  });

  it('marks cited items with the text "Cited" (not only a highlight)', () => {
    render(<EvidenceList evidence={evidence} citedIds={[EVIDENCE_IDS[0]]} />);

    const items = screen.getAllByTestId('evidence-item');
    expect(within(items[0]!).getByText('Cited')).toBeInTheDocument();
    expect(within(items[1]!).queryByText('Cited')).not.toBeInTheDocument();
  });

  it('renders text as plain text, never as markup', () => {
    render(
      <EvidenceList
        evidence={[makeEvidence({ text: '<img src=x onerror=alert(1)> <b>bold</b>' })]}
        citedIds={[]}
      />,
    );

    expect(
      screen.getByText('<img src=x onerror=alert(1)> <b>bold</b>'),
    ).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});
