import { auth } from '@/lib/firebase';

/** Calls one of our API routes as the signed-in user. */
export async function api<T>(
  path: string,
  body?: unknown,
  method: 'GET' | 'POST' = body === undefined ? 'GET' : 'POST'
): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Kirjaudu sisään uudelleen.');
  const response = await fetch(path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      Authorization: `Bearer ${token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(failure?.error ?? 'Yhteys palvelimeen ei onnistunut.');
  }
  return (await response.json()) as T;
}
