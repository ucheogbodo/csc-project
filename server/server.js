//*** Daniel Jackson
//*** Database Management Systems
//*** December 3, 2026
//*** Final Project: E-Sports Tournament Platform (server tier).
//***   server.js is the Express web server: it receives requests from the browser,
//***   runs the SQL against MySQL, and sends the results back.

/**
 * 3-tier layout:
 *   Browser (React client) --HTTP--> Express (this app) --SQL--> MySQL
 *
 * This file sets up the app (sessions, JSON parsing, CORS) and holds the
 * small route groups /api/auth, /api/users and /api/audit.
 * Teams are in teams.js; tournaments, brackets and matches are in tournaments.js.
 *
 * Start: npm start
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const session = require("express-session");

const { pool, withTransaction, testConnection } = require("./mysql");
const { z, HttpError, badRequest, forbidden, notFound, validate, idParams, pagination, ROLES, requireLogin, requireRole, logAction, errorHandler } = require("./lib");

const isProduction = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT || 3000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000; // 8 hours

if (!process.env.SESSION_SECRET) {
    if (isProduction) throw new Error("SESSION_SECRET must be set in production");
    console.warn("[warn] SESSION_SECRET is not set; using an insecure development secret.");
}

// ---- App setup -----------------------------------------------------------------
const app = express();
if (isProduction) app.set("trust proxy", 1); // behind an HTTPS reverse proxy
app.use(cors({ origin: CLIENT_ORIGIN, credentials: true })); // only our React client, with cookies
app.use(express.json({ limit: "100kb" }));                   // JSON request bodies
app.use(express.urlencoded({ extended: false }));            // plain HTML form posts too

// Server-side sessions (express-session): the browser only holds a session id
// cookie; the logged-in user id and role are kept on the server. Sessions are
// kept in memory, so restarting the server logs everyone out.
app.use(
    session({
        name: "esports.sid",
        secret: process.env.SESSION_SECRET || "dev-only-insecure-secret",
        resave: false,
        saveUninitialized: false,
        rolling: true,
        cookie: { httpOnly: true, sameSite: "lax", secure: isProduction, maxAge: SESSION_MAX_AGE }
    })
);

// ---- /api/auth -------------------------------------------------------------------
const auth = express.Router();
const BCRYPT_ROUNDS = 10;
// Compared against when a username doesn't exist, so timing doesn't reveal it.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), BCRYPT_ROUNDS);

const registerSchema = z.object({
    username: z.string({ error: "Username is required" }).trim()
        .min(3, "Username must be at least 3 characters").max(30, "Username must be at most 30 characters")
        .regex(/^[A-Za-z0-9_]+$/, "Use only letters, numbers and underscores"),
    email: z.string({ error: "Email is required" }).trim().toLowerCase().max(255).pipe(z.email("Invalid email address")),
    password: z.string({ error: "Password is required" })
        .min(8, "Password must be at least 8 characters").max(72, "Password must be at most 72 characters")
        .regex(/[A-Za-z]/, "Password must contain a letter").regex(/[0-9]/, "Password must contain a number"),
    // Public sign-up creates players or coaches only; admins grant staff roles.
    role: z.enum(["player", "coach"], { error: "Role must be player or coach" }).default("player")
});
const loginSchema = z.object({
    username: z.string({ error: "Username is required" }).trim().min(1, "Username is required").max(255),
    password: z.string({ error: "Password is required" }).min(1, "Password is required").max(200)
});

/** New session ID on login (prevents session fixation), then store the user. */
function startSession(req, user) {
    return new Promise((resolve, reject) =>
        req.session.regenerate((err) => {
            if (err) return reject(err);
            req.session.userId = user.id;
            req.session.role = user.role;
            req.session.save((e) => (e ? reject(e) : resolve()));
        })
    );
}

auth.post("/register", validate({ body: registerSchema }), async (req, res) => {
    const { username, email, password, role } = req.body;
    const [taken] = await pool.execute("SELECT username, email FROM users WHERE username = ? OR email = ?", [username, email]);
    if (taken.length) {
        const fields = {};
        if (taken.some((u) => u.username.toLowerCase() === username.toLowerCase())) fields.username = "Username is taken";
        if (taken.some((u) => u.email.toLowerCase() === email)) fields.email = "Email is already registered";
        throw new HttpError(409, "Account already exists", fields);
    }
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const [result] = await pool.execute("INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)", [username, email, hash, role]);
    const user = { id: result.insertId, username, email, role };
    await logAction(user.id, "auth.register", "user", user.id, { role });
    await startSession(req, user);
    res.status(201).json({ user });
});

auth.post("/login", validate({ body: loginSchema }), async (req, res) => {
    const { username, password } = req.body; // username or email
    const [[row]] = await pool.execute(
        "SELECT user_id AS id, username, email, role, password_hash FROM users WHERE username = ? OR email = ? LIMIT 1",
        [username, username.toLowerCase()]
    );
    const ok = await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) {
        await logAction(row?.id, "auth.login_failed", "user", row?.id, { username }).catch(() => {});
        throw new HttpError(401, "Invalid username or password"); // generic on purpose
    }
    const user = { id: row.id, username: row.username, email: row.email, role: row.role };
    await startSession(req, user);
    await logAction(user.id, "auth.login", "user", user.id);
    res.json({ user });
});

auth.post("/logout", (req, res, next) => {
    const userId = req.session?.userId;
    req.session.destroy((err) => {
        if (err) return next(err);
        res.clearCookie("esports.sid", { path: "/" });
        if (userId) logAction(userId, "auth.logout", "user", userId).catch(() => {});
        res.json({ ok: true });
    });
});

/** { user } when logged in, { user: null } otherwise. Used to restore login on page load. */
auth.get("/me", async (req, res) => {
    if (!req.session?.userId) return res.json({ user: null });
    const [[user]] = await pool.execute("SELECT user_id AS id, username, email, role FROM users WHERE user_id = ?", [req.session.userId]);
    if (!user) req.session.destroy(() => {});
    res.json({ user: user || null });
});

// ---- /api/users --------------------------------------------------------------------
const users = express.Router();
users.use(requireLogin);

// Admin: list users with search, role filter and pagination.
users.get(
    "/",
    requireRole("admin"),
    validate({ query: z.object({ search: z.string().trim().max(100).optional(), role: z.enum(ROLES).optional(), ...pagination }) }),
    async (req, res) => {
        const { search, role, page, pageSize } = req.valid.query;
        const where = [];
        const params = [];
        if (search) { where.push("(username LIKE ? OR email LIKE ?)"); params.push(`%${search}%`, `%${search}%`); }
        if (role) { where.push("role = ?"); params.push(role); }
        const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
        const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM users ${whereSql}`, params);
        const [rows] = await pool.query(
            `SELECT user_id AS id, username, email, role, created_at AS createdAt FROM users ${whereSql}
             ORDER BY user_id LIMIT ? OFFSET ?`,
            [...params, pageSize, (page - 1) * pageSize]
        );
        res.json({ users: rows, page, pageSize, total: Number(total) });
    }
);

// Self or admin: profile + team memberships/applications + coached teams.
users.get("/:id", validate({ params: idParams }), async (req, res) => {
    const { id } = req.valid.params;
    if (req.user.id !== id && req.user.role !== "admin") throw forbidden();
    const [[user]] = await pool.execute("SELECT user_id AS id, username, email, role, created_at AS createdAt FROM users WHERE user_id = ?", [id]);
    if (!user) throw notFound("User");
    const [memberships] = await pool.execute(
        `SELECT tm.team_id AS teamId, t.name AS teamName, tm.status, tm.member_role AS memberRole
           FROM team_members tm JOIN teams t ON t.team_id = tm.team_id
          WHERE tm.user_id = ? ORDER BY FIELD(tm.status, 'accepted', 'pending', 'rejected'), t.name`,
        [id]
    );
    const [coachedTeams] = await pool.execute("SELECT team_id AS id, name FROM teams WHERE coach_id = ? ORDER BY name", [id]);
    res.json({ user, memberships, coachedTeams });
});

// Admin: change a user's role (not your own).
users.patch(
    "/:id/role",
    requireRole("admin"),
    validate({ params: idParams, body: z.object({ role: z.enum(ROLES, { error: "Invalid role" }) }) }),
    async (req, res) => {
        const { id } = req.valid.params;
        const { role } = req.body;
        if (id === req.user.id) throw badRequest("You cannot change your own role");
        const user = await withTransaction(async (conn) => {
            const [[before]] = await conn.execute("SELECT user_id AS id, username, role FROM users WHERE user_id = ? FOR UPDATE", [id]);
            if (!before) throw notFound("User");
            if (before.role !== role) {
                await conn.execute("UPDATE users SET role = ? WHERE user_id = ?", [role, id]);
                await logAction(req.user.id, "user.role_change", "user", id, { username: before.username, from: before.role, to: role }, conn);
            }
            return { ...before, role };
        });
        res.json({ user });
    }
);

// ---- /api/audit (admin) ------------------------------------------------------------
const audit = express.Router();
audit.use(requireLogin, requireRole("admin"));
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

// Filters: action (prefix), user (contains), from/to dates (inclusive).
audit.get(
    "/",
    validate({
        query: z.object({
            action: z.string().trim().max(100).optional(),
            user: z.string().trim().max(30).optional(),
            from: ymd.optional(),
            to: ymd.optional(),
            ...pagination
        })
    }),
    async (req, res) => {
        const { action, user, from, to, page, pageSize } = req.valid.query;
        const where = [];
        const params = [];
        if (action) { where.push("a.action LIKE ?"); params.push(`${action}%`); }
        if (user) { where.push("u.username LIKE ?"); params.push(`%${user}%`); }
        if (from) { where.push("a.created_at >= ?"); params.push(`${from} 00:00:00`); }
        if (to) { where.push("a.created_at < DATE_ADD(?, INTERVAL 1 DAY)"); params.push(to); }
        const sql = `FROM audit_log a LEFT JOIN users u ON u.user_id = a.user_id ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
        const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${sql}`, params);
        const [entries] = await pool.query(
            `SELECT a.log_id AS id, u.username, a.action, a.created_at AS createdAt
             ${sql} ORDER BY a.created_at DESC, a.log_id DESC LIMIT ? OFFSET ?`,
            [...params, pageSize, (page - 1) * pageSize]
        );
        res.json({ entries, page, pageSize, total: Number(total) });
    }
);

// ---- Mount everything ----------------------------------------------------------------
app.get("/api/health", async (req, res) => {
    const ok = await testConnection().catch(() => false);
    res.status(ok ? 200 : 503).json({ database: ok ? "connected" : "unreachable" });
});
app.use("/api/auth", auth);
app.use("/api/users", users);
app.use("/api/audit", audit);
app.use("/api/teams", require("./teams"));
app.use("/api", require("./tournaments")); // /api/tournaments/... and /api/matches/...
app.use("/api", (req, res) => res.status(404).json({ error: "Endpoint not found" }));
app.use(errorHandler);

module.exports = app;

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`API listening on http://localhost:${PORT}`);
        testConnection()
            .then(() => console.log("[db] connected"))
            .catch((err) => console.error(`[db] NOT connected (${err.code || err.message}). Run "node mysql.js" for help.`));
    });
}
