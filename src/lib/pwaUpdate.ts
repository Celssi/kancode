const RELOAD_FLAG = 'pwa-forced-reload';
const UPDATE_CHECK_MS = 60 * 1000;

type WatcherWindow = Window & { __pwaUpdateWatcher?: boolean };

function reloadOnce() {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG) === '1') return;
    sessionStorage.setItem(RELOAD_FLAG, '1');
  } catch {
    // Private mode can block sessionStorage. The caller still reloads once.
  }
  window.location.reload();
}

function clearReloadFlagLater() {
  window.setTimeout(() => {
    try {
      sessionStorage.removeItem(RELOAD_FLAG);
    } catch {
      // Ignore storage failures.
    }
  }, 15000);
}

function watchWorker(worker: ServiceWorker | null) {
  if (!worker) return;
  const notify = () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller) {
      worker.postMessage({ type: 'SKIP_WAITING' });
    }
  };
  if (worker.state === 'installed') notify();
  else worker.addEventListener('statechange', notify);
}

function bind(registration: ServiceWorkerRegistration) {
  watchWorker(registration.installing);
  watchWorker(registration.waiting);
  registration.addEventListener('updatefound', () => {
    watchWorker(registration.installing);
  });

  const check = () => {
    if (document.visibilityState === 'hidden') return;
    void registration.update().catch(() => undefined);
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.setInterval(check, UPDATE_CHECK_MS);
  check();
}

function unregisterWorkers() {
  void navigator.serviceWorker
    .getRegistrations()
    .then((list) => Promise.all(list.map((item) => item.unregister())))
    .catch(() => undefined);
}

/**
 * Follows deploys. Each Cloud Run revision serves a different /sw.js, and
 * this applies the waiting worker and reloads the open page.
 */
export function startPwaUpdates(options: { registerWorker?: boolean } = {}) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  // A dev worker would keep serving the last production bundle.
  if (process.env.NODE_ENV !== 'production') {
    unregisterWorkers();
    return;
  }

  const watcherWindow = window as WatcherWindow;
  if (watcherWindow.__pwaUpdateWatcher) return;
  watcherWindow.__pwaUpdateWatcher = true;

  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  clearReloadFlagLater();

  const reload = () => {
    if (reloading) return;
    reloading = true;
    reloadOnce();
  };

  if (hadController) {
    navigator.serviceWorker.addEventListener('controllerchange', reload);
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'RELOAD') reload();
    });
  }

  if (options.registerWorker === false) {
    void navigator.serviceWorker.ready.then(bind).catch(() => undefined);
    return;
  }

  void navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then(bind)
    .catch(() => undefined);
}
