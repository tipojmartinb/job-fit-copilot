import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { CvInput } from './CvInput';

function Harness({ initialText = '' }: { initialText?: string }) {
  const [text, setText] = useState(initialText);
  return (
    <CvInput
      text={text}
      onTextChange={setText}
      onFile={() => {}}
      importState={{ kind: 'idle' }}
    />
  );
}

describe('CvInput', () => {
  it('has no Clear button while the CV text is empty', () => {
    render(<Harness />);

    expect(screen.queryByRole('button', { name: 'Clear CV text' })).not.toBeInTheDocument();
  });

  it('empties the CV text with Clear', async () => {
    const user = userEvent.setup();
    render(<Harness initialText={'Senior engineer. '.repeat(20)} />);

    await user.click(screen.getByRole('button', { name: 'Clear CV text' }));

    expect(screen.getByLabelText('CV text')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear CV text' })).not.toBeInTheDocument();
  });
});
