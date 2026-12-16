import { render, screen, within } from '@testing-library/react';
import { AppHeader } from './AppHeader';

describe('AppHeader', () => {
  it('renders the title as the h1 and a Main navigation that marks the current page', () => {
    render(<AppHeader current="analyze" title="Job Fit Copilot" description="Paste a posting." />);

    expect(screen.getByRole('heading', { level: 1, name: 'Job Fit Copilot' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Analyze' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Profile' })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
  });
});
