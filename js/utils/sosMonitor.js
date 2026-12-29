// js/utils/sosMonitor.js
// Shared live SOS monitor, global emergency banner, and Web Audio siren
// for both Administrator and Port Manager portals.

import { api } from '/js/api.js';
import { ui } from '/js/ui.js';
import { applySosBadgeCount } from '/js/utils/sosBadge.js';

const SOUND_PREF_KEY = 'sos_alarm_sound_enabled';
const MUTED_IDS_KEY = 'sos_muted_alert_ids';
const SIREN_INTERVAL_MS = 3000;
const POLL_INTERVAL_MS = 5000;

let audioCtx = null;
let sirenTimer = null;
let audioUnlockBound = false;
let activeMonitor = null;

function getAudioContext() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    return audioCtx;
  } catch {
    return null;
  }
}

export function isSoundEnabled() {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {}
  if (!enabled) stopSirenLoop();
  if (activeMonitor) activeMonitor.syncAlarmState();
}

function getMutedAlertIds() {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(MUTED_IDS_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveMutedAlertIds(set) {
  try {
    sessionStorage.setItem(MUTED_IDS_KEY, JSON.stringify([...set]));
  } catch {}
}

/**
 * Play one concise two-tone maritime emergency pulse via Web Audio API.
 * Safe in browsers without audio hardware or when autoplay is blocked.
 */
export function playSirenPulse() {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (ctx.state !== 'running') return false;

    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0.0, dur: 0.22 },
      { freq: 660, start: 0.25, dur: 0.22 },
      { freq: 880, start: 0.50, dur: 0.26 },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.18, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

function startSirenLoop() {
  if (sirenTimer) return;
  playSirenPulse();
  sirenTimer = setInterval(() => {
    playSirenPulse();
  }, SIREN_INTERVAL_MS);
}

function stopSirenLoop() {
  if (sirenTimer) {
    clearInterval(sirenTimer);
    sirenTimer = null;
  }
}

function ensureAudioUnlock(onUnlock) {
  if (audioUnlockBound) return;
  audioUnlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => {
        if (onUnlock) onUnlock();
      }).catch(() => {});
    } else if (onUnlock) {
      onUnlock();
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function ensureBannerElement(sosPageUrl) {
  let banner = document.getElementById('globalSosBanner');
  if (banner) return banner;

  const main = document.querySelector('.admin-main');
  if (!main) return null;

  banner = document.createElement('div');
  banner.id = 'globalSosBanner';
  banner.className = 'global-sos-banner';
  banner.setAttribute('role', 'alert');
  banner.setAttribute('aria-live', 'assertive');
  banner.hidden = true;
  banner.innerHTML = `
    <div class="global-sos-banner-main">
      <span class="sos-pulse-pill" id="globalSosPill">SOS ACTIVE</span>
      <span class="global-sos-banner-text" id="globalSosText"></span>
    </div>
    <div class="global-sos-banner-actions">
      <button type="button" class="btn btn-sm btn-sos-ghost" id="globalSosMuteBtn">Mute Alarm</button>
      <a href="${ui.escapeHtml(sosPageUrl)}" class="btn btn-sm btn-sos-light" id="globalSosLink">Open SOS Alerts &rarr;</a>
    </div>
  `;

  const header = main.querySelector('.admin-header');
  if (header) {
    main.insertBefore(banner, header);
  } else {
    main.prepend(banner);
  }
  return banner;
}

/**
 * Start live SOS monitoring for Admin or Port Manager portal.
 * Idempotent per page: subsequent calls update callbacks and return the active controller.
 */
export function startSosMonitor({
  role = 'administrator',
  showBanner = true,
  badgeElementId = 'sosBadge',
  onUpdate = null,
} = {}) {
  const sosPageUrl = role === 'port_manager'
    ? '/manager/sos-alerts.html'
    : '/admin/sos-alerts.html';

  // If already running on this page, just attach the callback and return it.
  if (activeMonitor) {
    if (typeof onUpdate === 'function') {
      activeMonitor.listeners.add(onUpdate);
      onUpdate(activeMonitor.getState());
    }
    if (!showBanner) {
      activeMonitor.showBanner = false;
      const existingBanner = document.getElementById('globalSosBanner');
      if (existingBanner) existingBanner.hidden = true;
    }
    return activeMonitor;
  }

  let openAlerts = [];
  let allAlerts = [];
  let boatsById = new Map();
  let usersById = new Map();
  let seenOpenIds = null;
  let pollTimer = null;
  let channel = null;
  let refreshing = false;

  const listeners = new Set();
  if (typeof onUpdate === 'function') listeners.add(onUpdate);

  const banner = showBanner ? ensureBannerElement(sosPageUrl) : null;

  function hasUnmutedOpenAlerts() {
    if (openAlerts.length === 0) return false;
    const muted = getMutedAlertIds();
    return openAlerts.some(a => !muted.has(a.id));
  }

  function getState() {
    const soundEnabled = isSoundEnabled();
    const muted = openAlerts.length > 0 && !hasUnmutedOpenAlerts();
    const alarmRinging = openAlerts.length > 0 && soundEnabled && !muted;
    return {
      openAlerts: [...openAlerts],
      allAlerts: [...allAlerts],
      soundEnabled,
      muted,
      alarmRinging,
    };
  }

  function renderBanner() {
    if (!controller.showBanner || !banner) return;
    if (openAlerts.length === 0) {
      banner.hidden = true;
      return;
    }

    const latest = openAlerts[0];
    const boat = boatsById.get(latest.boat_id);
    const sender = usersById.get(latest.sent_by_user_id);
    const boatName = boat ? boat.name : 'Vessel';
    const senderName = sender ? sender.full_name : (latest.sender_role || 'Crew/Passenger');
    const roleLabel = latest.sender_role || 'Crew';
    const timeStr = latest.created_at ? ui.formatDisplayTime(latest.created_at) : '';
    const msg = latest.message || 'Emergency SOS Alert triggered!';

    const pillEl = document.getElementById('globalSosPill');
    const textEl = document.getElementById('globalSosText');
    const muteBtn = document.getElementById('globalSosMuteBtn');

    if (pillEl) pillEl.textContent = `SOS ACTIVE (${openAlerts.length})`;
    if (textEl) {
      textEl.textContent = `${boatName} — "${msg}" (${roleLabel} ${senderName}${timeStr ? ' · ' + timeStr : ''})`;
    }
    if (muteBtn) {
      const state = getState();
      if (!state.soundEnabled) {
        muteBtn.textContent = 'Enable Sound';
      } else if (state.muted) {
        muteBtn.textContent = 'Unmute Alarm';
      } else {
        muteBtn.textContent = 'Mute Alarm';
      }
    }

    banner.hidden = false;
  }

  function notifyListeners() {
    const snap = getState();
    for (const fn of listeners) {
      try { fn(snap); } catch {}
    }
  }

  function syncAlarmState() {
    if (openAlerts.length > 0 && isSoundEnabled() && hasUnmutedOpenAlerts()) {
      startSirenLoop();
    } else {
      stopSirenLoop();
    }
    renderBanner();
    notifyListeners();
  }

  function muteCurrentAlerts() {
    const muted = getMutedAlertIds();
    for (const a of openAlerts) muted.add(a.id);
    saveMutedAlertIds(muted);
    stopSirenLoop();
    syncAlarmState();
  }

  function unmuteAlerts() {
    saveMutedAlertIds(new Set());
    if (!isSoundEnabled()) setSoundEnabled(true);
    syncAlarmState();
  }

  function toggleMute() {
    const state = getState();
    if (!state.soundEnabled) {
      setSoundEnabled(true);
      unmuteAlerts();
    } else if (state.muted) {
      unmuteAlerts();
    } else {
      muteCurrentAlerts();
    }
  }

  function toggleSound() {
    const next = !isSoundEnabled();
    setSoundEnabled(next);
    if (next && openAlerts.length > 0) {
      unmuteAlerts();
    }
    return next;
  }

  function testSound() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().then(() => playSirenPulse()).catch(() => {});
    } else {
      playSirenPulse();
    }
  }

  async function refresh({ notifyNew = true } = {}) {
    if (refreshing) return getState();
    refreshing = true;
    try {
      const [alerts, boats, users] = await Promise.all([
        api.alerts.list(),
        api.boats.list(),
        api.users.list(),
      ]);

      allAlerts = Array.isArray(alerts) ? alerts : [];
      boatsById = new Map((boats || []).filter(b => b && b.id).map(b => [b.id, b]));
      usersById = new Map((users || []).filter(u => u && u.id).map(u => [u.id, u]));

      openAlerts = allAlerts
        .filter(a => (a.status || 'Open') === 'Open')
        .sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));

      // Prune resolved IDs from session mute cache so old IDs don't accumulate.
      const currentOpenIdSet = new Set(openAlerts.map(a => a.id));
      const muted = getMutedAlertIds();
      let mutedChanged = false;
      for (const id of [...muted]) {
        if (!currentOpenIdSet.has(id)) {
          muted.delete(id);
          mutedChanged = true;
        }
      }
      if (mutedChanged) saveMutedAlertIds(muted);

      applySosBadgeCount(openAlerts.length, badgeElementId);

      if (seenOpenIds !== null && notifyNew) {
        const brandNew = openAlerts.filter(a => !seenOpenIds.has(a.id));
        if (brandNew.length > 0) {
          const b = boatsById.get(brandNew[0].boat_id);
          ui.showToast(`New SOS Alert: ${b ? b.name : 'Vessel'}!`, 'error');
        }
      }
      seenOpenIds = currentOpenIdSet;

      syncAlarmState();
      return getState();
    } catch {
      return getState();
    } finally {
      refreshing = false;
    }
  }

  if (banner) {
    const muteBtn = document.getElementById('globalSosMuteBtn');
    if (muteBtn) {
      muteBtn.onclick = () => toggleMute();
    }
  }

  ensureAudioUnlock(() => {
    if (openAlerts.length > 0 && isSoundEnabled() && hasUnmutedOpenAlerts()) {
      startSirenLoop();
    }
  });

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel('sos-alerts');
      channel.onmessage = (e) => {
        if (e.data === 'alerts-changed') {
          refresh({ notifyNew: true });
        }
      };
    } catch {}
  }

  const onStorage = (e) => {
    if (!e.key || e.key === 'alerts' || e.key === SOUND_PREF_KEY) {
      refresh({ notifyNew: true });
    }
  };
  window.addEventListener('storage', onStorage);

  pollTimer = setInterval(() => {
    if (!document.hidden) refresh({ notifyNew: true });
  }, POLL_INTERVAL_MS);

  const cleanup = () => {
    stopSirenLoop();
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    window.removeEventListener('storage', onStorage);
    if (channel) { try { channel.close(); } catch {} channel = null; }
    if (activeMonitor === controller) activeMonitor = null;
  };
  window.addEventListener('pagehide', cleanup, { once: true });

  const controller = {
    showBanner,
    listeners,
    refresh,
    getState,
    syncAlarmState,
    muteCurrentAlerts,
    unmuteAlerts,
    toggleMute,
    toggleSound,
    testSound,
    stop: cleanup,
  };

  activeMonitor = controller;
  refresh({ notifyNew: false });
  return controller;
}
