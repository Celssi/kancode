const RELOAD_FLAG = 'pwa-forced-reload';
const DISMISSED_KEY = 'pwa-dismissed-sw';
const PROMPTED_KEY = 'pwa-prompted-sw';
const UPDATE_CHECK_MS = 5 * 60 * 1000;

type WatcherWindow = Window & { __pwaUpdateWatcher?: boolean };

export function shouldForcePwaUpdate(): boolean {
  const ua = navigator.userAgent;
  const phone =
    /iPhone|iPod/.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua));
  const narrowTouch =
    window.matchMedia('(max-width: 767px)').matches &&
    window.matchMedia('(pointer: coarse)').matches;
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const touch =
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches;
  return phone || narrowTouch || (standalone && touch);
}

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

function readVersion(worker: ServiceWorker): Promise<string> {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(worker.scriptURL), 800);
    channel.port1.addEventListener('message', event => {
      window.clearTimeout(timer);
      const version =
        event.data && typeof event.data.version === 'string'
          ? event.data.version
          : worker.scriptURL;
      resolve(version);
    });
    channel.port1.start();
    try {
      worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(worker.scriptURL);
    }
  });
}

function alreadyHandled(version: string): boolean {
  try {
    if (localStorage.getItem(DISMISSED_KEY) === version) return true;
    if (sessionStorage.getItem(PROMPTED_KEY) === version) return true;
  } catch {
    // Ignore storage failures and continue with the prompt.
  }
  return false;
}

function markPrompted(version: string) {
  try {
    sessionStorage.setItem(PROMPTED_KEY, version);
  } catch {
    // Ignore storage failures.
  }
}

function markDismissed(version: string) {
  try {
    localStorage.setItem(DISMISSED_KEY, version);
  } catch {
    // Ignore storage failures.
  }
}

function clearDismissed() {
  try {
    localStorage.removeItem(DISMISSED_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function startPwaUpdates(
  options: {
    /**
     * Asks the user whether to update. The caller (a React component)
     * returns a promise resolving to true to update, false to dismiss.
     * Without it the prompt is not shown.
     */
    prompt?: () => Promise<boolean>;
    registerWorker?: boolean;
  } = {}
) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  const watcherWindow = window as WatcherWindow;
  if (watcherWindow.__pwaUpdateWatcher) return;
  watcherWindow.__pwaUpdateWatcher = true;

  const force = shouldForcePwaUpdate();
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;

  clearReloadFlagLater();

  if (force && hadController) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      reloadOnce();
    });
  }

  const onInstalled = (worker: ServiceWorker) => {
    if (!navigator.serviceWorker.controller) return;
    void (async () => {
      const version = await readVersion(worker);
      if (alreadyHandled(version)) return;
      if (force) {
        markPrompted(version);
        worker.postMessage({ type: 'SKIP_WAITING' });
        return;
      }
      if (!options.prompt) return;
      markPrompted(version);
      if (!(await options.prompt())) {
        markDismissed(version);
        return;
      }
      clearDismissed();
      worker.postMessage({ type: 'SKIP_WAITING' });
      reloadOnce();
    })();
  };

  const watchWorker = (worker: ServiceWorker | null) => {
    if (!worker) return;
    if (worker.state === 'installed') {
      onInstalled(worker);
      return;
    }
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') onInstalled(worker);
    });
  };

  const bind = (registration: ServiceWorkerRegistration) => {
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
  };

  if (options.registerWorker === false) {
    void navigator.serviceWorker.ready.then(bind).catch(() => undefined);
    return;
  }

  void navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then(bind)
    .catch(() => undefined);
}
