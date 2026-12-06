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

  localDateStr(value = new Date()) {
    // Naive "YYYY-MM-DDTHH:mm" strings parse as device-local time, which
    // silently shifts the day for times near midnight on non-PHT devices.
    // Departure times in this app are PHT wall-clock, so pin the offset.
    const raw = value instanceof Date ? value : String(value ?? '');
    const d = value instanceof Date
      ? value
      : new Date(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(raw) ? raw + '+08:00' : raw);
    // Convert to PHT (UTC+8) for consistency with admin/common.js, so UTC
    // departure times near midnight are bucketed to the correct local day.
    const phtOffset = 8 * 60 * 60 * 1000;
    const phtDate = new Date(d.getTime() + phtOffset);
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
      .sort((a, b) => new Date(b.departure_time) - new Date(a.departure_time))[0] || null;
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
    return v === '' || /^[+()\d][\d\s()\-]{6,19}$/.test(v);
  },

  // Display dates formatted in Philippine Time (PHT, UTC+8)
  formatDisplayDate(value, options = {}) {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { timeZone: 'Asia/Manila', ...options });
  },

  setupPasswordToggle(passwordInput, toggleBtn) {
    if (!passwordInput || !toggleBtn) return;
    const isHidden = passwordInput.type === 'password';
    toggleBtn.innerHTML = `<svg aria-hidden="true"><use href="/assets/icons.svg#i-${isHidden ? 'eye' : 'eye-off'}"></use></svg>`;
    toggleBtn.setAttribute('aria-label', isHidden ? 'Show password' : 'Hide password');
    toggleBtn.setAttribute('aria-pressed', isHidden ? 'false' : 'true');

    toggleBtn.onclick = () => {
      const show = passwordInput.type === 'password';
      passwordInput.type = show ? 'text' : 'password';
      toggleBtn.innerHTML = `<svg aria-hidden="true"><use href="/assets/icons.svg#i-${show ? 'eye-off' : 'eye'}"></use></svg>`;
      toggleBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      toggleBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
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
      const settle = (val) => { if (!settled) { settled = true; resolve(val); } };
      const dialog = ui.modal(backdrop, { onClose: () => { backdrop.remove(); settle(false); } });
      backdrop.querySelector('#cancelModal').onclick = () => { dialog.close(); settle(false); };
      backdrop.querySelector('#confirmModal').onclick = async () => {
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

  };
