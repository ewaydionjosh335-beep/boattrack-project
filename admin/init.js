// Admin Shared Initialization Module
// Eliminates duplicate boilerplate across all 10 admin pages

import { seedDatabase } from "/js/seed.js";
import { auth } from "/js/auth.js";
import { AdminSidebar } from "/admin/_sidebar.js";
import { refreshSosBadge } from "/js/utils/sosBadge.js";
import { startSosMonitor } from "/js/utils/sosMonitor.js";

/**
 * Initialize an admin page with shared boilerplate
 * @param {Object} options - Configuration options
 * @param {string} options.activePage - The active page identifier for sidebar highlighting
 * @param {Function} [options.onReady] - Optional callback after initialization completes, receives session
 * @returns {Promise<Object>} The authenticated session
 */
export async function initAdminPage({ activePage, onReady }) {
  // Seed database
  await seedDatabase();

  // Require admin authentication
  const session = await auth.requireAuth(["administrator"]);
  if (!session) {
    throw new Error("Unauthorized");
  }

  // Mount shared sidebar
  AdminSidebar.mount({
    activePage,
    userName: session.full_name || "Administrator",
  });

  // Start live SOS monitor (badge + audible alarm + global banner on non-SOS pages)
  startSosMonitor({
    role: "administrator",
    showBanner: activePage !== "sos-alerts",
  });

  // Refresh SOS badge immediately
  await refreshSosBadge();

  // Call optional ready callback
  if (onReady) {
    await onReady(session);
  }

  return session;
}