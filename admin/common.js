// Admin Common Utilities
// Shared functions for all admin pages

import { api } from "/js/api.js";
import { ui } from "/js/ui.js";

// Load monitor thresholds, as a percentage of rated capacity.
export const LOAD_WARNING_THRESHOLD = 80;
export const LOAD_DANGER_THRESHOLD = 100;

/**
 * Shared logout handler for all admin pages
 * Prevents duplicate code across 10 admin files
 */
export async function adminLogout() {
  try {
    await api.auth.logout();
    window.location.href = "/login.html";
  } catch (err) {
    console.error("Logout failed:", err);
    ui.showToast("Logout failed. Please try again.", "error");
  }
}

/**
 * Standardized error handler for admin pages
 * Use this instead of custom error boxes for consistency
 * @param {Error|string} err - Error object or message
 * @param {Object} options - { toast?: boolean, errorBox?: HTMLElement, fallbackMessage?: string }
 */
export function handleApiError(err, options = {}) {
  const { toast = true, errorBox = null, fallbackMessage = "Operation failed." } = options;
  const message = (typeof err === "string" ? err : err?.message) || fallbackMessage;

  if (toast) {
    ui.showToast(message, "error");
  }
  if (errorBox) {
    errorBox.textContent = message;
  }
  console.error("Admin API Error:", err);
  return message;
}

/**
 * Standardized success handler for admin pages
 * @param {string} message - Success message
 * @param {Object} options - { toast?: boolean }
 */
export function handleApiSuccess(message, options = {}) {
  const { toast = true } = options;
  if (toast) {
    ui.showToast(message, "success");
  }
}

/**
 * Shared date formatting using PHT (UTC+8)
 * Use this instead of manual Date.toLocaleDateString() for consistency
 */
export function uiLocalDateStr(value = new Date()) {
  return ui.localDateStr(value);
}

// All admin date displays use PHT (UTC+8) so a record shows the same date on
// every page, regardless of the viewer's device timezone.
const PHT_TIMEZONE = "Asia/Manila";

/**
 * Format date for display (localized string, PHT)
 */
export function formatDisplayDate(value, options = {}) {
  if (value === null || value === undefined || value === "") return "-";
  const ms = ui.parsePhtMs(value);
  if (!Number.isFinite(ms)) return "-";
  return new Date(ms).toLocaleDateString(undefined, { timeZone: PHT_TIMEZONE, ...options });
}

/**
 * Format date/time for display (PHT)
 */
export function formatDisplayDateTime(value, options = {}) {
  if (value === null || value === undefined || value === "") return "-";
  const ms = ui.parsePhtMs(value);
  if (!Number.isFinite(ms)) return "-";
  return new Date(ms).toLocaleString(undefined, { timeZone: PHT_TIMEZONE, ...options });
}

const ROLE_LABELS = {
  administrator: "Administrator",
  port_manager: "Port Manager",
  receptionist: "Receptionist",
  boat_owner: "Boat Owner",
  boat_operator: "Boat Operator",
  crew: "Crew",
  passenger: "Passenger",
};

/**
 * Human-readable role label (e.g. "port_manager" -> "Port Manager")
 */
export function formatRoleLabel(role) {
  if (!role) return "Unknown";
  return ROLE_LABELS[role] || String(role).replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Type definitions for admin module (JSDoc)
 * @typedef {Object} AdminUser
 * @property {string} id
 * @property {string} full_name
 * @property {string} email
 * @property {string} username
 * @property {string} role
 * @property {string} status
 * @property {string} [cluster]
 * @property {string} created_at
 */

/**
 * @typedef {Object} AdminBoat
 * @property {string} id
 * @property {string} name
 * @property {string} boat_type
 * @property {string} registration_status
 * @property {string} [registration_type]
 * @property {number} passenger_capacity
 * @property {number} cargo_capacity
 * @property {number} max_load_kg
 * @property {string} boat_status
 * @property {string} [owner_id]
 * @property {string} [operator_id]
 * @property {string} [verified_by]
 * @property {string} [remarks]
 * @property {string} created_at
 */

/**
 * @typedef {Object} AdminCrewApplication
 * @property {string} id
 * @property {string} full_name
 * @property {string} contact
 * @property {string} boat_id
 * @property {string} stage
 * @property {string} created_at
 */

/**
 * @typedef {Object} AdminRoute
 * @property {string} id
 * @property {string} origin_terminal_id
 * @property {string} destination_terminal_id
 * @property {number} fare
 * @property {string} route_type
 * @property {Object} [discount_rates]
 * @property {string} created_at
 */

/**
 * @typedef {Object} AdminTerminal
 * @property {string} id
 * @property {string} name
 * @property {string} location
 * @property {string} coast_guard_personnel
 * @property {number} [lat]
 * @property {number} [lng]
 * @property {string} created_at
 */

/**
 * @typedef {Object} AdminTrip
 * @property {string} id
 * @property {string} boat_id
 * @property {string} route_id
 * @property {string} departure_time
 * @property {string} trip_status
 * @property {number} required_passengers
 * @property {string} [created_by]
 * @property {string} created_at
 */

/**
 * @typedef {Object} AdminTripLoad
 * @property {Array<Object>} manifests
 * @property {Array<Object>} cargo_bookings
 * @property {number} passenger_count
 * @property {number} passenger_weight_kg
 * @property {number} baggage_weight_kg
 * @property {number} cargo_weight_kg
 * @property {number} total_load_kg
 */

/**
 * @typedef {Object} AdminAlert
 * @property {string} id
 * @property {string} boat_id
 * @property {string} trip_id
 * @property {string} sent_by_user_id
 * @property {string} sender_role
 * @property {string} message
 * @property {string} status
 * @property {string} [acknowledged_by]
 * @property {string} [acknowledged_at]
 * @property {string} created_at
 */

/**
 * RFC 4180 compliant CSV escaping with formula-injection neutralization.
 * Prefixes spreadsheet formula triggers (=, +, -, @, tab, CR) with a quote.
 */
export function escapeCsvValue(value) {
  if (value === undefined || value === null) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  // If value contains comma, quote, or newline, wrap in quotes and escape internal quotes
  if (/[",\n\r]/.test(str)) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Generate RFC 4180 compliant CSV from rows
 * @param {string} filename - Output filename
 * @param {Array<Object>} rows - Array of objects to export
 */
export function exportToCSV(filename, rows) {
  if (!rows || !rows.length) {
    ui.showToast("No data available to export.", "warning");
    return;
  }
  const keys = Object.keys(rows[0]);
  const lines = [keys.map(escapeCsvValue).join(",")];
  rows.forEach((row) => {
    lines.push(keys.map((key) => escapeCsvValue(row[key])).join(","));
  });

  // Blob download: data: URLs hit browser URL-length limits on large exports.
  const blob = new Blob([lines.join("\r\n") + "\r\n"], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Simple pagination helper
 * @param {Array} items - All items
 * @param {number} page - Current page (1-indexed)
 * @param {number} pageSize - Items per page
 * @returns {Object} { items: Array, totalPages: number, totalItems: number, currentPage: number }
 */
export function paginate(items, page = 1, pageSize = 25) {
  const list = Array.isArray(items) ? items : [];
  const totalItems = list.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const parsedPage = Number.isFinite(Number(page)) ? Math.floor(Number(page)) : 1;
  const currentPage = Math.max(1, Math.min(parsedPage, totalPages));
  const start = (currentPage - 1) * pageSize;
  const end = start + pageSize;
  return {
    items: list.slice(start, end),
    totalPages,
    totalItems,
    currentPage,
    pageSize,
  };
}

/**
 * Render pagination controls. Buttons carry numeric data-page; wire clicks with
 * initPagination() after inserting this HTML.
 * @param {Object} pagination - Result from paginate()
 * @returns {string} HTML for pagination controls
 */
export function renderPagination(pagination) {
  const { currentPage, totalPages } = pagination;
  if (totalPages <= 1) return "";

  let html = '<div class="pagination">';

  // Previous button
  html += `<button type="button" class="btn btn-outline btn-sm" ${currentPage === 1 ? "disabled" : ""} data-nav="prev" data-page="${Math.max(1, currentPage - 1)}">Prev</button>`;

  // Page numbers (show max 5 pages centered on current)
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + 4);
  if (endPage - startPage < 4) {
    startPage = Math.max(1, endPage - 4);
  }

  for (let p = startPage; p <= endPage; p++) {
    html += `<button type="button" class="btn ${p === currentPage ? "btn-primary" : "btn-outline"} btn-sm" data-page="${p}">${p}</button>`;
  }

  // Next button
  html += `<button type="button" class="btn btn-outline btn-sm" ${currentPage === totalPages ? "disabled" : ""} data-nav="next" data-page="${Math.min(totalPages, currentPage + 1)}">Next</button>`;

  html += "</div>";
  return html;
}

/**
 * Update pagination controls in-place (more efficient than recreating)
 * @param {string} containerSelector - Selector for pagination container
 * @param {Object} pagination - Result from paginate()
 */
export function updatePagination(containerSelector, pagination) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  const { currentPage, totalPages } = pagination;
  if (totalPages <= 1) {
    container.innerHTML = "";
    return;
  }

  // Update existing buttons instead of recreating
  const prevBtn = container.querySelector('button[data-nav="prev"]');
  const nextBtn = container.querySelector('button[data-nav="next"]');
  const pageBtns = container.querySelectorAll("button[data-page]:not([data-nav])");

  if (!prevBtn || !nextBtn) {
    container.innerHTML = renderPagination(pagination);
    return;
  }

  prevBtn.disabled = currentPage === 1;
  prevBtn.dataset.page = String(Math.max(1, currentPage - 1));
  nextBtn.disabled = currentPage === totalPages;
  nextBtn.dataset.page = String(Math.min(totalPages, currentPage + 1));

  // Update page number buttons
  let startPage = Math.max(1, currentPage - 2);
  let endPage = Math.min(totalPages, startPage + 4);
  if (endPage - startPage < 4) {
    startPage = Math.max(1, endPage - 4);
  }

  const needsRecreate = pageBtns.length !== (endPage - startPage + 1) ||
    Array.from(pageBtns).some((btn, i) => parseInt(btn.dataset.page, 10) !== startPage + i);

  if (needsRecreate) {
    container.innerHTML = renderPagination(pagination);
  } else {
    pageBtns.forEach((btn, i) => {
      const pageNum = startPage + i;
      btn.textContent = pageNum;
      btn.dataset.page = String(pageNum);
      btn.className = `btn ${pageNum === currentPage ? "btn-primary" : "btn-outline"} btn-sm`;
    });
  }
}

/**
 * Initialize pagination event listeners
 * @param {string} containerSelector - Selector for pagination container
 * @param {Function} onPageChange - Callback(pageNumber)
 */
export function initPagination(containerSelector, onPageChange) {
  const container = document.querySelector(containerSelector);
  if (!container) return;

  container.onclick = (e) => {
    const btn = e.target.closest("button[data-page]");
    if (btn && !btn.disabled) {
      const page = parseInt(btn.dataset.page, 10);
      if (Number.isFinite(page) && page >= 1) {
        onPageChange(page);
      }
    }
  };
}

/**
 * Modal submit helper with loading/disabled state
 * Prevents double-click on form submission
 * @param {HTMLFormElement} form - The form element
 * @param {Function} submitFn - Async function to call on submit
 * @param {Object} options - { submitBtnSelector, loadingText, successToast, errorToast, errorBox }
 */
export function setupModalSubmit(form, submitFn, options = {}) {
  const {
    submitBtnSelector = 'button[type="submit"]',
    loadingText = "Saving...",
    successToast = "Saved successfully.",
    errorToast = "Failed to save.",
    errorBox = null,
  } = options;

  form.onsubmit = async (e) => {
    e.preventDefault();
    const submitBtn = form.querySelector(submitBtnSelector);
    if (!submitBtn || submitBtn.disabled) return;

    const resolvedErrorBox = typeof errorBox === "function" ? errorBox() : errorBox;
    if (resolvedErrorBox) resolvedErrorBox.textContent = "";

    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.classList.add("is-loading");
    submitBtn.textContent = loadingText;

    try {
      await submitFn();
      if (successToast) ui.showToast(successToast, "success");
    } catch (err) {
      const msg = err?.message || errorToast;
      if (resolvedErrorBox) resolvedErrorBox.textContent = msg;
      ui.showToast(msg, "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.classList.remove("is-loading");
      submitBtn.textContent = originalText;
    }
  };
}

/**
 * Search/filter helper for tables
 * @param {Array} allItems - All items to filter
 * @param {Object} filters - { search: string, ...otherFilters }
 * @param {Function} matchFn - Function(item, filters) => boolean
 * @returns {Array} Filtered items
 */
export function filterTable(allItems, filters, matchFn) {
  return allItems.filter((item) => matchFn(item, filters));
}

/**
 * Create a standardized filter function for common admin table patterns
 * @param {Object} options - Configuration
 * @param {string} options.searchField - Field to search (or array of fields)
 * @param {Array} options.exactFilters - Array of { field, value } for exact matches
 * @returns {Function} Filter function compatible with filterTable
 */
export function createTableFilter({ searchFields = [], exactFilters = [] }) {
  return (item, filters) => {
    // Search filter
    if (filters.search) {
      const search = filters.search.toLowerCase();
      const fields = Array.isArray(searchFields) ? searchFields : [searchFields];
      const matches = fields.some((field) => {
        const value = item[field];
        return value && String(value).toLowerCase().includes(search);
      });
      if (!matches) return false;
    }

    // Exact match filters
    for (const { field, value } of exactFilters) {
      const filterValue = filters[value];
      if (filterValue && item[field] !== filterValue) {
        return false;
      }
    }

    return true;
  };
}

/**
 * Setup standard filter event listeners for a table
 * @param {Object} options - { searchInput, filterSelects, renderTable, onFilterChange }
 */
export function setupTableFilters({ searchInput, filterSelects = [], renderTable, onFilterChange }) {
  let currentPage = 1;

  const resetPage = () => {
    currentPage = 1;
    if (onFilterChange) onFilterChange();
    renderTable();
  };

  if (searchInput) {
    searchInput.oninput = resetPage;
  }

  filterSelects.forEach((select) => {
    select.onchange = resetPage;
  });

  return { getCurrentPage: () => currentPage, setCurrentPage: (p) => { currentPage = p; } };
}

// adminLogout is exported and imported by modules that need it.
// Sidebar uses it directly via import; no global attachment needed.

/**
 * Generate a strong-ish temporary password.
 * Excludes look-alike characters; guarantees upper, lower, digit, symbol.
 * @returns {string} 16-character password
 */
export function generateTempPassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*";
  const all = upper + lower + digits + symbols;
  const rand = crypto.getRandomValues(new Uint8Array(32));
  const chars = [
    upper[rand[0] % upper.length],
    lower[rand[1] % lower.length],
    digits[rand[2] % digits.length],
    symbols[rand[3] % symbols.length],
  ];
  for (let i = 4; i < 16; i++) {
    chars.push(all[rand[i] % all.length]);
  }
  // Fisher-Yates shuffle so guaranteed character classes are not pinned to indices 0..3.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand[16 + i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

/**
 * Toggle a button's busy state while an async action runs.
 * @param {HTMLButtonElement} btn - Button to lock
 * @param {string} loadingText - Text shown while busy
 * @returns {Function} Restores the button's original text and enabled state
 */
export function setupButtonLoading(btn, loadingText = "Saving...") {
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.classList.add("is-loading");
  btn.textContent = loadingText;
  return () => {
    btn.disabled = false;
    btn.classList.remove("is-loading");
    btn.textContent = originalText;
  };
}

/**
 * Setup password toggle button (delegates to shared ui.setupPasswordToggle).
 * @param {HTMLInputElement} passwordInput - The password input element
 * @param {HTMLButtonElement} toggleBtn - The toggle button element
 */
export function setupPasswordToggle(passwordInput, toggleBtn) {
  return ui.setupPasswordToggle(passwordInput, toggleBtn);
}

// Modal accessibility is handled by ui.modal() - no duplicate needed here.
// ui.modal() already provides: focus trap, Escape key handling, ARIA attributes, focus restore.
