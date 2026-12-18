// ReceptionistSidebar component - shared sidebar for all Receptionist pages.
// Mirrors /admin/_sidebar.js and /manager/_sidebar.js so all three roles match.
import { api } from "/js/api.js";
import { ui } from "/js/ui.js";

const icon = (name, cls = "") =>
  `<svg${cls ? ` class="${cls}"` : ""} aria-hidden="true"><use href="/assets/icons.svg#i-${name}"></use></svg>`;

const SIDEBAR_HTML = `
<aside class="admin-sidebar">
  <div class="sidebar-header">
    <span class="sidebar-brand">
      ${icon("boat", "sidebar-logo")}
      <span class="sidebar-brand-text">Receptionist</span>
    </span>
  </div>
  <nav class="sidebar-menu" aria-label="Receptionist">
    <a href="/receptionist/dashboard.html" data-page="dashboard">${icon("dashboard")} Dashboard</a>
    <a href="/receptionist/register-guest.html" data-page="register-guest">${icon("users")} Register Guest</a>
    <a href="/receptionist/boarding.html" data-page="boarding">${icon("boat")} Boarding Station</a>
    <a href="/receptionist/manifests.html" data-page="manifests">${icon("manifests")} Trip Manifests</a>
    <a href="/receptionist/remittance.html" data-page="remittance">${icon("bookings")} Payments &amp; Remittance</a>
    <a href="/receptionist/booking-review.html" data-page="booking-review">${icon("routes")} Booking Review</a>
    <a href="/receptionist/profile.html" data-page="profile">${icon("users")} Profile</a>
    <button type="button" class="sidebar-logout" id="logoutBtn">${icon("logout")} Logout</button>
  </nav>
</aside>`;

export const ReceptionistSidebar = {
  mount({ activePage } = {}) {
    const container = document.getElementById("sidebarContainer");
    if (!container) return;
    if (!container.querySelector(".admin-sidebar")) {
      container.innerHTML = SIDEBAR_HTML;
    }
    this.init({ activePage });
  },

  init({ activePage }) {
    const activeLink = document.querySelector(
      `.sidebar-menu a[data-page="${activePage}"]`,
    );
    if (activeLink) {
      activeLink.classList.add("active");
      activeLink.setAttribute("aria-current", "page");
    }

    // Drawer toggle for narrow windows (the CSS hides the sidebar below 992px).
    this.initDrawer();

    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) {
      logoutBtn.onclick = async () => {
        if (logoutBtn.disabled) return;
        logoutBtn.disabled = true;
        try {
          await api.auth.logout();
          window.location.href = "/login.html";
        } catch (err) {
          logoutBtn.disabled = false;
          ui.showToast(err?.message || "Logout failed. Please try again.", "error");
        }
      };
    }
  },

  initDrawer() {
    if (document.querySelector(".sidebar-toggle")) return;
    const header = document.querySelector(".admin-header");
    const sidebar = document.querySelector(".admin-sidebar");
    if (!header || !sidebar) return;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "sidebar-toggle";
    toggle.setAttribute("aria-label", "Open navigation menu");
    toggle.setAttribute("aria-expanded", "false");
    toggle.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`;
    header.prepend(toggle);

    const backdrop = document.createElement("div");
    backdrop.className = "sidebar-backdrop";
    document.body.appendChild(backdrop);

    const setOpen = (open) => {
      sidebar.classList.toggle("open", open);
      backdrop.classList.toggle("open", open);
      document.body.classList.toggle("sidebar-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    };

    toggle.onclick = () => setOpen(!sidebar.classList.contains("open"));
    backdrop.onclick = () => setOpen(false);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && sidebar.classList.contains("open")) setOpen(false);
    });
    sidebar.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setOpen(false));
    });
  },
};
