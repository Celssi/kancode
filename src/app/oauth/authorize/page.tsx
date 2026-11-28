import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AuthGate } from '@/components/App';
import { OAuthConsent } from '@/components/OAuthConsent';

export const metadata: Metadata = { title: 'Yhdistä sovellus – Kancode' };

/** The OAuth consent page: the owner signs in and approves an MCP client. */
export default function AuthorizePage() {
  return (
    <AuthGate>
      <Suspense>
        <OAuthConsent />
      </Suspense>
    </AuthGate>
  );
}
