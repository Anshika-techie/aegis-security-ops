# Aegis Security Operations

A dark-themed security operations (SOC) application with a React/Vite frontend and a Flask/MongoDB API for authentication, request inspection, security events and dashboard statistics.

> Authentication, account roles, dashboard totals, detected attacks, blocked-request records, reports and account preferences use the Flask API. Intelligence-feed content remains illustrative until an external feed is configured.

---

## Contents

- [About the app](#about-the-app)
- [Roles and accounts](#roles-and-accounts)
- [Feature tour](#feature-tour)
- [Frontend specifications](#frontend-specifications)
  - [Tech stack](#tech-stack)
  - [Routing map](#routing-map)
  - [State and persistence](#state-and-persistence)
  - [Data layer](#data-layer)
  - [Design system](#design-system)
  - [Charts and visualization](#charts-and-visualization)
  - [CSV export](#csv-export)
  - [Responsive and accessibility](#responsive-and-accessibility)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Flask backend setup](#flask-backend-setup)
- [API endpoints](#api-endpoints)
- [Available scripts](#available-scripts)
- [Configuration](#configuration)
- [Known limitations](#known-limitations)

---

## About the app

Aegis models the working surface of a security operations team:

- **Overview** — request and attack totals, daily attack/block counts, severity mix and recent events from persisted API data.
- **Monitoring** — searchable/paginated security event, detected attack and blocked-request views.
- **Intelligence** — sample advisory/IOC fixture page plus API-backed attack analytics; unavailable telemetry is labelled.
- **Operations** — CSV reports from backend records, persisted account preferences and administrator-only account management.

The frontend authenticates against the Flask API. MongoDB Atlas is used when configured and reachable; tests use an isolated in-memory MongoDB substitute. A successful local API health check does not establish that a specific Atlas deployment is configured.

## Roles and accounts

Authentication is handled by the Flask API. An administrator and analyst are separate database accounts with role-based access:

| Role | Access |
| --- | --- |
| `admin` | Organisation monitoring, admin routes, user/role/status management, blocked-IP and audit APIs. |
| `analyst` | Standard dashboard, monitoring, reports, preferences and profile; cannot access admin-only routes/APIs. |

New registrations are assigned the `analyst` role by the backend and passwords are hashed. There are no built-in credentials. An operator can create the first administrator or promote an existing account with `python -m backend.manage_admin`; this command requires interactive confirmation and does not reset an existing password.

## Feature tour

- **Login / Register** — backend authentication; new accounts default to analyst.
- **Dashboard** (`/dashboard`) — persisted request and detection counts, charts and recent security events.
- **Security events** (`/events`) — sortable, searchable, paginated event log with severity/status badges, detail overlay and CSV export.
- **Detected attacks** (`/attacks`) — backend event counts, severity profile, most-targeted endpoint and blocked-event totals.
- **Blocked requests** (`/blocked`) — denied traffic with signature rule, blocking layer, reason and response code.
- **Threat intelligence** (`/intelligence`) — sample advisories and IOCs, explicitly labelled as fixtures.
- **Attack analytics** (`/analytics`) — backend traffic, blocked and category counts; unsupported metrics/geography are labelled unavailable.
- **Reports** (`/reports`) — on-demand CSV exports generated from backend data; email scheduling is not configured.
- **Settings** (`/settings`) — account preferences persisted through the API; detection toggles are preferences only and do not change runtime policy.
- **Profile** (`/profile`) — backend identity and editable profile fields; unsupported MFA/session controls are labelled.
- **Admin overview** (`/admin`, admin only) — organisation-wide operations view and user management; analysts are redirected to `/dashboard`.
- **Global shell** — collapsible sidebar with mobile scrim; topbar with date-range selector, global search (`/` shortcut) across pages and events, notification tray with unread counts, and an account menu; plus toast feedback.

## Frontend specifications

### Tech stack

| Concern | Choice |
| --- | --- |
| UI framework | React 18 (`react`, `react-dom`) |
| Build tool | Vite 5 with `@vitejs/plugin-react` |
| Routing | `react-router-dom` v6 (client-side `BrowserRouter`) |
| Charts | `recharts` for area/donut/radar; custom SVG for rings and sparklines |
| Maps | `d3-geo` + `topojson-client` with `world-atlas` geometry |
| Icons | `lucide-react` |
| Styling | Hand-written CSS (no CSS framework): design tokens + component styles |
| Fonts | Inter (UI) and IBM Plex Mono (identifiers), loaded from Google Fonts |
| Language | JavaScript (JSX, ESM) — no TypeScript |

No state library, CSS framework, component library, test runner or linter is included.

### Routing map

| Path | Component | Guard |
| --- | --- | --- |
| `/` | `Login` | Public |
| `/register` | `Register` | Public |
| `/dashboard` | `Dashboard` | Authenticated |
| `/events` | `Events` | Authenticated |
| `/attacks` | `Attacks` | Authenticated |
| `/blocked` | `Blocked` | Authenticated |
| `/intelligence` | `Intelligence` | Authenticated |
| `/analytics` | `Analytics` | Authenticated |
| `/reports` | `Reports` | Authenticated |
| `/settings` | `Settings` | Authenticated |
| `/profile` | `Profile` | Authenticated |
| `/admin` | `AdminOverview` | Authenticated **and** `admin` |
| `/admin/events`, `/admin/attacks`, `/admin/blocked`, `/admin/intelligence`, `/admin/analytics`, `/admin/reports`, `/admin/settings`, `/admin/users` | Reuses monitoring pages or renders user management | Authenticated **and** `admin` |
| `*` | `NotFound` | Public |

Authenticated routes render inside `AppLayout` (sidebar + topbar). `ProtectedRoute` redirects unauthenticated visitors to `/` and non-admins away from admin routes. Flask also enforces admin authorization on sensitive endpoints; the frontend guard is not the security boundary.

### State and persistence

A single React context (`AppContext`) owns authentication and shared UI state; pages consume it via `useApp()`. Admin and Analyst use distinct protected route trees, layouts, sidebars and dashboards. Shared monitoring pages adapt their descriptions to the active role; Admin-only management controls remain on protected routes and APIs.

- The JWT access token is held in browser `sessionStorage`; accounts, roles, profile, and account settings are stored by the backend in MongoDB.
- Existing user documents without a `role` are assigned `analyst` at startup; already assigned roles are not changed by this migration.
- Global date range (`24h` · `7d` · `30d` · `90d`, default `30d`) is shared by every page.
- Also in context: sidebar collapse state, mobile nav state, notification read state, toast queue (max 3, auto-dismiss after 4.2s), and per-session event review flags.
- Sidebar collapse and a few non-account UI preferences remain local to the browser. Account credentials are never stored in frontend local storage.

### Data layer

Dashboard statistics, events, attacks, blocked requests, threat-intelligence entries, saved report snapshots, user accounts, profiles, and account preferences are loaded from the Flask API and MongoDB. Global-search results and notifications are based on persisted security events. The report catalog describes available report templates; it is not presented as saved report history.

| Legacy fixture in `mock.js` | Size / values |
| --- | --- |
| Security events | 280 generated records across the full 90-day window |
| Blocked requests | 190 records |
| Attack families | 6 — SQLi, XSS, brute force, path traversal, abnormal rate, command injection |
| Severity levels | Critical, High, Medium, Low |
| Statuses | Detected, Blocked, Investigating, Resolved |
| Endpoints | 10 protected API/app routes |
| Origin countries | 20 with coordinates and weights |
| Time ranges | 24h, 7d, 30d, 90d |

Derived selectors scale aggregates per range: `getKpis`, `getAttackSeries`, `getTrafficSeries`, `getCategoryCounts`, `getSeverityDistribution`, `getGeoOrigins`, `getRecentEvents`, `getAttackSummary`, `getThreatOrigins`, `getAnalyticsMetrics`. Static content includes the posture radar, performance indicators, notifications, intelligence feed, IOCs, sessions, team members and report catalogue.

### Design system

- **Tokens** (`src/styles/tokens.css`): dark-only palette (`--bg: #10151b`, surfaces, borders, text tiers), semantic accents (teal `#55b9a6`, blue `#7199c7`, amber `#e5ae57`, red `#e47777`), radii, shadows, easing/duration, layout metrics (`--sidebar-w: 252px`, `--sidebar-w-collapsed: 78px`, `--topbar-h: 64px`, `--page-max: 1680px`).
- **Styles** (`src/styles/app.css`): layout shell, cards, tables, forms, overlays, toasts, badges and page-specific rules, including breakpoints and a collapsible/mobile sidebar.
- **Primitives** (`src/components/ui/Primitives.jsx`): `Button`, `Badge`, `SeverityBadge`, `StatusBadge`, `StatCard`, `PageHeader`, `ChartCard`, etc.
- **Overlays** (`src/components/ui/Overlays.jsx`): modals, drawers, toasts, confirmation surfaces.
- **DataTable** (`src/components/ui/DataTable.jsx`): shared sortable/searchable/paginated table used by monitoring pages.

### Charts and visualization

- `Charts.jsx` — `Ring` (SVG progress ring) and small chart helpers.
- `Viz.jsx` — `ThreatAreaChart`, `SeverityDonut`, `PostureRadar`, and related Recharts wrappers.
- `WorldMap.jsx` — d3-geo projection with world-atlas topojson, plotting weighted origin markers.
- `src/lib/colors.js` — central colour map for charts and severity (`COLORS`, `SEVERITY_COLORS`, `SERIES_COLORS`).

### CSV export

`src/lib/csv.js` serialises rows client-side and triggers a browser download (no server round-trip). The Reports, Security events and Blocked requests pages use it to produce audit-friendly CSV files.

### Responsive and accessibility

- Responsive layout: sidebar collapses to icons on desktop and becomes an off-canvas drawer with a scrim on mobile; grids reflow from multi-column to single column.
- Semantic landmarks, `aria-label`s on icon-only controls, `sr-only` labels for select inputs, keyboard handlers on custom interactive elements, and visible focus styling through the token palette.
- Motion uses short, consistent easing/duration tokens; no animation-only information.

## Project structure

```
.
├── backend/                   # Flask API, detectors, persistence and tests
└── frontend/
    ├── index.html              # HTML shell, fonts, meta, theme colour
    ├── vite.config.js          # React plugin, port 5173, host 0.0.0.0
    ├── package.json
    ├── public/
    │   └── favicon.svg
    └── src/
        ├── main.jsx            # React root; imports tokens + app styles
        ├── App.jsx             # Router and route guards
        ├── components/
        │   ├── ProtectedRoute.jsx
        │   ├── layout/         # AppLayout, Sidebar, Topbar
        │   └── ui/             # Primitives, Charts, Viz, DataTable, Overlays, WorldMap
        ├── context/AppContext.jsx   # Auth, session, prefs, notifications, toasts
        ├── data/mock.js        # Deterministic fixtures and selectors
        ├── lib/                # colors, csv, format, hooks
        ├── pages/              # 13 route components (incl. Login, Register, NotFound)
        └── styles/             # tokens.css, app.css
```

## Getting started

Requires **Node.js 18+** and npm.

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>, then sign in with an account registered in the backend or created/promoted by an administrator. New registrations receive the analyst role.

## Flask backend setup

Requires Python 3.10+ and MongoDB 6+ (local or hosted).

1. Create a virtual environment and install backend dependencies from the repository root:

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r backend\requirements.txt
   ```

2. Copy `backend\.env.example` to `backend\.env`, then set independent, randomly generated `SECRET_KEY` and `JWT_SECRET_KEY` values and your MongoDB connection URI. Do not commit `.env`.
3. Ensure MongoDB is reachable. The application creates the `users`, `security_events`, `security_audit_logs`, `login_attempts`, `blocked_ips`, and `request_metrics` collections and required indexes on startup. MongoDB database users should have only the permissions the service needs.
4. Start the API from the repository root:

   ```powershell
   python -m backend.app
   ```

   The development server listens on `http://127.0.0.1:5001`; `GET /api/health` reports API/database readiness. Use a production WSGI server and HTTPS for deployment.
5. In another terminal, start the frontend as described above. It connects to `http://127.0.0.1:5001/api` by default; set `VITE_API_BASE_URL` when the API is hosted elsewhere.

`CORS_ORIGINS` is a comma-separated allowlist. Configure trusted proxy networking separately; by default the backend uses the direct peer IP and does not trust forwarded-IP headers. Newly registered users are analysts. Run `python -m backend.manage_admin` interactively to bootstrap the first admin or promote an existing account.

The API health endpoint reports the backend's current database connection state. Do not commit `backend/.env`; its example file contains placeholders only.

### Detection and data handling

The middleware inspects URL paths, query parameters, JSON bodies, and URL-encoded form bodies. It intentionally does not parse arbitrary/binary or multipart uploads. Enabled SQLi, XSS, traversal, and command-injection rules reject matching requests with HTTP 403; enabled abnormal request-rate detection and active IP blocks return HTTP 429. SQL injection signatures are detected as suspicious input—the backend uses MongoDB and does not execute SQL. Detection rule settings persist in MongoDB and are read by the request-inspection middleware. Failed-login attempts are retained for 30 days, security events expire according to `SECURITY_EVENT_RETENTION_DAYS`, and IP blocks expire automatically. Security-event documents contain a reason and request metadata only, never request bodies, passwords, bearer tokens or authorization headers.

### API endpoints

All API responses are JSON. Protected endpoints require `Authorization: Bearer <access_token>`.

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API and MongoDB health check |
| `POST` | `/api/auth/register` | Public | Register an analyst (`name`, `email`, `password`) |
| `POST` | `/api/auth/login` | Public | Authenticate and return a JWT |
| `GET` | `/api/auth/me` | JWT | Return the authenticated user's public profile |
| `PATCH` | `/api/auth/me` | JWT | Update permitted profile fields |
| `GET`, `PUT` | `/api/auth/settings` | JWT | Read or persist account preferences |
| `GET` | `/api/security/events?range=30d&limit=100` | JWT | Paginated event history with matching total; supported ranges are `24h`, `7d`, `30d`, `90d` |
| `GET` | `/api/security/events?range=30d&action=blocked` | JWT | Paginated blocked event records |
| `GET` | `/api/security/events?q=term` | JWT | Search persisted event identifiers, types, sources, endpoints and reasons |
| `GET` | `/api/security/stats?range=30d` | JWT | MongoDB-derived inspection, attack, block, severity, daily and attack-family statistics |
| `GET` | `/api/intelligence` | JWT | Search available persistent intelligence entries; Analysts see active entries |
| `GET`, `POST`, `DELETE` | `/api/reports` | JWT | List, generate and delete saved report snapshots; Analysts can access their own |
| `GET` | `/api/admin/blocked-ips` | Admin JWT | List active temporary and administrator-managed IP blocks |
| `POST` | `/api/admin/blocked-ips` | Admin JWT | Block an IP address enforced by request middleware |
| `DELETE` | `/api/admin/blocked-ips/<ip>` | Admin JWT | Unblock an IP address |
| `GET` | `/api/admin/users?q=term&role=analyst&active=true` | Admin JWT | Search/filter accounts without password hashes |
| `PATCH` | `/api/admin/users/<id>/role` | Admin JWT | Change analyst/admin role with last-admin protections and audit logging |
| `PATCH` | `/api/admin/users/<id>/status` | Admin JWT | Activate/deactivate accounts with last-admin protections and audit logging |
| `GET` | `/api/admin/detection-rules` | Admin JWT | Read persisted detection-rule settings |
| `PATCH` | `/api/admin/detection-rules/<rule_id>` | Admin JWT | Update rule enablement, severity and supported thresholds |
| `GET`, `PUT` | `/api/admin/system-settings` | Admin JWT | Read/update supported global block-duration setting |
| `POST` | `/api/admin/intelligence` | Admin JWT | Create a persistent threat-intelligence entry |
| `PATCH`, `DELETE` | `/api/admin/intelligence/<id>` | Admin JWT | Update or deactivate an intelligence entry |
| `GET` | `/api/admin/audit-logs` | Admin JWT | List administrative user, rule, IP, settings, intelligence and report audit records |

Security-event records contain attack type, source IP, endpoint, method, timestamp, reason, severity, action and response status. Registration and login return generic validation/authentication errors; repeated failed login attempts trigger a configurable temporary IP block.

## Available scripts

Run from `frontend/`:

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite dev server on port 5173 (bound to `0.0.0.0`). |
| `npm run build` | Produce a production bundle in `frontend/dist/`. |
| `npm run preview` | Serve the built bundle locally. |

There is no `test` or `lint` script configured.

## Configuration

- **Dev server** — `vite.config.js` sets `port: 5173` and `host: '0.0.0.0'` (reachable from other devices on the network).
- **Frontend API** — `VITE_API_BASE_URL` optionally overrides the default `http://127.0.0.1:5001/api`.
- **Backend settings** — see `backend\.env.example` for MongoDB, secret, CORS, JWT and brute-force settings.
- **MongoDB connection failures** — startup logs report a safe failure category (DNS, network, TLS handshake, certificate verification, authentication, or server selection) without logging the connection URI. TLS certificate verification remains enabled. For Atlas TLS failures, confirm the cluster is active, the current public egress IP is allowed in Atlas Network Access, and VPN, antivirus, firewall, or other TLS inspection is not interrupting outbound MongoDB traffic.
- **Theme** — colours, spacing and typography come from `src/styles/tokens.css`; the browser theme colour is set in `index.html` (`#10151B`).
- **Threat intelligence** — entries are managed by Admins and stored in MongoDB; automatic external feed ingestion and live IOC correlation are not configured.

## Known limitations

- **Atlas connectivity depends on local configuration.** A valid URI, network access and Atlas IP allowlisting are required. No live Atlas persistence is claimed without a successful health check.
- **Detection limits.** The backend inspects supported request content and persists event metadata; it does not collect source geolocation, analyst accuracy outcomes, latency, or external IOC matches. Request-rate thresholds are applied per observed source IP and time window; proxy deployments must configure trusted client-IP handling separately.
- **Settings limits.** Account preferences and the supported global failed-login IP-block duration are persisted. Notification delivery, MFA, session listing/revocation, and additional runtime system settings are not implemented.
- **Forgot-password delivery is not implemented.** The login UI directs users to their workspace administrator.
- **Session-scoped review state.** "Reviewed" flags and notification read state are local to the session and reset on reload.
- **Frontend test/lint scripts are not configured.** Backend tests run with `python -m pytest backend\tests`.
- Report scheduling and email delivery are not configured; CSV exports are generated in the browser from fetched API data.
