// PassengerSidebar component - shared sidebar for all Passenger portal pages.
// Standardizes navigation, icons, accessible drawer (id="sidebar", Escape close), and guarded logout.
import { api } from '/js/api.js';
import { ui } from '/js/ui.js';

const icon = (name, cls = '') =>
  `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="/assets/icons.svg#i-${name}"></use></svg>`;

const SIDEBAR_HTML = `
<aside id="sidebar" class="admin-sidebar">
  <div class="sidebar-header">
    <span class="sidebar-brand">
      ${icon('boat', 'sidebar-logo')}
      <span class="sidebar-brand-text">Passenger</span>
    </span>
  </div>
  <nav class="sidebar-menu" aria-label="Passenger">
    <a href="/passenger/dashboard.html" data-page="dashboard">${icon('dashboard')} Dashboard</a>
    <a href="/passenger/schedules.html" data-page="schedules">${icon('routes')} Schedules</a>
    <a href="/passenger/my-bookings.html" data-page="my-bookings">${icon('bookings')} My Bookings</a>
    <a href="/passenger/my-trips.html" data-page="my-trips">${icon('manifests')} My Trips</a>
    <a href="/passenger/notifications.html" data-page="notifications">${icon('bell')} Notifications</a>
    <a href="/passenger/my-qr.html" data-page="my-qr">${icon('qr')} My QR</a>
    <a href="/passenger/sos.html" data-page="sos">${icon('sos')} SOS Emergency</a>
    <a href="/passenger/profile.html" data-page="profile">${icon('user')} Profile</a>
    <button type="button" class="sidebar-logout" id="logoutBtn">${icon('logout')} Logout</button>
  </nav>
</aside>`;

export const PassengerSidebar = {
  async mount({ activePage } = {}) {
    const container = document.getElementById('sidebarContainer');
    if (!container) return;
    if (!container.querySelector('.admin-sidebar')) {
      container.innerHTML = SIDEBAR_HTML;
    }
    await this.init({ activePage });
  },

  async init({ activePage }) {
    const activeLink = document.querySelector(`.sidebar-menu a[data-page="${activePage}"]`);
    if (activeLink) {
      activeLink.classList.add('active');
      activeLink.setAttribute('aria-current', 'page');
    }

    this.initDrawer();

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        if (logoutBtn.disabled) return;
        logoutBtn.disabled = true;
        try {
          await api.auth.logout();
          window.location.href = '/login.html';
        } catch (err) {
          logoutBtn.disabled = false;
          ui.showToast(err?.message || 'Logout failed. Please try again.', 'error');
        }
      };
    }
  },

  initDrawer() {
    if (document.querySelector('.sidebar-toggle')) return;
    const header = document.querySelector('.admin-header');
    const sidebar = document.querySelector('.admin-sidebar');
    if (!header || !sidebar) return;

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'sidebarToggle';
    toggle.className = 'sidebar-toggle';
    toggle.setAttribute('aria-label', 'Open navigation menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'sidebar');
    toggle.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`;
    header.prepend(toggle);

    let backdrop = document.getElementById('sidebarBackdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'sidebarBackdrop';
      backdrop.className = 'sidebar-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
    }

    const setOpen = (open) => {
      sidebar.classList.toggle('open', open);
      backdrop.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
      document.body.classList.toggle('sidebar-open', open);
    };

    toggle.onclick = () => setOpen(!sidebar.classList.contains('open'));
    backdrop.onclick = () => setOpen(false);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('open')) setOpen(false);
    });
    sidebar.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => setOpen(false));
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 992 && sidebar.classList.contains('open')) setOpen(false);
    });
  },
};
