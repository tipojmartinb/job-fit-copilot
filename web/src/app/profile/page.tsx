import type { Metadata } from 'next';
import { ProfileApp } from '@/components/ProfileApp';

export const metadata: Metadata = {
  title: 'Profile · Job Fit Copilot',
  description:
    'Load your CV from a file or pasted text. It is redacted and reviewed before anything is stored.',
};

export default function ProfilePage() {
  return (
    <main>
      <ProfileApp />
    </main>
  );
}
