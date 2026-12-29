// js/utils/sosMap.js
// Shared Leaflet map for Admin and Port Manager SOS Alerts pages.
// Plots terminals and distress beacons using each vessel's latest GPS log
// (falling back to the trip's origin terminal when no live GPS log exists yet).

import L from '/js/lib/leaflet.mjs';
import { ui } from '/js/ui.js';

const DEFAULT_CENTER = [14.4445, 121.1911]; // Laguna de Bay / Binangonan Port

export function initSosMap({ mapElementId = 'sosMap' } = {}) {
  const mapEl = document.getElementById(mapElementId);
  if (!mapEl) return null;

  const map = L.map(mapElementId).setView(DEFAULT_CENTER, 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  const handleResize = () => map && map.invalidateSize();
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => setTimeout(handleResize, 100));
  document.addEventListener('click', (e) => {
    if (e.target.closest('.sidebar-toggle')) setTimeout(handleResize, 350);
  });

  let layerGroup = L.layerGroup().addTo(map);
  const markerByAlertId = new Map();
  let lastFocusedCoords = null;

  function resolveAlertCoords(alert, { gpsLogs, trips, routes, terminals }) {
    // 1. Latest valid GPS log for the vessel (phone GPS or simulated position)
    if (alert.boat_id) {
      const boatLogs = (gpsLogs || [])
        .filter((l) => l && l.boat_id === alert.boat_id && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng)))
        .sort((a, b) => (Date.parse(b.recorded_at) || 0) - (Date.parse(a.recorded_at) || 0));
      if (boatLogs.length > 0) {
        const latest = boatLogs[0];
        return {
          lat: Number(latest.lat),
          lng: Number(latest.lng),
          sourceLabel: latest.recorded_at
            ? `GPS updated ${ui.formatDisplayTime(latest.recorded_at)}`
            : 'Vessel GPS log',
          isFallback: false,
        };
      }
    }

    // 2. Fallback to the trip's origin terminal coordinates
    const trip = (trips || []).find(t => t && t.id === alert.trip_id);
    const route = trip ? (routes || []).find(r => r && r.id === trip.route_id) : null;
    const origin = route ? (terminals || []).find(t => t && t.id === route.origin_terminal_id) : null;
    if (origin && Number.isFinite(Number(origin.lat)) && Number.isFinite(Number(origin.lng))) {
      return {
        lat: Number(origin.lat),
        lng: Number(origin.lng),
        sourceLabel: `Origin terminal: ${origin.name} (no live GPS yet)`,
        isFallback: true,
      };
    }

    // 3. Final fallback: Binangonan Port
    return {
      lat: 14.4619,
      lng: 121.1914,
      sourceLabel: 'Binangonan Port (default — no GPS log)',
      isFallback: true,
    };
  }

  function refresh({ alerts = [], boats = [], trips = [], routes = [], terminals = [], users = [], gpsLogs = [] } = {}) {
    layerGroup.clearLayers();
    markerByAlertId.clear();

    const esc = ui.escapeHtml;

    // Terminal markers
    for (const term of terminals) {
      const lat = Number(term?.lat);
      const lng = Number(term?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      L.marker([lat, lng], {
        icon: L.divIcon({
          className: 'terminal-marker',
          html: '<div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;"><div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;background:var(--primary-dark);color:#ffffff;border:2px solid var(--teal-light);border-radius:50%;box-shadow:0 2px 5px rgba(0,0,0,0.3);font-size:11px;font-weight:700;">P</div></div>',
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          popupAnchor: [0, -18],
        }),
      })
        .addTo(layerGroup)
        .bindPopup(`<strong>${esc(term.name)}</strong><br><span style="font-size:12px;">${esc(term.location || '')}</span>`);
    }

    const openAlerts = alerts.filter(a => (a.status || 'Open') === 'Open');

    // Plot all alerts (Open alerts get pulsing red SOS beacon; acknowledged alerts are indexed for Locate clicks)
    const boundsPoints = [];
    for (const alert of alerts) {
      const isOpen = (alert.status || 'Open') === 'Open';
      const coords = resolveAlertCoords(alert, { gpsLogs, trips, routes, terminals });
      const boat = boats.find(b => b.id === alert.boat_id);
      const sender = users.find(u => u.id === alert.sent_by_user_id);
      const boatName = boat ? boat.name : 'Unknown Vessel';
      const senderName = sender ? sender.full_name : (alert.sender_role || 'Sender');
      const timeStr = alert.created_at
        ? ui.formatDisplayDateTime(alert.created_at, { dateStyle: 'short', timeStyle: 'short' })
        : '';

      const popupHtml = `
        <div style="min-width:200px; line-height:1.4;">
          <div style="font-weight:800; color:${isOpen ? '#dc2626' : '#196e64'}; margin-bottom:2px;">
            ${isOpen ? 'OPEN SOS' : 'ACKNOWLEDGED'}: ${esc(boatName)}
          </div>
          <div><strong>Sender:</strong> ${esc(senderName)} (${esc(alert.sender_role || 'Passenger')})</div>
          <div style="margin:4px 0;"><strong>Message:</strong> ${esc(alert.message || '')}</div>
          <div style="font-size:11px; color:#4a5258;">
            ${coords.lat.toFixed(4)}° N, ${coords.lng.toFixed(4)}° E<br>
            ${esc(coords.sourceLabel)}${timeStr ? ' · ' + esc(timeStr) : ''}
          </div>
        </div>
      `;

      const iconHtml = isOpen
        ? '<div class="sos-marker-ring"><div class="sos-marker-core">SOS</div></div>'
        : '<div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;"><div style="width:20px;height:20px;border-radius:50%;background:var(--success);border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,0.25);"></div></div>';

      const marker = L.marker([coords.lat, coords.lng], {
        zIndexOffset: isOpen ? 1000 : 100,
        icon: L.divIcon({
          className: isOpen ? 'sos-beacon-marker' : 'sos-resolved-marker',
          html: iconHtml,
          iconSize: isOpen ? [44, 44] : [32, 32],
          iconAnchor: isOpen ? [22, 22] : [16, 16],
          popupAnchor: [0, isOpen ? -22 : -16],
        }),
      }).bindPopup(popupHtml);

      if (isOpen) {
        marker.addTo(layerGroup);
        boundsPoints.push([coords.lat, coords.lng]);
      }

      markerByAlertId.set(alert.id, { marker, coords, isOpen });
    }

    // Auto-center on open SOS alerts the first time they appear
    if (openAlerts.length > 0 && !lastFocusedCoords) {
      if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 13);
        const firstMarker = markerByAlertId.get(openAlerts[0].id)?.marker;
        if (firstMarker) firstMarker.openPopup();
      } else if (boundsPoints.length > 1) {
        map.fitBounds(boundsPoints, { padding: [40, 40], maxZoom: 13 });
      }
      lastFocusedCoords = boundsPoints[0] || null;
    } else if (openAlerts.length === 0) {
      lastFocusedCoords = null;
    }
  }

  function focusAlert(alertId) {
    const entry = markerByAlertId.get(alertId);
    if (!entry) return false;
    if (!layerGroup.hasLayer(entry.marker)) {
      entry.marker.addTo(layerGroup);
    }
    map.setView([entry.coords.lat, entry.coords.lng], 14, { animate: true });
    entry.marker.openPopup();
    lastFocusedCoords = [entry.coords.lat, entry.coords.lng];
    return true;
  }

  return {
    map,
    refresh,
    focusAlert,
    invalidateSize: handleResize,
  };
}
