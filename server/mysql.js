//*** Daniel Jackson
//*** Database Management Systems
//*** December 3, 2026
//*** Final Project: E-Sports Tournament Platform (server tier).
//***   mysql.js creates the one MySQL connection pool the whole server uses.

/*
 * Connection settings come from server/.env (see .env.example).
 * Every query in this project uses "?" placeholders (parameterized queries),
 * so user input is never pasted into SQL text.
 *
 * Run this file directly to test the connection:  node mysql.js
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });
const mysql = require("mysql2/promise");

const pool = mysql.createPool({
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "esports_app",
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || "esports_platform",
    connectionLimit: 10,
    multipleStatements: false, // one statement per query limits injection damage
    dateStrings: ["DATE"]      // return DATE columns as 'YYYY-MM-DD' (no time-zone shift)
});

/*
 * Runs work(conn) inside a transaction: COMMIT if it succeeds, ROLLBACK if it
 * throws. Used for every multi-step write so the database is never left
 * half-updated (e.g. a match marked complete but the winner not advanced).
 */
async function withTransaction(work) {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await work(conn);
        await conn.commit();
        return result;
    } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
    } finally {
        conn.release();
    }
}

/* Resolves true if the database answers SELECT 1, otherwise throws. */
async function testConnection() {
    const [rows] = await pool.query("SELECT 1 AS ok");
    return rows[0].ok === 1;
}

module.exports = { pool, withTransaction, testConnection };

// `node mysql.js` prints whether the connection works.
if (require.main === module) {
    testConnection()
        .then(() => console.log("Connected to MySQL."))
        .catch((err) => {
            console.error(`Connection failed: [${err.code}] ${err.message}`);
            console.error("Check that MySQL is running and that the DB_* values in server/.env are right.");
            process.exitCode = 1;
        })
        .finally(() => pool.end());
}
