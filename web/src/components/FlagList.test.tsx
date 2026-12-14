import { render, screen, within } from '@testing-library/react';
import { makeFlag } from '@/test/fixtures';
import { FlagList } from './FlagList';

describe('FlagList', () => {
  it('says so when no flag was raised', () => {
    render(<FlagList flags={[]} />);

    expect(screen.getByText('No flags raised.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it.each([
    ['blocker', 'Blocker'],
    ['warning', 'Warning'],
    ['info', 'Info'],
  ] as const)('labels a %s flag with text, its message and its quoted source', (severity, label) => {
    render(
      <FlagList
        flags={[
          makeFlag({
            severity,
            message: 'A message about the posting.',
            source: 'quoted text from the job',
          }),
        ]}
      />,
    );

    const item = screen.getByRole('listitem');
    expect(within(item).getByText(label)).toBeInTheDocument();
    expect(within(item).getByText('A message about the posting.')).toBeInTheDocument();
    expect(within(item).getByText(/quoted text from the job/)).toBeInTheDocument();
    expect(within(item).getByText(/Source/)).toBeInTheDocument();
  });

  it('renders flags ordered blocker, warning, info', () => {
    render(
      <FlagList
        flags={[
          makeFlag({ severity: 'info', message: 'third' }),
          makeFlag({ severity: 'blocker', message: 'first' }),
          makeFlag({ severity: 'warning', message: 'second' }),
        ]}
      />,
    );

    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('first'),
      expect.stringContaining('second'),
      expect.stringContaining('third'),
    ]);
  });

  it('shows nothing about the source when it is empty', () => {
    render(<FlagList flags={[makeFlag({ source: '' })]} />);

    expect(screen.queryByText(/Source/)).not.toBeInTheDocument();
  });
});
