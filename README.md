# E-Sports Tournament Platform

A 3-tier web application for managing e-sports teams, tournaments, and match brackets. Built for the DBMS Final Project (Fall 2026).

| Tier | Technology |
|---|---|
| Presentation | React web client (planned) |
| Logic | Node.js and Express |
| Data | MySQL 8 on Google Cloud SQL |

## Features

- Four user roles: player, coach, moderator, admin
- Teams run by a coach, with player applications and roster approval
- Tournaments with team registration and approval
- Match brackets, where each match points to the next match its winner advances to
- Audit log of key actions

## Project Structure

```
csc-project/
├── README.md
├── .gitignore
├── db/
│   └── ER-Diagram.mmd     # ER diagram (Mermaid)
├── server/
│   ├── package.json
│   ├── mysql.js           # MySQL connection pool (Cloud SQL)
│   ├── server.js          # Express app
│   └── .env.example       # template for environment variables
└── client/                # React app (planned)
```

## Database

The schema has 7 tables. The full diagram is in `db/ER-Diagram.mmd` (paste it into [mermaid.live](https://mermaid.live) to view it).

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
- A Google Cloud SQL (MySQL 8) instance with a database named `esports_platform`
- The [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/mysql/sql-proxy)

### 1. Clone and install

```bash
git clone https://github.com/ucheogbodo/csc-project.git
cd csc-project/server
npm install
```

### 2. Configure environment variables

Create a file named `.env` inside `server/` (it is git-ignored) using `.env.example` as a template:

```
DB_USER=esports_app
DB_PASSWORD=your-password-here
DB_NAME=esports_platform
DB_HOST=127.0.0.1
DB_PORT=3306
```

Never commit `.env`. Share the database password with teammates privately.

### 3. Start the Cloud SQL Auth Proxy

In a separate terminal:

```bash
cloud-sql-proxy YOUR_PROJECT:REGION:INSTANCE
```

The proxy listens on `127.0.0.1:3306`.

### 4. Create the tables and load sample data

Run the schema, then the seed data, in Cloud SQL Studio (or the `mysql` client through the proxy). Run them on an empty database, in this order: schema first, seed second.

### 5. Run the server

```bash
cd server
node mysql.js     # tests the database connection
npm start         # starts the Express server
```

## Team

| Member | Area |
|---|---|
| Uche Ogbodo | Database Management & DevOps |
| Vova Siedykh | Team Lead & Frontend |
| Daniel Jackson | Server Management & Presenter |

Each member's percentage of the work and specific tasks are listed in `ranking.html` (to be added).

## Project Status

| Item | Status |
|---|---|
| ER diagram | Done |
| Cloud SQL database | Configured |
| Schema and seed SQL in `db/` | To add |
| Database connection (`mysql.js`) | In progress |
| Express routes and validation | To do |
| Login with sessions | To do |
| React client | To do |
| `ranking.html` and final report | To do |

## Course Information

DB Final Project, due and presented Thursday, December 3, 2026.
