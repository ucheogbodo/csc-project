//*** Full name: [your full name]
//*** Course title: [course title]
//*** Submission date: December 3, 2026
//*** Assignment number and purpose: Final Project - Express server for the e-sports tournament platform (reads from Google Cloud SQL)

const express = require("express");
const { pool } = require("./mysql");

const app = express();
const port = process.env.PORT || 3000;

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
})[char]);

// Each resource lists the columns a visitor can see and search by.
// The keys are the names shown to the user; the values are the real SQL expressions.
// Column names are only ever taken from these lists, never from user input.
const resources = {
    users: {
        from: "users",
        columns: {
            user_id: "user_id",
            username: "username",
            email: "email",
            role: "role"
        }
    },
    teams: {
        from: "teams t JOIN users u ON t.coach_id = u.user_id",
        columns: {
            team_id: "t.team_id",
            name: "t.name",
            coach: "u.username",
            max_roster_size: "t.max_roster_size"
        }
    },
    tournaments: {
        from: "tournaments tn JOIN users u ON tn.created_by = u.user_id",
        columns: {
            tournament_id: "tn.tournament_id",
            name: "tn.name",
            format: "tn.format",
            max_teams: "tn.max_teams",
            status: "tn.status",
            start_date: "tn.start_date",
            created_by: "u.username"
        }
    },
    matches: {
        from: "matches m " +
            "JOIN tournaments tn ON m.tournament_id = tn.tournament_id " +
            "LEFT JOIN teams t1 ON m.team1_id = t1.team_id " +
            "LEFT JOIN teams t2 ON m.team2_id = t2.team_id " +
            "LEFT JOIN teams w ON m.winner_id = w.team_id",
        columns: {
            match_id: "m.match_id",
            tournament: "tn.name",
            round_number: "m.round_number",
            team1: "t1.name",
            team2: "t2.name",
            score1: "m.score1",
            score2: "m.score2",
            winner: "w.name",
            status: "m.status"
        }
    }
};

const leaderboardSql =
    "SELECT t.name AS team, COUNT(m.match_id) AS wins " +
    "FROM teams t " +
    "LEFT JOIN matches m ON m.winner_id = t.team_id AND m.status = 'completed' " +
    "GROUP BY t.team_id, t.name " +
    "ORDER BY wins DESC, t.name";

// Sends rows back as JSON (default) or as an HTML table (?format=text).
function sendRows(res, format, title, rows) {
    if (format !== "text") return res.json(rows);

    const names = rows.length ? Object.keys(rows[0]) : [];
    const headings = names.map((name) => `<th>${escapeHtml(name.toUpperCase())}</th>`).join("");
    const body = rows.map((row) =>
        `<tr>${names.map((name) => `<td>${escapeHtml(row[name])}</td>`).join("")}</tr>`
    ).join("");

    return res.type("html").send(
        `<h1>${escapeHtml(title)}</h1><p>${rows.length} result(s)</p>` +
        `<table border="1"><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table>`
    );
}

function getFormat(req) {
    return typeof req.query.format === "string"
        ? req.query.format.toLowerCase()
        : "json";
}

function sendError(res, format) {
    return res.status(500).send(
        format === "text"
            ? "<h1>Unable to load data.</h1>"
            : { error: "Unable to load data." }
    );
}

app.get("/", (req, res) => {
    const links = Object.keys(resources).concat("leaderboard")
        .map((name) => `<li><a href="/${name}?format=text">/${name}</a></li>`)
        .join("");
    res.type("html").send(`<h1>E-Sports Tournament Platform</h1><ul>${links}</ul>`);
});

// /users, /teams, /tournaments, /matches
// Optional search: /teams?name=Phoenix%20Rising or /matches?status=completed
// Optional format: ?format=text for an HTML table, otherwise JSON
Object.entries(resources).forEach(([path, resource]) => {
    const names = Object.keys(resource.columns);
    const select = names.map((name) => `${resource.columns[name]} AS ${name}`).join(", ");

    app.get(`/${path}`, async (req, res) => {
        const format = getFormat(req);
        const column = names.find((name) => req.query[name] !== undefined);
        const value = column ? req.query[column] : undefined;

        if (column && (typeof value !== "string" || !value.trim())) {
            return res.status(400).send("Enter a search value.");
        }

        const sql = `SELECT ${select} FROM ${resource.from}` +
            (column ? ` WHERE ${resource.columns[column]} = ?` : "");

        try {
            const [rows] = await pool.execute(sql, column ? [value.trim()] : []);
            return sendRows(res, format, path, rows);
        } catch (err) {
            console.error("Database query failed:", err.message);
            return sendError(res, format);
        }
    });
});

// /leaderboard: completed matches won, per team
app.get("/leaderboard", async (req, res) => {
    const format = getFormat(req);
    try {
        const [rows] = await pool.execute(leaderboardSql);
        return sendRows(res, format, "leaderboard", rows);
    } catch (err) {
        console.error("Database query failed:", err.message);
        return sendError(res, format);
    }
});

app.listen(port, () => console.log(`Server listening at http://localhost:${port}`));