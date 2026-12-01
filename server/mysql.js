/**
 * Author: Uche Ogbodo
 * mysql.js: the single MySQL connection pool used by the whole API.
 *
 * The database is a MySQL 8 server running locally (on Windows, the
 * "MySQL80" service). Connection settings come from server/.env; the
 * defaults below match a standard local install created by
 * `npm run db:setup`.
 *
 * Run this file directly to test the connection:
 *     node mysql.js        (or: npm run db:test)
 *
 * Rule for the whole code base: ONLY parameterized queries ("?" placeholders).
 * Never build SQL by concatenating user input.
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });
const mysql = require("mysql2/promise");

// Defaults for a local MySQL install. Shared with scripts/setup-db.js so the
// app and the setup script always agree on where the database is.
const LOCAL_DEFAULTS = {
    host: "localhost",
    port: 3306,
    user: "esports_app",
    database: "esports_platform"
};

const host = process.env.DB_HOST || LOCAL_DEFAULTS.host;

/**
 * MySQL 8's default login method (caching_sha2_password) needs the server's
 * RSA public key on an unencrypted connection. Fetching it is only unsafe
 * across a network, so it is allowed for a server on this machine only.
 */
const isLocalHost = (h) => ["localhost", "127.0.0.1"].includes(String(h).toLowerCase());

const config = {
    host,
    port: Number(process.env.DB_PORT || LOCAL_DEFAULTS.port),
    user: process.env.DB_USER || LOCAL_DEFAULTS.user,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || LOCAL_DEFAULTS.database,
    allowPublicKeyRetrieval: isLocalHost(host),
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    // Never allow several statements in one query on the app's pool: this
    // limits the damage any injection bug could do. (Only the one-off setup
    // script turns this on, on its own connection.)
    multipleStatements: false,
    // Return DATE columns as 'YYYY-MM-DD' strings so dates never shift by
    // a day because of time-zone conversion in JavaScript.
    dateStrings: ["DATE"],
    timezone: "Z"
};

const pool = mysql.createPool(config);

/**
 * Run `work(conn)` inside a database transaction.
 * - Commits if `work` resolves, rolls back if it throws, and always releases
 *   the connection back to the pool.
 * - Use it for every multi-step write so the database never ends up half
 *   updated (e.g. a match marked complete but the winner not advanced).
 */
async function withTransaction(work) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await work(conn);
        await conn.commit();
        return result;
    } catch (err) {
        try {
            await conn.rollback();
        } catch (rollbackErr) {
            console.error("Rollback failed:", rollbackErr.message);
        }
        throw err;
    } finally {
        conn.release();
    }
}

/** Quick connectivity check: SELECT 1. Resolves true or throws. */
async function testConnection() {
    const [rows] = await pool.query("SELECT 1 AS ok");
    return rows[0].ok === 1;
}

/**
 * Troubleshooting hints for a failed connection to the local MySQL server.
 * Used by `node mysql.js` and by scripts/setup-db.js.
 */
function connectionHints(err, cfg = config) {
    switch (err && err.code) {
        case "ECONNREFUSED":
            return [
                `Nothing is accepting connections on ${cfg.host}:${cfg.port}.`,
                "Is the MySQL server running? Open Services (services.msc), find \"MySQL80\" and click Start (or, in an Administrator terminal: net start MySQL80).",
                "Is the port right? DB_PORT in server/.env must match the server's port (default 3306).",
                "If DB_HOST=localhost still fails, try DB_HOST=127.0.0.1."
            ];
        case "ER_ACCESS_DENIED_ERROR":
            return [
                `MySQL rejected user "${cfg.user}" (wrong user name or password).`,
                "Check DB_USER and DB_PASSWORD in server/.env.",
                "If the app user doesn't exist yet, run:  npm run db:setup"
            ];
        case "ER_BAD_DB_ERROR":
            return [
                `The database "${cfg.database}" does not exist.`,
                "Create it (and the tables) with:  npm run db:setup",
                "Or fix DB_NAME in server/.env."
            ];
        case "ETIMEDOUT":
            return ["The connection timed out. Check DB_HOST and DB_PORT in server/.env."];
        default:
            return [
                "Is the MySQL80 service running (services.msc)?",
                "Check every DB_* value in server/.env."
            ];
    }
}

module.exports = { pool, withTransaction, testConnection, connectionHints, isLocalHost, dbConfig: config, LOCAL_DEFAULTS };

// ---------------------------------------------------------------------------
// `node mysql.js`: print a friendly success or troubleshooting message.
// ---------------------------------------------------------------------------
if (require.main === module) {
    (async () => {
        if (!process.env.DB_PASSWORD) {
            console.error("DB_PASSWORD is missing in server/.env.");
            console.error("Copy server/.env.example to server/.env and fill in your values.");
            process.exit(1);
        }
        console.log(`Connecting to ${config.user}@${config.host}:${config.port}/${config.database} ...`);
        try {
            await testConnection();
            const [[info]] = await pool.query("SELECT VERSION() AS version, DATABASE() AS db");
            console.log(`✔ Connected. MySQL ${info.version}, database "${info.db}".`);
            process.exitCode = 0;
        } catch (err) {
            console.error(`✘ Connection failed: [${err.code || "UNKNOWN"}] ${err.message || "could not connect"}`);
            console.error("\nTroubleshooting:");
            for (const line of connectionHints(err)) console.error(` - ${line}`);
            process.exitCode = 1;
        } finally {
            await pool.end();
        }
    })();
}
