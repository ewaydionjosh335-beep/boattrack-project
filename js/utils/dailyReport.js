// js/utils/dailyReport.js
// Shared Printable Daily Port Operations & Revenue Summary Report
// for Administrator and Port Manager dashboards (Print / Save PDF + CSV Export).

import { api } from '/js/api.js';
import { ui } from '/js/ui.js';
import { loadService } from '/js/services/loadService.js';

const ROLE_LABELS = {
  administrator: 'Administrator',
  port_manager: 'Port Manager',
};

function escapeCsvCell(value) {
  if (value === undefined || value === null) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) str = "'" + str;
  if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
  return str;
}

function downloadCsv(filename, rows) {
  if (!rows.length) {
    ui.showToast('No vessel operations recorded for this date to export.', 'warning');
    return;
  }
  const keys = Object.keys(rows[0]);
  const lines = [keys.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(keys.map((k) => escapeCsvCell(row[k])).join(','));
  }
  const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function resolvePaymentBoatId(p, manifests, bookings, trips) {
  if (p.boat_id) return p.boat_id;
  if (p.manifest_id) {
    const m = manifests.find((x) => x.id === p.manifest_id);
    if (m) {
      const t = trips.find((x) => x.id === m.trip_id);
      if (t?.boat_id) return t.boat_id;
    }
  }
  if (p.booking_id) {
    const b = bookings.find((x) => x.id === p.booking_id);
    if (b) {
      const t = trips.find((x) => x.id === b.trip_id);
      if (t?.boat_id) return t.boat_id;
    }
  }
  return null;
}

function formatMoney(n) {
  return `₱${(Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function ensureReportModal() {
  let backdrop = document.getElementById('dailyReportModal');
  if (backdrop) return backdrop;

  backdrop = document.createElement('div');
  backdrop.id = 'dailyReportModal';
  backdrop.className = 'modal-backdrop';
  backdrop.style.display = 'none';
  backdrop.innerHTML = `
    <div class="modal daily-report-modal">
      <div class="daily-report-toolbar no-print">
        <div class="daily-report-toolbar-left">
          <strong style="color: var(--primary);">Daily Operations Report</strong>
          <input type="date" id="dailyReportDateInput" class="form-control" aria-label="Report date (PHT)" />
        </div>
        <div class="daily-report-toolbar-actions">
          <button type="button" id="dailyReportCsvBtn" class="btn btn-outline btn-sm">Export CSV</button>
          <button type="button" id="dailyReportPrintBtn" class="btn btn-primary btn-sm">Print / Save PDF</button>
          <button type="button" id="dailyReportCloseBtn" class="btn btn-outline btn-sm">Close</button>
        </div>
      </div>
      <div class="daily-report-scroll">
        <div id="dailyReportPaper" class="daily-report-paper">
          <p class="text-muted" style="text-align:center; padding:2rem 0;">Loading daily operations summary...</p>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);
  return backdrop;
}

let reportDialog = null;
let lastComputedRows = [];
let activeReportDate = '';
let activeMeta = { role: 'administrator', userName: 'Administrator' };

async function renderReportForDate(dateStr) {
  activeReportDate = dateStr;
  const paper = document.getElementById('dailyReportPaper');
  if (!paper) return;

  paper.innerHTML = '<p class="text-muted" style="text-align:center; padding:2rem 0;">Loading daily operations summary...</p>';

  try {
    const [boats, trips, manifests, bookings, passengers, payments, alerts] = await Promise.all([
      api.boats.list(),
      api.trips.list(),
      api.manifests.list(),
      api.bookings.list(),
      api.passengers.list(),
      api.payments.list(),
      api.alerts.list(),
    ]);

    const dayTrips = (trips || []).filter((t) => t?.departure_time && ui.localDateStr(t.departure_time) === dateStr);
    const dayPayments = (payments || []).filter(
      (p) => p && (p.status === 'Paid' || p.payment_status === 'Paid') && p.created_at && ui.localDateStr(p.created_at) === dateStr,
    );
    const dayAlerts = (alerts || []).filter((a) => a?.created_at && ui.localDateStr(a.created_at) === dateStr);

    const statusCounts = { Arrived: 0, Departed: 0, Scheduled: 0, Held: 0, Cancelled: 0 };
    for (const t of dayTrips) {
      const s = t.trip_status || 'Scheduled';
      if (s in statusCounts) statusCounts[s]++;
    }

    const boatMap = new Map((boats || []).filter((b) => b && b.id).map((b) => [b.id, b]));
    const perVessel = new Map();

    const getRow = (boatId) => {
      const key = boatId || '_unassigned';
      if (!perVessel.has(key)) {
        const boat = boatId ? boatMap.get(boatId) : null;
        perVessel.set(key, {
          boatId: key,
          vesselName: boat ? boat.name : 'Unassigned / General',
          trips: 0,
          pax: 0,
          cargoKg: 0,
          cash: 0,
          gcash: 0,
          totalRevenue: 0,
          remitted: 0,
        });
      }
      return perVessel.get(key);
    };

    for (const t of dayTrips) {
      const row = getRow(t.boat_id);
      row.trips += 1;
      const load = loadService.computeTripLoad({
        manifests,
        passengers,
        bookings,
        tripId: t.id,
      });
      row.pax += load.passenger_count;
      row.cargoKg += load.cargo_weight_kg;
    }

    for (const p of dayPayments) {
      const boatId = resolvePaymentBoatId(p, manifests, bookings, trips);
      const row = getRow(boatId);
      const amt = Number(p.amount) || 0;
      const method = String(p.method || '').toLowerCase();
      if (method === 'gcash') row.gcash += amt;
      else row.cash += amt;
      row.totalRevenue += amt;
      if (p.remittance_id) row.remitted += amt;
    }

    const rows = [...perVessel.values()].sort((a, b) => b.totalRevenue - a.totalRevenue || b.trips - a.trips || a.vesselName.localeCompare(b.vesselName));
    lastComputedRows = rows;

    const totals = rows.reduce(
      (acc, r) => {
        acc.trips += r.trips;
        acc.pax += r.pax;
        acc.cargoKg += r.cargoKg;
        acc.cash += r.cash;
        acc.gcash += r.gcash;
        acc.totalRevenue += r.totalRevenue;
        acc.remitted += r.remitted;
        return acc;
      },
      { trips: 0, pax: 0, cargoKg: 0, cash: 0, gcash: 0, totalRevenue: 0, remitted: 0 },
    );

    const unremitted = Math.max(0, totals.totalRevenue - totals.remitted);
    const esc = ui.escapeHtml;
    const roleLabel = ROLE_LABELS[activeMeta.role] || 'Port Staff';
    const reportDateLabel = ui.formatDisplayDate(dateStr, { year: 'numeric', month: 'short', day: 'numeric' });
    const generatedLabel = ui.formatDisplayDateTime(new Date().toISOString(), { dateStyle: 'medium', timeStyle: 'short' });

    const tableRowsHtml = rows.length === 0
      ? '<tr><td colspan="8" class="table-message">No vessel trips or paid collections recorded for this date.</td></tr>'
      : rows
          .map(
            (r) => `
          <tr>
            <td data-label="Vessel"><strong>${esc(r.vesselName)}</strong></td>
            <td data-label="Trips">${r.trips}</td>
            <td data-label="Pax Boarded">${r.pax}</td>
            <td data-label="Cargo (kg)">${r.cargoKg.toFixed(1)} kg</td>
            <td data-label="Cash">${esc(formatMoney(r.cash))}</td>
            <td data-label="GCash">${esc(formatMoney(r.gcash))}</td>
            <td data-label="Total Revenue"><strong>${esc(formatMoney(r.totalRevenue))}</strong></td>
            <td data-label="Remitted" class="text-success">${esc(formatMoney(r.remitted))}</td>
          </tr>
        `,
          )
          .join('') +
        `
          <tr style="background: var(--bg-main); font-weight: 700;">
            <td data-label="Vessel">TOTAL (${rows.length} vessel${rows.length === 1 ? '' : 's'})</td>
            <td data-label="Trips">${totals.trips}</td>
            <td data-label="Pax Boarded">${totals.pax}</td>
            <td data-label="Cargo (kg)">${totals.cargoKg.toFixed(1)} kg</td>
            <td data-label="Cash">${esc(formatMoney(totals.cash))}</td>
            <td data-label="GCash">${esc(formatMoney(totals.gcash))}</td>
            <td data-label="Total Revenue">${esc(formatMoney(totals.totalRevenue))}</td>
            <td data-label="Remitted" class="text-success">${esc(formatMoney(totals.remitted))}</td>
          </tr>
        `;

    paper.innerHTML = `
      <div class="daily-report-head">
        <div class="daily-report-brand">
          <img src="/assets/icon-192.png" alt="BoatTrack Logo" class="daily-report-logo" />
          <div>
            <div class="daily-report-org">BOATTRACK — BINANGONAN PORT</div>
            <div class="daily-report-subtitle">Daily Port Operations &amp; Revenue Summary Report</div>
          </div>
        </div>
        <div class="daily-report-meta">
          <div><strong>Report Date:</strong> ${esc(reportDateLabel)} (PHT)</div>
          <div><strong>Prepared By:</strong> ${esc(activeMeta.userName)} (${esc(roleLabel)})</div>
          <div><strong>Generated:</strong> ${esc(generatedLabel)}</div>
        </div>
      </div>

      <div class="daily-report-kpis">
        <div class="daily-report-kpi">
          <div class="kpi-label">Trips</div>
          <div class="kpi-val">${dayTrips.length}</div>
          <div class="kpi-sub">${statusCounts.Arrived} Arr · ${statusCounts.Departed} Dep · ${statusCounts.Scheduled} Sch${statusCounts.Held ? ` · ${statusCounts.Held} Held` : ''}</div>
        </div>
        <div class="daily-report-kpi">
          <div class="kpi-label">Boarded Pax</div>
          <div class="kpi-val">${totals.pax}</div>
          <div class="kpi-sub">Across ${rows.length} vessel${rows.length === 1 ? '' : 's'}</div>
        </div>
        <div class="daily-report-kpi">
          <div class="kpi-label">Cargo Load</div>
          <div class="kpi-val">${totals.cargoKg.toFixed(1)} kg</div>
          <div class="kpi-sub">Approved cargo</div>
        </div>
        <div class="daily-report-kpi">
          <div class="kpi-label">Gross Revenue</div>
          <div class="kpi-val text-success">${esc(formatMoney(totals.totalRevenue))}</div>
          <div class="kpi-sub">${esc(formatMoney(totals.cash))} Cash · ${esc(formatMoney(totals.gcash))} GCash</div>
        </div>
        <div class="daily-report-kpi">
          <div class="kpi-label">Remitted</div>
          <div class="kpi-val" style="color: var(--teal);">${esc(formatMoney(totals.remitted))}</div>
          <div class="kpi-sub">${esc(formatMoney(unremitted))} pending · ${dayAlerts.length} SOS</div>
        </div>
      </div>

      <h4 style="margin-bottom: 0.6rem; color: var(--primary);">Per-Vessel Operations Breakdown</h4>
      <div class="table-container table-scroll table-cards" style="box-shadow: none;">
        <table>
          <thead>
            <tr>
              <th>Vessel</th>
              <th>Trips</th>
              <th>Pax Boarded</th>
              <th>Cargo (kg)</th>
              <th>Cash</th>
              <th>GCash</th>
              <th>Total Revenue</th>
              <th>Remitted</th>
            </tr>
          </thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>
      </div>

      <div class="daily-report-sig-row">
        <div>
          <div class="text-xs text-muted">Prepared &amp; Certified By:</div>
          <div class="daily-report-sig-line"><strong>${esc(activeMeta.userName)}</strong> — ${esc(roleLabel)}</div>
        </div>
        <div>
          <div class="text-xs text-muted">Noted By:</div>
          <div class="daily-report-sig-line"><strong>Philippine Coast Guard (PCG)</strong> — Binangonan Substation</div>
        </div>
      </div>
    `;
  } catch (err) {
    paper.innerHTML = `<p class="text-danger" style="text-align:center; padding:1.5rem 0;">Failed to generate daily report: ${ui.escapeHtml(err?.message || 'Unknown error')}</p>`;
  }
}

export async function openDailyReport({ role = 'administrator', userName = 'Administrator', date = null } = {}) {
  activeMeta = { role, userName: userName || ROLE_LABELS[role] || 'Port Staff' };
  const backdrop = ensureReportModal();

  if (!reportDialog) {
    reportDialog = ui.modal(backdrop, {
      onClose: () => {
        document.body.classList.remove('printing-daily-report');
      },
    });

    document.getElementById('dailyReportCloseBtn').onclick = () => reportDialog.close();
    document.getElementById('dailyReportDateInput').onchange = (e) => {
      const val = e.target.value || ui.localDateStr();
      renderReportForDate(val);
    };
    document.getElementById('dailyReportCsvBtn').onclick = () => {
      const csvRows = lastComputedRows.map((r) => ({
        'Report Date (PHT)': activeReportDate,
        Vessel: r.vesselName,
        Trips: r.trips,
        'Pax Boarded': r.pax,
        'Cargo (kg)': Number(r.cargoKg.toFixed(1)),
        'Cash (PHP)': Number(r.cash.toFixed(2)),
        'GCash (PHP)': Number(r.gcash.toFixed(2)),
        'Total Revenue (PHP)': Number(r.totalRevenue.toFixed(2)),
        'Remitted (PHP)': Number(r.remitted.toFixed(2)),
      }));
      downloadCsv(`boattrack_daily_operations_${activeReportDate}.csv`, csvRows);
    };
    document.getElementById('dailyReportPrintBtn').onclick = () => {
      document.body.classList.add('printing-daily-report');
      const cleanup = () => document.body.classList.remove('printing-daily-report');
      window.addEventListener('afterprint', cleanup, { once: true });
      window.print();
      setTimeout(cleanup, 1500);
    };
  }

  const targetDate = date || ui.localDateStr();
  const dateInput = document.getElementById('dailyReportDateInput');
  if (dateInput) dateInput.value = targetDate;

  reportDialog.open();
  await renderReportForDate(targetDate);
}
