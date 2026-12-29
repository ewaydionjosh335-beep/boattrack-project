// js/utils/pwa.js
// Handles BoatTrack PWA install button visibility & native/guided install flow:
// - Visible on the regular website (any browser)
// - Automatically hidden when opened inside the installed PWA (standalone mode)

let deferredInstallPrompt = null;
const installListeners = new Set();

export function isInstalledPwa() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches ||
    window.navigator?.standalone === true ||
    (typeof document !== 'undefined' && document.referrer.startsWith('android-app://'))
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    if (isInstalledPwa()) return;
    e.preventDefault();
    deferredInstallPrompt = e;
    for (const fn of installListeners) {
      try { fn(); } catch {}
    }
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    for (const fn of installListeners) {
      try { fn(); } catch {}
    }
  });
}

function showInstallGuideModal() {
  if (typeof document === 'undefined') return;
  let backdrop = document.getElementById('pwaInstallGuideModal');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'pwaInstallGuideModal';
    backdrop.className = 'modal-backdrop';
    backdrop.style.display = 'none';
    backdrop.innerHTML = `
      <div class="modal modal-sm">
        <div class="modal-header">
          <h3 style="margin:0;">Install BoatTrack App</h3>
          <button type="button" class="modal-close" id="closePwaGuideBtn" aria-label="Close">&times;</button>
        </div>
        <div class="modal-body" id="pwaInstallGuideBody"></div>
        <div class="modal-footer">
          <button type="button" class="btn btn-primary btn-sm" id="okPwaGuideBtn">Got it</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const close = () => { backdrop.style.display = 'none'; };
    backdrop.querySelector('#closePwaGuideBtn').onclick = close;
    backdrop.querySelector('#okPwaGuideBtn').onclick = close;
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop.style.display !== 'none') close();
    });
  }

  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);

  let stepsHtml;
  if (isIos) {
    stepsHtml = `
      <ol style="margin: 0.5rem 0 0; padding-left: 1.25rem; line-height: 1.65; font-size: 0.9rem;">
        <li>Tap the <strong>Share</strong> button at the bottom of Safari.</li>
        <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
        <li>Tap <strong>Add</strong> to install BoatTrack on your home screen.</li>
      </ol>`;
  } else if (isAndroid) {
    stepsHtml = `
      <ol style="margin: 0.5rem 0 0; padding-left: 1.25rem; line-height: 1.65; font-size: 0.9rem;">
        <li>Tap the browser menu (<strong>&#8942;</strong>) at the top-right corner.</li>
        <li>Select <strong>Add to Home screen</strong> or <strong>Install app</strong>.</li>
        <li>Confirm <strong>Install</strong>, then open BoatTrack from your Home Screen.</li>
      </ol>`;
  } else {
    stepsHtml = `
      <ol style="margin: 0.5rem 0 0; padding-left: 1.25rem; line-height: 1.65; font-size: 0.9rem;">
        <li>Click the <strong>Install</strong> icon in your browser's address bar (top right).</li>
        <li>Or open browser menu &rarr; <strong>Save and share</strong> &rarr; <strong>Install BoatTrack</strong>.</li>
      </ol>`;
  }

  const body = backdrop.querySelector('#pwaInstallGuideBody');
  body.innerHTML = `
    <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.85rem;">
      <img src="/assets/icon-192.png" alt="BoatTrack" style="width:44px; height:44px; border-radius:10px; border:1px solid var(--border);">
      <div>
        <div style="font-weight:700; color:var(--primary);">BoatTrack — Binangonan Port</div>
        <div class="text-xs text-muted">Full-screen app access from your Home Screen</div>
      </div>
    </div>
    ${stepsHtml}
    <p class="text-xs text-muted" style="margin-top:0.85rem; margin-bottom:0;">
      Already installed? Open <strong>BoatTrack</strong> directly from your Home Screen for full-screen mode.
    </p>
  `;
  backdrop.style.display = 'flex';
}

export function initInstallButton(buttonEl) {
  if (!buttonEl) return;

  const sync = () => {
    const installed = isInstalledPwa();
    buttonEl.hidden = installed;
    buttonEl.style.display = installed ? 'none' : '';
  };

  installListeners.add(sync);
  sync();

  // Re-sync if the display-mode media query changes (e.g. transitions into standalone)
  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
    }
  } catch {}

  buttonEl.addEventListener('click', async () => {
    if (isInstalledPwa()) {
      sync();
      return;
    }
    if (deferredInstallPrompt) {
      buttonEl.disabled = true;
      try {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
      } catch {}
      deferredInstallPrompt = null;
      buttonEl.disabled = false;
      sync();
      return;
    }
    showInstallGuideModal();
  });
}
