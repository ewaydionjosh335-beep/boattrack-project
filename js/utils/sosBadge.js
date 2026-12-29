// js/utils/sosBadge.js
// Shared utility for SOS alert badge across Admin and Port Manager pages.

import { api } from '/js/api.js';

const CACHE_KEY = 'sosBadgeCache';
const CACHE_TTL_MS = 10000; // 10 seconds

function getCachedBadge() {
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { count, ts } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL_MS) return null;
    return count;
  } catch {
    return null;
  }
}

function setCachedBadge(count) {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ count, ts: Date.now() }));
  } catch {}
}

export function applySosBadgeCount(count, badgeElementId = 'sosBadge') {
  const badge = document.getElementById(badgeElementId);
  if (!badge) return count;
  const n = Math.max(0, Number(count) || 0);
  badge.textContent = String(n);
  badge.style.display = n > 0 ? 'inline-block' : 'none';
  badge.classList.toggle('badge-sos-live', n > 0);
  badge.classList.toggle('badge-pending', n === 0);
  badge.setAttribute('aria-hidden', 'true');
  const link = badge.closest('a');
  if (link) {
    link.setAttribute('aria-label', n > 0 ? `SOS Alerts, ${n} open` : 'SOS Alerts');
  }
  setCachedBadge(n);
  return n;
}

export async function refreshSosBadge(badgeElementId = 'sosBadge', force = false) {
  const badge = document.getElementById(badgeElementId);
  if (!badge) return 0;

  if (!force) {
    const cached = getCachedBadge();
    if (cached !== null) {
      applySosBadgeCount(cached, badgeElementId);
      return cached;
    }
  }

  const alerts = await api.alerts.list();
  const openAlerts = alerts.filter(a => (a.status || 'Open') === 'Open');
  return applySosBadgeCount(openAlerts.length, badgeElementId);
}
