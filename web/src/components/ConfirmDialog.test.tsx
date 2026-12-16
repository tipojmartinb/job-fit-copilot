import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialog } from './ConfirmDialog';

function setup(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const user = userEvent.setup();
  render(
    <>
      <button type="button">Opener</button>
      <ConfirmDialog
        title="Delete profile “x”?"
        confirmLabel="Delete profile"
        onConfirm={onConfirm}
        onCancel={onCancel}
        {...overrides}
      >
        <p>This cannot be undone.</p>
      </ConfirmDialog>
    </>,
  );
  return { user, onConfirm, onCancel };
}

describe('ConfirmDialog', () => {
  it('is a modal alertdialog named by its title and described by its content, with focus on Cancel', () => {
    setup();

    const dialog = screen.getByRole('alertdialog', { name: 'Delete profile “x”?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('keeps Tab inside the dialog', async () => {
    const { user } = setup();

    await user.tab();
    expect(screen.getByRole('button', { name: 'Delete profile' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Delete profile' })).toHaveFocus();
  });

  it('confirms, cancels with the button, Escape and the backdrop', async () => {
    const { user, onConfirm, onCancel } = setup();

    await user.click(screen.getByRole('button', { name: 'Delete profile' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.keyboard('{Escape}');
    await user.click(screen.getByTestId('dialog-backdrop'));
    expect(onCancel).toHaveBeenCalledTimes(3);
  });

  it('disables both buttons while busy and ignores Escape', async () => {
    const { user, onCancel } = setup({ busy: true });

    expect(screen.getByRole('button', { name: /Delete profile/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(onCancel).not.toHaveBeenCalled();
  });
});
