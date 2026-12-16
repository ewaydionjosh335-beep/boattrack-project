import { api } from './api.js';

/**
 * @deprecated Pass raw passwords directly to api.users.* / api.auth.*, which
 * hash with salted PBKDF2-HMAC-SHA256. Kept temporarily for legacy callers.
 */
export async function hashPassword(password) {
  return password;
}

const ROLE_HOMES = {
  administrator: '/admin/dashboard.html',
  port_manager: '/manager/dashboard.html',
  receptionist: '/receptionist/dashboard.html',
  boat_owner: '/owner/dashboard.html',
  boat_operator: '/operator/dashboard.html',
  passenger: '/passenger/dashboard.html',
  crew: '/crew/dashboard.html'
};

function roleHome(role) {
  if (ROLE_HOMES[role]) return ROLE_HOMES[role];
  return `/roles/placeholder.html?role=${role}`;
}

const ROLE_PREFIXES = {
  administrator: '/admin/',
  port_manager: '/manager/',
  receptionist: '/receptionist/',
  boat_owner: '/owner/',
  boat_operator: '/operator/',
  passenger: '/passenger/',
  crew: '/crew/'
};

function showInactiveCrewNotice() {
  document.body.innerHTML = `
    <div style="max-width: 480px; margin: 4rem auto; padding: 1.5rem; font-family: sans-serif; line-height: 1.5;">
      <h2 style="margin: 0 0 0.5rem;">Crew account inactive</h2>
      <p style="color: #475569;">Your crew account has been set to Inactive by your boat operator or owner. Ask them to reactivate it before signing in again.</p>
      <p><a href="/login.html">Back to login</a></p>
    </div>`;
}

export const auth = {
  async requireAuth(allowedRoles = []) {
    const session = await api.auth.getSession();
    if (!session) {
      window.location.href = '/login.html';
      return null;
    }

    const currentPath = window.location.pathname;

    // Step 2: forced password change (skip on the change-password page itself)
    if (currentPath !== '/account/change-password.html') {
      const users = await api.users.list();
      const user = users.find(u => u.id === session.user_id);
      if (user && user.must_change_password) {
        window.location.href = '/account/change-password.html';
        return null;
      }
    }

    // Step 3: allowed roles check
    if (allowedRoles.length > 0 && !allowedRoles.includes(session.role)) {
      window.location.href = roleHome(session.role);
      return null;
    }

    // Step 4: path-prefix enforcement
    const allowedPrefix = ROLE_PREFIXES[session.role];
    if (allowedPrefix && currentPath !== '/account/change-password.html') {
      if (!currentPath.startsWith(allowedPrefix)) {
        window.location.href = roleHome(session.role);
        return null;
      }
    }

    // Step 5: an operator/owner setting a crew member Inactive must actually revoke
    // access. Only the linked user account was checked before, so the toggle did nothing.
    if (session.role === 'crew') {
      const active = await auth.enforceActiveCrew(session);
      if (!active) return null;
    }

    return session;
  },

  // Shared by the page-load guard and the 5s watcher on every crew page.
  async enforceActiveCrew(session = null) {
    const current = session || await api.auth.getSession();
    if (!current || current.role !== 'crew') return true;
    if (auth._crewInactiveShown) return false;
    const member = await api.crewMembers.getByUser(current.user_id);
    if (member && member.status !== 'Active') {
      auth._crewInactiveShown = true;
      await api.auth.logout();
      showInactiveCrewNotice();
      return false;
    }
    return true;
  },

  // Keeps an already-open crew tab honest when the operator/owner (or an admin
  // suspension) changes the account after the page loaded.
  watchCrewStatus(intervalMs = 5000) {
    if (auth._crewStatusTimer) return;
    const stop = () => {
      if (auth._crewStatusTimer) {
        clearInterval(auth._crewStatusTimer);
        auth._crewStatusTimer = null;
      }
      if (auth._crewStatusHandler) {
        window.removeEventListener('storage', auth._crewStatusHandler);
        auth._crewStatusHandler = null;
      }
    };
    const check = () => {
      api.auth.getSession()
        .then(session => {
          if (!session || session.role !== 'crew') {
            stop();
            return false;
          }
          return auth.enforceActiveCrew(session);
        })
        .then(active => {
          if (!active) stop();
        })
        .catch(() => {});
    };
    auth._crewStatusHandler = check;
    auth._crewStatusTimer = setInterval(check, intervalMs);
    window.addEventListener('storage', check);
  },

  /** @deprecated No-op kept until index.html removes its call in Round 10. */
  async initNavbarAuth() {}
};