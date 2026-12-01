# Clutch Arena: E-Sports Tournament Platform

DBMS final project (Fall 2026). This is a 3-tier web app where players join teams, coaches run rosters and enter tournaments, moderators run single-elimination brackets, and admins manage users and review an audit log.

## Architecture

```
┌────────────────────┐   JSON over HTTP    ┌─────────────────────┐   SQL (mysql2)   ┌──────────────────────┐
│ React 18 + Vite    │  ───────────────▶  │ Node.js + Express 5 │  ─────────────▶ │ MySQL 8 (local)      │
│ client2/ :5173     │  session cookie    │ server/ :3000       │  localhost:3306  │ Windows service      │
│ (presentation)     │  ◀───────────────  │ (logic)             │  ◀─────────────  │ "MySQL80" (data)     │
└────────────────────┘                    └─────────────────────┘                  └──────────────────────┘
```

| Tier | Technology | Folder |
|---|---|---|
| Presentation | React 18, React Router, Vite, plain CSS | `client2/` |
| Logic | Node.js 18+, Express 5, express-session, zod, bcrypt | `server/` |
| Data | MySQL 8 (local) | `db/` |

- The browser never talks to the database. React calls `/api/...`. In development, Vite's dev server forwards `/api` to Express on port 3000, so the browser sees a single origin.
- **Sessions** are stored server-side in the MySQL `sessions` table (`express-mysql-session`, using the app's own connection pool). The browser only holds an `httpOnly`, `sameSite=lax` cookie (marked `secure` in production).
- **Every query is parameterized** (`?` placeholders), and the app's pool has `multipleStatements` off. Multi-step writes run in transactions with row locks (`SELECT … FOR UPDATE`).
- **Authorization is enforced on the server.** `requireLogin` reloads the user's role from the database on every request, and `requireRole(...)` checks it. Ownership checks (for example, "is this your team?") live in the route handlers.

```
csc-project/
├── README.md
├── .gitignore
├── db/
│   ├── ER-Diagram.mmd     Mermaid ER diagram
│   ├── schema.sql         DROP + CREATE TABLE
│   └── seed.sql           sample data
├── server/
│   ├── server.js          app setup (helmet, CORS, sessions) + /auth, /users, /audit routes
│   ├── lib.js             errors, zod validation, requireLogin/requireRole, logAction, error handler
│   ├── mysql.js           connection pool, withTransaction(), `node mysql.js` connection test
│   ├── teams.js           /teams routes (rosters, applications)
│   ├── tournaments.js     /tournaments + /matches routes, bracket generation and advancement
│   ├── setup-db.js        npm run db:setup / db:reset
│   ├── test.js            unit tests (no DB needed)
│   └── .env.example
└── client2/
    ├── index.html
    ├── vite.config.js     dev server; forwards /api → :3000
    └── src/
        ├── main.jsx       entry: routes, nav, role-protected routes, dashboard
        ├── shared.jsx     api wrapper, auth context, validation rules, form hooks, UI helpers
        ├── auth.jsx       Login, Register
        ├── teams.jsx      Teams, TeamDetail, TeamForm
        ├── tournaments.jsx Tournaments, TournamentDetail, TournamentForm, Bracket
        ├── admin.jsx      Users & roles, Audit log
        └── styles.css
```

## Setup (Windows, local MySQL)

### 1. Prerequisites

- **Node.js 18.11 or newer** (20+ recommended). Check with `node --version`.
- **MySQL Community Server 8.x** from the MySQL website (the "MySQL Installer for Windows"). During install:
  - include **MySQL Server**, plus **MySQL Workbench** and/or the `mysql` command-line client;
  - choose a **root password** and remember it (setup needs it once);
  - keep the Windows service name **MySQL80** and set it to **start automatically** (Services → MySQL80 → Startup type: Automatic).

### 2. Install the dependencies

```powershell
cd server
npm install
cd ..\client2
npm install
```

### 3. Create `server/.env`

Copy `server/.env.example` to `server/.env`, then fill it in:

```ini
DB_HOST=localhost
DB_PORT=3306
DB_NAME=esports_platform
DB_USER=esports_app
DB_PASSWORD=<pick a password for the app's MySQL account>
DB_ADMIN_USER=root
DB_ADMIN_PASSWORD=<your MySQL root password, or leave empty to be asked>
SESSION_SECRET=<long random string>
PORT=3000
CLIENT_ORIGIN=http://localhost:5173
```

To generate a session secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

`.env` is git-ignored. Never commit it.

### 4. Create the database: `npm run db:setup`

```powershell
cd server
npm run db:setup
```

Using the admin (root) account, this:
1. creates the database `esports_platform` (utf8mb4) if it doesn't exist;
2. creates the MySQL user `esports_app@localhost` with `DB_PASSWORD` if it doesn't exist, and grants it privileges on `esports_platform.*` only;
3. runs `db/schema.sql` and then `db/seed.sql`, **only if the tables don't exist yet**. Otherwise it skips them and leaves your data alone;
4. prints the row count of every table and checks that `esports_app` can log in.

It is safe to run again at any time.

**Start over with fresh sample data:** `npm run db:reset`. This **drops** `esports_platform` and runs the full setup again. It asks you to type `yes`, and it refuses to run unless `DB_HOST` is `localhost` or `127.0.0.1`.

Prefer MySQL Workbench? You can instead create the database and user yourself, then open `db/schema.sql` and `db/seed.sql` and run them in that order.

### 5. Test the connection and run the app

```powershell
cd server
node mysql.js        # should print: ✔ Connected. MySQL 8.x, database "esports_platform".
npm start            # API on http://localhost:3000 (check http://localhost:3000/api/health)
```

In a second terminal:

```powershell
cd client2
npm run dev          # open http://localhost:5173
```

Use `npm run dev` in `server/` instead of `npm start` to auto-reload the API when you change code.

### Troubleshooting

| Error | Meaning | Fix |
|---|---|---|
| `ECONNREFUSED` | No MySQL server on that host and port | Start the service: Services (`services.msc`) → **MySQL80** → Start, or `net start MySQL80` in an Administrator terminal. Check that `DB_PORT` matches. If `localhost` fails, try `DB_HOST=127.0.0.1`. |
| `ER_ACCESS_DENIED_ERROR` | Wrong user or password | Check `DB_USER` / `DB_PASSWORD`. During `db:setup` it means the **root** password (`DB_ADMIN_PASSWORD`) is wrong. If `esports_app` already existed with another password, as root run `ALTER USER 'esports_app'@'localhost' IDENTIFIED BY '<DB_PASSWORD>';` |
| `ER_BAD_DB_ERROR` | The database `esports_platform` doesn't exist | Run `npm run db:setup`, or fix `DB_NAME`. |

### Scripts

| Folder | Script | What it does |
|---|---|---|
| server | `npm start` | Run the API with node |
| server | `npm run dev` | Run the API with Node's built-in `--watch` (auto-restart on save) |
| server | `npm run db:setup` | Create the database, app user, tables and sample data (never overwrites existing tables) |
| server | `npm run db:reset` | Drop and rebuild the database (asks for `yes`, local only) |
| server | `npm run db:test` | Test the database connection (same as `node mysql.js`) |
| server | `npm test` | Unit tests for the bracket logic and the setup script (no DB needed) |
| client2 | `npm run dev` | Vite dev server on :5173 |
| client2 | `npm run build` | Production build into `client2/dist` |

## Demo accounts

All seeded accounts use the password **`Password123!`**. You can log in with the username or the email address.

| Username | Role | Notes |
|---|---|---|
| `admin` | admin | Users and roles, audit log, everything else |
| `mod_alex` | moderator | Created all three tournaments |
| `coach_maria` | coach | Phoenix Rising and Void Runners (has a pending applicant: `rookie1`) |
| `coach_james` | coach | Shadow Wolves (has a pending applicant: `rookie2`) |
| `coach_priya`, `coach_leo` | coach | Iron Titans, Neon Knights |
| `blaze`, `nova`, … | player | Already on teams |
| `rookie1`, `rookie2` | player | Have pending applications |
| `rookie3` | player | Free agent, can apply anywhere |

Seeded tournaments:
- **Fall Classic** is *completed*, so you can view a finished bracket and champion.
- **Winter Showdown** is *in progress*, with one semifinal still to play. Log in as `mod_alex` and enter its result, then the final.
- **Spring Open** is *open*: 1 approved team and 3 pending. Approve them as `mod_alex`, optionally set seeds, then generate the bracket. With 4 teams there are no byes. Reject one first to see byes in action.

## API

All endpoints are JSON and prefixed with `/api`. Unless noted, an endpoint requires login. Admins pass every role check.

| Method | Path | Who | Description |
|---|---|---|---|
| POST | `/auth/register` | public | Create a `player` or `coach` account and log in |
| POST | `/auth/login` | public | Log in (rate-limited: 10 failed attempts per 15 min per IP) |
| POST | `/auth/logout` | any | End the session |
| GET | `/auth/me` | public | `{ user }`, or `{ user: null }` when logged out |
| GET | `/users` | admin | List users (`?search=&role=&page=&pageSize=`) |
| GET | `/users/:id` | self / admin | Profile, team memberships and applications, coached teams |
| PATCH | `/users/:id/role` | admin | `{ role }` (cannot change your own) |
| GET | `/teams` | any | List teams (`?search=&mine=1`) |
| POST | `/teams` | coach | `{ name, maxRosterSize }` |
| GET | `/teams/:id` | any | Detail, roster, your membership, tournaments |
| PATCH | `/teams/:id` | owner coach | `{ name?, maxRosterSize? }` |
| DELETE | `/teams/:id` | owner coach | Blocked (409) if the team has played matches |
| GET | `/teams/:id/members` | any | Roster (pending and rejected visible to the owner only) |
| POST | `/teams/:id/apply` | player / coach | Apply to join |
| DELETE | `/teams/:id/apply` | applicant | Withdraw an application, or leave the team |
| PATCH | `/teams/:id/members/:userId` | owner coach | `{ status: accepted \| rejected }` |
| PATCH | `/teams/:id/members/:userId/role` | owner coach | `{ memberRole: starter \| substitute }` |
| DELETE | `/teams/:id/members/:userId` | owner coach | Remove a member |
| GET | `/tournaments` | any | List (`?status=open\|in_progress\|completed`) |
| POST | `/tournaments` | moderator | `{ name, startDate, maxTeams }` |
| GET | `/tournaments/:id` | any | Detail, registrations, your eligible teams |
| PATCH | `/tournaments/:id` | moderator | Edit while open |
| DELETE | `/tournaments/:id` | moderator | Delete the tournament and its matches |
| GET | `/tournaments/:id/teams` | any | Registrations |
| POST | `/tournaments/:id/teams` | coach (own team) | `{ teamId }`, only while open |
| DELETE | `/tournaments/:id/teams/:teamId` | owner coach / moderator | Withdraw while open |
| PATCH | `/tournaments/:id/teams/:teamId` | moderator | `{ status: approved \| rejected }` |
| PUT | `/tournaments/:id/seeds` | moderator | `{ seeds: [{ teamId, seed \| null }] }` |
| GET | `/tournaments/:id/bracket` | any | Matches grouped by round |
| POST | `/tournaments/:id/bracket/generate` | moderator | Build a single-elimination bracket |
| PATCH | `/matches/:id/result` | moderator | `{ score1, score2 }` (0–99, no ties) |
| GET | `/audit` | admin | `?page&pageSize&action&user&entityType&from&to` |
| GET | `/health` | public | Database connectivity check |

**Errors** always look like `{ "error": "message", "fields"?: { "field": "message" } }`.

| Status | Meaning |
|---|---|
| 400 | Validation failed (with `fields`) |
| 401 | Not logged in |
| 403 | Wrong role, or not your resource |
| 404 | Not found |
| 409 | Duplicate or rule conflict (roster full, already applied, tournament full, …) |
| 429 | Too many login attempts |
| 503 | Database unreachable |
| 500 | Generic error. Stack traces and SQL are never sent to the client. |

## Business rules (where they live)

| Rule | Enforced in |
|---|---|
| Roster never exceeds `max_roster_size` | `PATCH /teams/:id/members/:userId` locks the team row, then counts accepted members |
| A user is accepted on at most one team | Same transaction. Accepting a player also auto-rejects their other pending applications. |
| Approved teams ≤ `max_teams` | `PATCH /tournaments/:id/teams/:teamId` locks the tournament row |
| Registration only while `open` | Register, withdraw, approve and seed endpoints |
| Coaches manage only their own teams | `assertCanManage` in `teams.js`, ownership check in tournament registration |
| Every key action is audited | `logAction()` is called inside the same transaction as the change |

## How the bracket works

**Generation** (`POST /tournaments/:id/bracket/generate`, `tournaments.js`, one transaction):
1. Take the approved teams in seed order. Seeded teams come first, then unseeded teams by id.
2. Pad up to the next power of two with **byes**. For example, 5 teams become 8 slots with 3 byes.
3. Place teams using standard seeding (`1 v 8, 4 v 5, 2 v 7, 3 v 6`), so byes go to the top seeds and seeds 1 and 2 can only meet in the final.
4. Insert matches **from the final backwards**, so each match's `next_match_id` already exists when it is inserted. Within a round, matches are inserted top to bottom.
5. Bye matches are stored as already `completed`, and their team is placed straight into round 2.
6. The tournament becomes `in_progress`.

**Advancement** (`PATCH /matches/:id/result`, one transaction):
1. Lock the tournament row, then the match. Validate the match: both teams present, not already played, no tie.
2. Save the scores, `winner_id` and `status = 'completed'`.
3. If there is a `next_match_id`, the winner goes into **team1** if this match has the lower `match_id` of the two matches that feed it, and into **team2** otherwise. This works because generation inserts each round top to bottom, so lower ids are higher in the bracket. The seed data follows the same rule.
4. If there is no next match, this was the final, so the tournament is marked `completed`.

`npm test` checks this logic, including simulated full tournaments for every size from 2 to 64 teams (correct number of matches and byes, every team placed once, every match playable, seed 1 wins when favorites always win).

## Notes and assumptions

- Only **single elimination** is implemented. The schema's `double_elimination` and `round_robin` values are kept, but the API only creates single-elimination tournaments.
- Results cannot be edited after they are entered. Correcting a result would require un-advancing the winner.
- The schema changes compared to the original are: `audit_log` gained `entity_type`, `entity_id` and `details JSON`; a `sessions` table was added; `max_teams` is capped at 64; and some indexes were added.
- Browsing teams and tournaments requires an account. All roles can browse.
