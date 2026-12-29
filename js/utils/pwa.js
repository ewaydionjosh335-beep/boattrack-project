// js/utils/pwa.js
// Ensures every BoatTrack page has the official favicon, PWA manifest, theme
// color, and lightweight service worker registration, plus optional install prompt.

let deferredInstallPrompt = null;
const installListeners = new Set();

function ensureHeadTag(selector, tagName, attrs) {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.head.querySelector(selector)) return;
  const el = document.createElement(tagName);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  document.head.appendChild(el);
}

export function initPwaMeta() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  ensureHeadTag('link[rel="icon"]', 'link', {
    rel: 'icon',
    type: 'image/png',
    sizes: '64x64',
    href: '/assets/favicon-32.png',
  });
  ensureHeadTag('link[rel="apple-touch-icon"]', 'link', {
    rel: 'apple-touch-icon',
    sizes: '180x180',
    href: '/assets/apple-touch-icon.png',
  });
  ensureHeadTag('link[rel="manifest"]', 'link', {
    rel: 'manifest',
    href: '/manifest.webmanifest',
  });
  ensureHeadTag('meta[name="theme-color"]', 'meta', {
    name: 'theme-color',
    content: '#0d1b2a',
  });
  ensureHeadTag('meta[name="apple-mobile-web-app-capable"]', 'meta', {
    name: 'apple-mobile-web-app-capable',
    content: 'yes',
  });
  ensureHeadTag('meta[name="apple-mobile-web-app-title"]', 'meta', {
    name: 'apple-mobile-web-app-title',
    content: 'BoatTrack',
  });

  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }, { once: true });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    for (const fn of installListeners) {
      try { fn(true); } catch {}
    }
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    for (const fn of installListeners) {
      try { fn(false); } catch {}
    }
  });
}

export function initInstallButton(buttonEl) {
  if (!buttonEl) return;
  const sync = (available) => {
    buttonEl.hidden = !available;
  };
  installListeners.add(sync);
  sync(Boolean(deferredInstallPrompt));

  buttonEl.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    buttonEl.disabled = true;
    try {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
    } catch {}
    deferredInstallPrompt = null;
    buttonEl.disabled = false;
    sync(false);
  });
}
