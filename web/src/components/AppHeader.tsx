import Link from 'next/link';
import { BrandMark } from './BrandMark';
import { muted } from './ui';

export type AppPage = 'analyze' | 'profile';

const PAGES: ReadonlyArray<{ id: AppPage; label: string; href: string }> = [
  { id: 'analyze', label: 'Analyze', href: '/' },
  { id: 'profile', label: 'Profile', href: '/profile' },
];

interface AppHeaderProps {
  current: AppPage;
  /** The page's h1. */
  title: string;
  description: string;
}

/** Brand, page title and the switch between Analyze and Profile. */
export function AppHeader({ current, title, description }: AppHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-5">
      <div className="flex min-w-0 items-center gap-4">
        <BrandMark />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-4xl dark:text-white">
            {title}
          </h1>
          <p className={`mt-1 max-w-xl text-sm sm:text-base ${muted}`}>
            {description}
          </p>
        </div>
      </div>
      <nav aria-label="Main">
        <ul className="flex gap-1 rounded-full border border-violet-200 bg-white/70 p-1 dark:border-white/15 dark:bg-white/[0.06]">
          {PAGES.map((page) => {
            const active = page.id === current;
            return (
              <li key={page.id}>
                <Link
                  href={page.href}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-10 items-center rounded-full px-5 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-violet-600 text-white shadow-sm dark:bg-violet-500'
                      : 'text-violet-900 hover:bg-violet-100 dark:text-violet-100 dark:hover:bg-white/10'
                  }`}
                >
                  {page.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
