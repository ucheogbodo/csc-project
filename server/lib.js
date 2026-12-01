//*** Daniel Jackson
//*** Database Management Systems
//*** December 3, 2026
//*** Final Project: E-Sports Tournament Platform (server tier).
//***   lib.js holds helpers shared by all routes: errors, validation, login checks, audit log.

/**
 * lib.js: small helpers shared by all routes.
 *   HttpError + shortcuts   throw these to send a clean JSON error
 *   validate(...)           zod request validation -> 400 with field errors
 *   requireLogin / requireRole   authentication and role checks
 *   logAction(...)          write an audit_log row
 *   errorHandler            the one place errors become responses
 */
const { z } = require("zod");
const { pool } = require("./mysql");

// ---- Errors ------------------------------------------------------------------
class HttpError extends Error {
    constructor(status, message, fields) {
        super(message);
        this.status = status;
        this.fields = fields;
    }
}
const badRequest = (msg, fields) => new HttpError(400, msg, fields);
const forbidden = (msg = "You do not have permission to do that") => new HttpError(403, msg);
const notFound = (what = "Resource") => new HttpError(404, `${what} not found`);
const conflict = (msg) => new HttpError(409, msg);

// ---- Validation (zod) ----------------------------------------------------------
/**
 * validate({ params, query, body }) parses each part with its zod schema.
 * Parsed values land in req.valid.* (and req.body). Failures -> 400 with
 * { error: "Validation failed", fields: { name: "message" } }.
 */
function validate(schemas) {
    return (req, res, next) => {
        req.valid = {};
        const fields = {};
        for (const part of ["params", "query", "body"]) {
            if (!schemas[part]) continue;
            const result = schemas[part].safeParse(req[part] ?? {});
            if (result.success) req.valid[part] = result.data;
            else for (const i of result.error.issues) fields[i.path.join(".") || "_"] ??= i.message;
        }
        if (Object.keys(fields).length) return next(badRequest("Validation failed", fields));
        if (req.valid.body) req.body = req.valid.body;
        next();
    };
}

const id = z.coerce.number({ error: "Must be a number" }).int().positive("Must be a positive id");
const idParams = z.object({ id });
const pagination = { page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) };

/** Today's date as YYYY-MM-DD (local time). */
function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const futureDate = z
    .string({ error: "Date is required" })
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD")
    .refine((s) => !Number.isNaN(Date.parse(s)), "Not a valid date")
    .refine((s) => s >= today(), "Date cannot be in the past");

// ---- Auth ----------------------------------------------------------------------
const ROLES = ["player", "coach", "moderator", "admin"];

/**
 * 401 without a session. Otherwise reloads the user from the DB on every
 * request, so role changes and deleted accounts take effect immediately.
 */
async function requireLogin(req, res, next) {
    const userId = req.session?.userId;
    if (!userId) return next(new HttpError(401, "Please log in"));
    const [rows] = await pool.execute("SELECT user_id AS id, username, email, role FROM users WHERE user_id = ?", [userId]);
    if (!rows.length) {
        req.session.destroy(() => {});
        return next(new HttpError(401, "Your session has ended. Please log in again."));
    }
    req.user = rows[0];
    req.session.role = rows[0].role;
    next();
}

/** 403 unless the user has one of `roles`. Admins always pass. */
const requireRole = (...roles) => (req, res, next) =>
    req.user.role === "admin" || roles.includes(req.user.role) ? next() : next(forbidden());

const isStaff = (user) => user.role === "moderator" || user.role === "admin";

// ---- Audit log -------------------------------------------------------------------
/**
 * Insert an audit_log row. Pass the transaction `conn` so it commits with the change.
 * audit_log only has (user_id, action, created_at), so what was changed is folded
 * into the action text, e.g. "team.create team #5". `details` is accepted for the
 * callers' convenience but not stored.
 */
// eslint-disable-next-line no-unused-vars
async function logAction(userId, action, entityType = null, entityId = null, details = null, conn = pool) {
    const text = entityType ? `${action} ${entityType} #${entityId ?? "?"}` : action;
    await conn.execute("INSERT INTO audit_log (user_id, action) VALUES (?, ?)", [userId ?? null, text.slice(0, 100)]);
}

// ---- Error handler -----------------------------------------------------------------
// Known MySQL errors become friendly 4xx; nothing else leaks to the client.
const MYSQL_ERRORS = {
    ER_DUP_ENTRY: [409, "That record already exists (duplicate value)"],
    ER_ROW_IS_REFERENCED_2: [409, "This record is still in use and cannot be deleted"],
    ER_NO_REFERENCED_ROW_2: [400, "A referenced record does not exist"],
    ER_CHECK_CONSTRAINT_VIOLATED: [400, "A value is outside the allowed range"],
    ER_DATA_TOO_LONG: [400, "A value is too long"]
};
const DB_DOWN = ["ECONNREFUSED", "PROTOCOL_CONNECTION_LOST", "ETIMEDOUT", "ER_ACCESS_DENIED_ERROR", "ER_BAD_DB_ERROR"];

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, fields: err.fields });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Request body is not valid JSON" });
    if (MYSQL_ERRORS[err.code]) {
        const [status, error] = MYSQL_ERRORS[err.code];
        return res.status(status).json({ error });
    }
    if (DB_DOWN.includes(err.code)) {
        console.error(`[db] ${err.code}: is the MySQL80 service running? Run "node mysql.js" for details.`);
        return res.status(503).json({ error: "Database is unavailable. Please try again shortly." });
    }
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: "Something went wrong. Please try again." });
}

module.exports = {
    z, HttpError, badRequest, forbidden, notFound, conflict,
    validate, id, idParams, pagination, futureDate, today,
    ROLES, requireLogin, requireRole, isStaff, logAction, errorHandler
};
