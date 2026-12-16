# BoatTrack

A community bangka schedule, ticketing, and safety tracking web application for motorized passenger boats operating out of **Binangonan, Rizal** across Laguna de Bay and Talim Island terminals.

## Roles

- **Administrator** — Manages user accounts, vessel and crew verification, routes, fares, terminals, passenger manifests, bookings, and SOS alerts.
- **Port Manager** — Oversees port operations, schedules and holds/releases trips, approves departures, monitors weather and maritime risk assessments, and tracks payments.
- **Receptionist** — Registers walk-in guests, issues QR codes, handles boarding and ticketing, reviews private bookings, and reconciles daily remittances and manifests.
- **Boat Owner** — Registers vessels with supporting documents, manages fleet records, and monitors assigned crew and notifications.
- **Boat Operator** — Manages assigned boats, reviews crew applications, logs crew attendance, and tracks trip schedules.
- **Crew** — Views assigned trips, manages passenger and cargo manifests with weight-load checks, completes pre-departure and post-arrival safety inspections, and triggers SOS alerts.
- **Passenger** — Browses live schedules, books passenger and cargo trips, completes payments, views e-tickets and personal QR codes, receives trip notifications, and can send SOS alerts on active voyages.

## Running Locally

Requires [Node.js](https://nodejs.org/) (v18+).

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5500/login.html` in your browser. The server runs on port `5500` by default (configurable via the `PORT` environment variable) and persists state locally to `data/state.json`.

## Folder Structure

```text
.
├── index.html          # Public landing page and live schedule board
├── login.html          # Authentication and passenger registration
├── server.mjs          # Local Node HTTP server and /api/state store
├── account/            # Shared account settings (password management)
├── admin/              # Administrator portal pages and map/shared helpers
├── assets/             # SVG icon sprite and static assets
├── crew/               # Crew portal (trips, manifests, inspections, SOS)
├── css/                # Design tokens, base styles, layout, and components
├── js/                 # Data layer, auth, UI helpers, services, and Leaflet
├── manager/            # Port Manager portal (schedules, risk, weather, approvals)
├── operator/           # Boat Operator portal (boats, crew, attendance, trips)
├── owner/              # Boat Owner portal (fleet registration and details)
├── passenger/          # Passenger portal (schedules, booking, e-ticket, QR, SOS)
├── receptionist/       # Receptionist portal (boarding, review, manifests, remittance)
├── roles/              # Fallback role view
├── scripts/            # Maintenance and verification utilities
└── tests/              # Automated end-to-end and responsive test suite
```
