import { api } from '@/lib/apiClient';

export type PushState = 'unsupported' | 'denied' | 'off' | 'on';

/** Web Push needs a service worker and, on iOS, the installed app. */
export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/');
  return existing ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}

/** Whether this device gets notifications now. */
export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const subscription = await (
    await registration()
  ).pushManager
    .getSubscription()
    .catch(() => null);
  return subscription ? 'on' : 'off';
}

/** The VAPID key as the bytes `pushManager.subscribe` wants. */
function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Asks for permission and subscribes this device. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted')
    return permission === 'denied' ? 'denied' : 'off';
  const [{ publicKey }, reg] = await Promise.all([
    api<{ publicKey: string }>('/api/push'),
    registration(),
  ]);
  const subscription =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  await api('/api/push', subscription.toJSON());
  return 'on';
}

/** Unsubscribes this device. */
export async function disablePush(): Promise<PushState> {
  if (!pushSupported()) return 'unsupported';
  const subscription = await (
    await registration()
  ).pushManager.getSubscription();
  if (subscription) {
    await api('/api/push', { endpoint: subscription.endpoint }, 'DELETE');
    await subscription.unsubscribe();
  }
  return 'off';
}
