import { adminAuth } from '@/lib/server/admin';
import { isAllowedEmail } from '@/lib/allowlist';

/** The signed-in, allow-listed user behind the request, or null. */
export async function allowedUser(
  request: Request
): Promise<{ email: string } | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  try {
    const decoded = await adminAuth().verifyIdToken(token);
    const email = decoded.email?.toLowerCase() ?? '';
    if (!decoded.email_verified || !isAllowedEmail(email)) return null;
    return { email };
  } catch (error) {
    // Expired tokens are routine (the client refreshes); log the rest.
    const code = (error as { code?: string } | null)?.code;
    if (code !== 'auth/id-token-expired') {
      console.warn('ID token verification failed', code ?? error);
    }
    return null;
  }
}
