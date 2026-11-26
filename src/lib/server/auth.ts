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
  } catch {
    return null;
  }
}

export function unauthorized() {
  return Response.json({ error: 'Kirjaudu sisään.' }, { status: 401 });
}
