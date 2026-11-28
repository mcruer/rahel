// Registers the service worker (which makes the app work offline) and
// reloads the page when a new version has been installed.

let pendingReload = false;

export function registerSW({ reloadImmediately = false } = {}) {
  if (!('serviceWorker' in navigator)) return;
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (location.protocol !== 'https:' && !local) return;
  const url = new URL('../sw.js', import.meta.url);
  const scope = new URL('../', import.meta.url);
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker
    .register(url.href, { scope: scope.pathname })
    .then((reg) => {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) reg.update().catch(() => {});
      });
    })
    .catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || pendingReload) return;
    pendingReload = true;
    if (reloadImmediately || document.hidden) location.reload();
  });
  // Mid-game, wait until the app is in the background before reloading.
  document.addEventListener('visibilitychange', () => {
    if (pendingReload && document.hidden) location.reload();
  });
}

// Called at natural break points (such as between levels). Returns true if
// the page is reloading to pick up a new version.
export function reloadIfUpdatePending() {
  if (!pendingReload) return false;
  location.reload();
  return true;
}
