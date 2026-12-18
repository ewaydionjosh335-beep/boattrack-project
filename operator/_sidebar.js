// OperatorSidebar component - shared sidebar for all Boat Operator pages.
// Mirrors the Owner/Manager/Receptionist sidebar: same icon sprite, drawer and logout.
import { api } from '/js/api.js';
import { ui } from '/js/ui.js';

const icon = (name, cls = '') =>
  `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="/assets/icons.svg#i-${name}"></use></svg>`;

const SIDEBAR_HTML = `
<aside class="admin-sidebar">
  <div class="sidebar-header">
    <span class="sidebar-brand">
      ${icon('boat', 'sidebar-logo')}
      <span class="sidebar-brand-text">Boat Operator</span>
    </span>
  </div>
  <nav class="sidebar-menu" aria-label="Boat Operator">
    <a href="/operator/dashboard.html" data-page="dashboard">${icon('dashboard')} Dashboard</a>
    <a href="/operator/my-boats.html" data-page="my-boats">${icon('boat')} My Boats</a>
    <a href="/operator/crew-applications.html" data-page="crew-applications">${icon('users')} Crew Applications</a>
    <a href="/operator/crew-list.html" data-page="crew-list">${icon('manifests')} Crew List</a>
    <a href="/operator/crew-attendance.html" data-page="crew-attendance">${icon('boat-check')} Attendance</a>
    <a href="/operator/trips.html" data-page="trips">${icon('routes')} Trips</a>
    <a href="/operator/notifications.html" data-page="notifications">${icon('bell')} Notifications</a>
    <a href="/operator/profile.html" data-page="profile">${icon('user')} Profile</a>
    <button type="button" class="sidebar-logout" id="logoutBtn">${icon('logout')} Logout</button>
  </nav>
</aside>`;

export const OperatorSidebar = {
  async mount({ activePage } = {}) {
    const container = document.getElementById('sidebarContainer');
    if (!container) return;
    if (!container.querySelector('.admin-sidebar')) {
      container.innerHTML = SIDEBAR_HTML;
    }
    await this.init({ activePage });
  },

  async init({ activePage }) {
    // Active page highlight
    const activeLink = document.querySelector(
      `.sidebar-menu a[data-page="${activePage}"]`
    );
    if (activeLink) {
      activeLink.classList.add('active');
      activeLink.setAttribute('aria-current', 'page');
    }

    // Drawer toggle for narrow windows (the CSS hides the sidebar below 992px).
    this.initDrawer();

    // Logout handler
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
    toggle.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`;
    header.prepend(toggle);

    const backdrop = document.createElement('div');
    backdrop.id = 'sidebarBackdrop';
    backdrop.className = 'sidebar-backdrop';
    document.body.appendChild(backdrop);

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
  },
};
