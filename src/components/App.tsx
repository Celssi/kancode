'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Center, Spinner } from '@chakra-ui/react';
import { useAuth } from '@/context/AuthContext';
import { isAllowedEmail } from '@/lib/allowlist';
import HomePage from '@/components/HomePage';
import LoginPage from '@/components/LoginPage';

/** Shows its children to the allow-listed user; anyone else gets the login. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, signOut } = useAuth();
  const [denied, setDenied] = useState(false);
  const allowed = Boolean(user && isAllowedEmail(user.email));

  // Remembered after the sign-out below clears the user, so the login page
  // can say why.
  if (user && !allowed && !denied) setDenied(true);

  useEffect(() => {
    if (user && !allowed) void signOut();
  }, [user, allowed, signOut]);

  if (loading) {
    return (
      <Center h="100dvh">
        <Spinner />
      </Center>
    );
  }
  if (!user || !allowed) return <LoginPage denied={denied} />;
  return children;
}

export default function App() {
  return (
    <AuthGate>
      <HomePage />
    </AuthGate>
  );
}
