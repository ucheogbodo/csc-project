# E-Sports Tournament Platform

A 3-tier web application for managing e-sports teams, tournaments, and match brackets. Built for the DBMS Final Project (Fall 2026).

| Tier | Technology |
|---|---|
| Presentation | React 18 with Vite and React Router |
| Logic | Node.js and Express |
| Data | MySQL 8 (MySQL Server, managed with MySQL Workbench) |

## Features

- Four user roles: player, coach, moderator, admin
- Teams run by a coach, with player applications and roster approval
- Tournaments with team registration, seeding, and approval
- Match brackets, where each match points to the next match its winner advances to
- Leaderboard of completed-match wins per team
- Audit log of key actions (admin view)

## Project Structure

```
csc-project/
├── README.md
├── .gitignore
├── db/
│   ├── schema.sql              # creates the 7 tables
│   ├── seed.sql                # sample users, teams, tournaments, matches
│   └── ESports_Platform.mwb    # MySQL Workbench model (ER diagram)
├── server/
│   ├── package.json
│   ├── mysql.js                # MySQL connection pool
│   ├── server.js               # Express app
│   └── .env.example            # template for environment variables
└── client/
    ├── package.json
    ├── vite.config.js          # dev server on port 5173, proxies /api to port 3000
    ├── index.html
    └── src/                    # React pages: auth, teams, tournaments, admin, shared
```

## Database

The schema has 7 tables. The ER diagram is in `db/ESports_Platform.mwb`; open it in MySQL Workbench.

| Table | Purpose |
|---|---|
| `users` | All accounts, with a `role` column |
| `teams` | A team and the coach who runs it |
| `team_members` | Links users to teams, with application status and starter or substitute role |
| `tournaments` | A tournament, its format, and its capacity |
| `tournament_teams` | Links teams to tournaments, with approval status and seed |
| `matches` | Both teams, scores, the winner, and `next_match_id` for bracket progression |
| `audit_log` | Who did what, and when |

## Getting Started

### Prerequisites

- Node.js 18 or newer
- MySQL Server 8 and MySQL Workbench (both come with the MySQL Installer for Windows)

### 1. Clone the repository

```bash
git clone https://github.com/ucheogbodo/csc-project.git
cd csc-project
```

### 2. Create the database

In MySQL Workbench, connect to your local instance and run:

This step is also Optional
```sql
CREATE DATABASE esports_platform;

CREATE USER 'esports_app'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL PRIVILEGES ON esports_platform.* TO 'esports_app'@'localhost';

USE esports_platform;
```

Then open `db/schema.sql` and run it, followed by `db/seed.sql`. Run both with `esports_platform` selected as the active database, on empty tables, schema first and seed second. Check the result with `SHOW TABLES;`, which should list 7 tables.

### 3. Configure environment variables

Create a file named `.env` inside `server/` (it is git-ignored):

```
DB_USER=esports_app
DB_PASSWORD=your-password-here
DB_NAME=esports_platform
DB_HOST=127.0.0.1
DB_PORT=3306
PORT=3000
```

Never commit `.env`.

### 4. Run the server

```bash
cd server
npm install
node mysql.js     # tests the database connection
npm start         # starts the Express server on http://localhost:3000
```

Pages the server currently provides (add `?format=text` for an HTML table instead of JSON):

| Route | Returns | Example |
|---|---|---|
| `/` | Links to the pages below | |
| `/users` | Users (no password hashes) | `/users?role=coach` |
| `/teams` | Teams with their coach | `/teams?name=Phoenix%20Rising` |
| `/tournaments` | Tournaments with their creator | `/tournaments?status=open` |
| `/matches` | Matches with team and winner names | `/matches?status=completed` |
| `/leaderboard` | Completed-match wins per team | |

### 5. Run the React client

In a second terminal:

```bash
cd client
npm install
npm run dev       # opens on http://localhost:5173
```

The client sends its requests to `/api/...`, and Vite forwards them to the Express server on port 3000. The client needs the server's `/api` routes (listed under Project Status) before its pages can load data.

### Sample accounts

Every seeded user has the password `Password123!`.

| Username | Role |
|---|---|
| `admin` | admin |
| `mod_alex` | moderator |
| `coach_maria` | coach |
| `blaze` | player |

## Team

| Member | Area |
|---|---|
| Uche Ogbodo | Database Management & DevOps |
| Vova Siedykh | Team Lead & Frontend |
| Daniel Jackson | Server Manager |

Each member's percentage of the work and specific tasks are listed in `ranking.html` (to be added).

## Project Status

| Item | Status |
|---|---|
| Database schema and sample data (`db/`) | Done |
| MySQL Workbench model and ER diagram | Done |
| Database connection (`mysql.js`) | Done |
| Read-only Express pages (users, teams, tournaments, matches, leaderboard) | Done |
| React client pages (login, teams, tournaments, bracket, admin) | Written, not yet connected to the server |
| Express `/api` routes: login, register, teams, tournaments, matches, admin | To do |
| Login with sessions (`express-session`) | To do |
| Server-side validation of form input | To do |
| `ranking.html` and final report | To do |
