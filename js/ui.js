if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.head) {
  const ensureHeadTag = (selector, tagName, attrs) => {
    if (document.head.querySelector(selector)) return;
    const el = document.createElement(tagName);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.head.appendChild(el);
  };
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

export const ui = {
  setupSync(callback, intervalMs = 5000) {
    const intervalId = setInterval(() => {
      try { callback(); } catch (e) { console.error('Sync interval error:', e); }
    }, intervalMs);
    const onStorage = (e) => {
      try { callback(); } catch (err) { console.error('Storage sync error:', err); }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(intervalId);
      window.removeEventListener('storage', onStorage);
    };
  },

  parsePhtMs(value) {
    if (value instanceof Date) return value.getTime();
    const raw = String(value ?? '').trim();
    if (!raw) return NaN;
    const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw)
      ? raw + '+08:00'
      : raw;
    return Date.parse(normalized);
  },

  localDateStr(value = new Date()) {
    // Naive "YYYY-MM-DDTHH:mm" strings parse as device-local time, which
    // silently shifts the day for times near midnight on non-PHT devices.
    // Departure times in this app are PHT wall-clock, so pin the offset.
    const ms = ui.parsePhtMs(value);
    if (!Number.isFinite(ms)) return '';
    // Convert to PHT (UTC+8) for consistency with admin/common.js, so UTC
    // departure times near midnight are bucketed to the correct local day.
    const phtOffset = 8 * 60 * 60 * 1000;
    const phtDate = new Date(ms + phtOffset);
    return `${phtDate.getUTCFullYear()}-${String(phtDate.getUTCMonth() + 1).padStart(2, '0')}-${String(phtDate.getUTCDate()).padStart(2, '0')}`;
  },

  // Crew SOS gate, shared by the dashboard card and the SOS page so the two can
  // never disagree: SOS is available only while the vessel has a trip that
  // departed today (PHT). A Departed trip whose day has passed does not count.
  todaysDepartedTrip(trips, boatId) {
    if (!boatId) return null;
    const today = ui.localDateStr();
    return (trips || [])
      .filter(t => t.boat_id === boatId
        && t.trip_status === 'Departed'
        && t.departure_time
        && ui.localDateStr(t.departure_time) === today)
      .sort((a, b) => (ui.parsePhtMs(b.departure_time) || 0) - (ui.parsePhtMs(a.departure_time) || 0))[0] || null;
  },

  // Escape untrusted values before inserting them into innerHTML.
  escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  },

  // Contact numbers are free text by default, which lets a typo or a pasted
  // paragraph into the manifest and the crew directory. Empty stays valid
  // because contact is optional for both owners and crew.
  isValidContact(value) {
    const v = String(value ?? '').trim();
    if (v === '') return true;
    if (!/^[+()\d\s\-]+$/.test(v)) return false;
    const digits = v.replace(/\D/g, '');
    return digits.length >= 7 && digits.length <= 20;
  },

  // Display dates formatted in Philippine Time (PHT, UTC+8)
  formatDisplayDate(value, options = {}) {
    if (!value) return '';
    const ms = ui.parsePhtMs(value);
    if (!Number.isFinite(ms)) return '';
    return new Date(ms).toLocaleDateString(undefined, { timeZone: 'Asia/Manila', ...options });
  },

  // Display date & time formatted in Philippine Time (PHT, UTC+8)
  formatDisplayDateTime(value, options = {}) {
    if (value === null || value === undefined || value === '') return '-';
    const ms = ui.parsePhtMs(value);
    if (!Number.isFinite(ms)) return '-';
    return new Date(ms).toLocaleString(undefined, { timeZone: 'Asia/Manila', ...options });
  },

  // Display time-of-day formatted in Philippine Time (PHT, UTC+8)
  formatDisplayTime(value, options = { hour: '2-digit', minute: '2-digit' }) {
    if (value === null || value === undefined || value === '') return '-';
    const ms = ui.parsePhtMs(value);
    if (!Number.isFinite(ms)) return '-';
    return new Date(ms).toLocaleTimeString(undefined, { timeZone: 'Asia/Manila', ...options });
  },

  // Convert any PHT-naive or ISO timestamp into PHT "YYYY-MM-DDTHH:mm" for datetime-local inputs
  toPhtInputDateTime(value) {
    if (value === null || value === undefined || value === '') return '';
    const ms = ui.parsePhtMs(value);
    if (!Number.isFinite(ms)) return '';
    const pht = new Date(ms + 8 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pht.getUTCFullYear()}-${pad(pht.getUTCMonth() + 1)}-${pad(pht.getUTCDate())}T${pad(pht.getUTCHours())}:${pad(pht.getUTCMinutes())}`;
  },

  setupPasswordToggle(passwordInput, toggleBtn) {
    if (!passwordInput || !toggleBtn) return { reset() {}, sync() {} };
    const initialLabel = (toggleBtn.getAttribute('aria-label') || '').trim();
    const showLabel = initialLabel
      ? (/^hide\b/i.test(initialLabel) ? initialLabel.replace(/^hide\b/i, 'Show') : initialLabel)
      : 'Show password';
    const hideLabel = initialLabel
      ? (/^show\b/i.test(initialLabel) ? initialLabel.replace(/^show\b/i, 'Hide') : (/^hide\b/i.test(initialLabel) ? initialLabel : `Hide ${initialLabel}`))
      : 'Hide password';

    const sync = () => {
      const isHidden = passwordInput.type === 'password';
      toggleBtn.innerHTML = `<svg aria-hidden="true"><use href="/assets/icons.svg#i-${isHidden ? 'eye' : 'eye-off'}"></use></svg>`;
      toggleBtn.setAttribute('aria-label', isHidden ? showLabel : hideLabel);
      toggleBtn.setAttribute('aria-pressed', isHidden ? 'false' : 'true');
    };
    sync();

    toggleBtn.onclick = () => {
      passwordInput.type = passwordInput.type === 'password' ? 'text' : 'password';
      sync();
    };
    return {
      reset() {
        passwordInput.type = 'password';
        sync();
      },
      sync,
    };
  },

  showToast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
      if (container.children.length === 0) container.remove();
    }, 3500);
  },

  // Escape/backdrop close, focus trap and focus restore for a .modal-backdrop.
  // Call open() instead of setting display directly so keyboard handling is wired up.
  modal(backdrop, { onClose } = {}) {
    const modalEl = backdrop.querySelector('.modal');
    const focusables = () => Array.from(backdrop.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ));
    let lastFocused = null;

    const close = () => {
      if (backdrop.style.display === 'none') return;
      backdrop.style.display = 'none';
      document.removeEventListener('keydown', onKey);
      if (lastFocused) lastFocused.focus();
      if (onClose) onClose();
    };

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab' || !modalEl) return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    backdrop.addEventListener('mousedown', (e) => {
      if (e.target === backdrop) close();
    });

    return {
      open() {
        lastFocused = document.activeElement;
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        const heading = modalEl?.querySelector('h1, h2, h3, h4');
        if (heading) {
          if (!heading.id) heading.id = 'modal_title_' + Math.random().toString(36).substring(2, 8);
          backdrop.setAttribute('aria-labelledby', heading.id);
        }
        backdrop.style.display = 'flex';
        document.addEventListener('keydown', onKey);
        requestAnimationFrame(() => (focusables()[0] || modalEl)?.focus());
      },
      close
    };
  },

  confirm(message, onConfirm) {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal">
        <div class="modal-header">
          <h3>Confirm Action</h3>
        </div>
        <div class="modal-body">
          <p></p>
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" id="cancelModal">Cancel</button>
          <button class="btn btn-danger" id="confirmModal">Confirm</button>
        </div>
      </div>
    `;
    backdrop.querySelector('.modal-body p').textContent = message;
    document.body.appendChild(backdrop);

    return new Promise((resolve) => {
      let settled = false;
      let inFlight = false;
      const settle = (val) => { if (!settled) { settled = true; resolve(val); } };
      const dialog = ui.modal(backdrop, { onClose: () => { backdrop.remove(); settle(false); } });
      const cancelBtn = backdrop.querySelector('#cancelModal');
      const confirmBtn = backdrop.querySelector('#confirmModal');
      cancelBtn.onclick = () => {
        if (inFlight) return;
        dialog.close();
        settle(false);
      };
      confirmBtn.onclick = async () => {
        if (inFlight || settled) return;
        inFlight = true;
        confirmBtn.disabled = true;
        cancelBtn.disabled = true;
        if (confirmBtn.classList) confirmBtn.classList.add('is-loading');
        try {
          if (onConfirm) await onConfirm();
        } catch (err) {
          ui.showToast(err.message || 'Action failed.', 'error');
          dialog.close();
          settle(false);
          return;
        }
        // Resolve before close(): close() fires onClose, which settles false.
        settle(true);
        dialog.close();
      };
      dialog.open();
    });
  },

  async prepareUploadDocument(file, { maxWidth = 1280, quality = 0.72, maxBytes = 400 * 1024 } = {}) {
    if (!file) throw new Error('No file selected.');
    const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
    const mime = String(file.type || '').toLowerCase();
    if (!allowedMimes.has(mime)) {
      throw new Error(`Unsupported file type for "${file.name}". Only JPG, PNG, WebP, or PDF files are allowed.`);
    }

    const readAsDataUrl = (blob) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
      reader.readAsDataURL(blob);
    });

    if (mime === 'application/pdf') {
      if (file.size > maxBytes) {
        throw new Error(`"${file.name}" is too large (${Math.ceil(file.size / 1024)} KB). Maximum PDF size is ${Math.floor(maxBytes / 1024)} KB.`);
      }
      return readAsDataUrl(file);
    }

    const rawUrl = await readAsDataUrl(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode image "${file.name}".`));
      el.src = rawUrl;
    });

    const scale = Math.min(1, maxWidth / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 1) * scale));
    const height = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    let out = canvas.toDataURL('image/jpeg', quality);
    if (out.length * 0.75 > maxBytes) {
      out = canvas.toDataURL('image/jpeg', 0.52);
    }
    if (out.length * 0.75 > maxBytes) {
      throw new Error(`"${file.name}" is still too large after compression. Please use a smaller image (under ${Math.floor(maxBytes / 1024)} KB).`);
    }
    return out;
  }

  };
