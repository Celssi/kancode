import { auth } from '@/lib/firebase';

/** Calls one of our API routes as the signed-in user. */
export async function api<T>(
  path: string,
  body?: unknown,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' = body === undefined
    ? 'GET'
    : 'POST'
): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Kirjaudu sisään uudelleen.');
  const init: RequestInit = {
    method,
    headers: { Authorization: `Bearer ${token}` },
  };
  if (body !== undefined) {
    init.headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(failure?.error ?? 'Yhteys palvelimeen ei onnistunut.');
  }
  return (await response.json()) as T;
}
