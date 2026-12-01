/**
 * Author: Daniel Jackson
 * setup-db.js: one-command setup of the local MySQL database.
 *
 *   npm run db:setup   create database + app user (if missing), load schema.sql
 *                      and seed.sql ONLY if the tables don't exist yet, then
 *                      print row counts. Safe to run again: never overwrites data.
 *   npm run db:reset   DROP the database and do all of the above. Asks you to
 *                      type "yes", and refuses unless DB_HOST is localhost or
 *                      127.0.0.1.
 *
 * Settings come from server/.env:
 *   DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD   (the app's account)
 *   DB_ADMIN_USER (default root), DB_ADMIN_PASSWORD   (used only by this script;
 *                      if DB_ADMIN_PASSWORD is empty you are prompted for it)
 *
 * The admin connection uses multipleStatements: true so the .sql files can run
 * as-is. The app's own pool (mysql.js) keeps it OFF.
 *
 * The logic lives in setupDatabase(), which receives its connection factory,
 * prompt and logger as arguments, so it can be unit-tested with a fake
 * connection (see test.js).
 */
const fs = require("fs");
const path = require("path");
const readline = require("readline");

const DB_DIR = path.join(__dirname, "..", "db");
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

// The app's tables (sessions is excluded: the session store may have
// created it on its own if the server was started before setup).
const CORE_TABLES = ["users", "teams", "team_members", "tournaments", "tournament_teams", "matches", "audit_log"];

// Database and user names go into DDL statements, which cannot use "?"
// placeholders for identifiers, so they are restricted to safe characters.
const SAFE_IDENTIFIER = /^[A-Za-z0-9_]{1,32}$/;

/** Build the setup configuration from environment variables. */
function resolveConfig(env, defaults) {
    return {
        host: env.DB_HOST || defaults.host,
        port: Number(env.DB_PORT || defaults.port),
        dbName: env.DB_NAME || defaults.database,
        appUser: env.DB_USER || defaults.user,
        appPassword: env.DB_PASSWORD || "",
        adminUser: env.DB_ADMIN_USER || "root",
        adminPassword: env.DB_ADMIN_PASSWORD || "" // "" = ask
    };
}

function validateConfig(cfg) {
    const problems = [];
    if (!SAFE_IDENTIFIER.test(cfg.dbName)) problems.push(`DB_NAME "${cfg.dbName}" may only contain letters, numbers and _`);
    if (!SAFE_IDENTIFIER.test(cfg.appUser)) problems.push(`DB_USER "${cfg.appUser}" may only contain letters, numbers and _`);
    if (!cfg.appPassword) problems.push("DB_PASSWORD is empty: set the app user's password in server/.env");
    if (!Number.isInteger(cfg.port) || cfg.port <= 0) problems.push("DB_PORT must be a port number");
    return problems;
}

const isLocalHost = (host) => LOCAL_HOSTS.includes(String(host).toLowerCase());

/**
 * Do the setup. Returns { aborted, created: {database, user}, loaded, counts }.
 *
 * @param {object}   o
 * @param {object}   o.config   from resolveConfig()
 * @param {boolean}  o.reset    drop and recreate the database first
 * @param {Function} o.connect  async (options) => connection with query/end/beginTransaction/commit/rollback
 * @param {Function} o.readSql  (fileName) => SQL text
 * @param {Function} o.prompt   async (question, { hidden }) => answer
 * @param {Function} o.log      (line) => void
 */
async function setupDatabase({ config: cfg, reset = false, connect, readSql, prompt, log }) {
    const problems = validateConfig(cfg);
    if (problems.length) throw new Error(`Fix server/.env first:\n - ${problems.join("\n - ")}`);

    // --- Safety checks for reset: local only, explicit "yes" ---
    if (reset) {
        if (!isLocalHost(cfg.host)) {
            throw new Error(`Refusing to reset: DB_HOST is "${cfg.host}". db:reset only runs against localhost or 127.0.0.1.`);
        }
        log(`This will DROP the database "${cfg.dbName}" on ${cfg.host}:${cfg.port} and ALL of its data.`);
        const answer = await prompt('Type "yes" to continue: ');
        if (String(answer).trim() !== "yes") {
            log("Reset cancelled. Nothing was changed.");
            return { aborted: true };
        }
    }

    let adminPassword = cfg.adminPassword;
    if (!adminPassword) {
        adminPassword = await prompt(`MySQL password for admin user "${cfg.adminUser}": `, { hidden: true });
    }

    const admin = await connect({
        host: cfg.host,
        port: cfg.port,
        user: cfg.adminUser,
        password: adminPassword,
        multipleStatements: true // setup connection only
    });

    const result = { aborted: false, created: { database: false, user: false }, loaded: false, counts: {} };
    const db = `\`${cfg.dbName}\``; // safe: validated by SAFE_IDENTIFIER

    try {
        // 1. Database
        if (reset) {
            await admin.query(`DROP DATABASE IF EXISTS ${db}`);
            log(`✔ Dropped database ${cfg.dbName}`);
        }
        const [dbRows] = await admin.query("SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?", [cfg.dbName]);
        if (dbRows.length) {
            log(`• Database ${cfg.dbName} already exists`);
        } else {
            await admin.query(`CREATE DATABASE ${db} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`);
            result.created.database = true;
            log(`✔ Created database ${cfg.dbName} (utf8mb4)`);
        }

        // 2. App user: localhost only, privileges on this database only.
        const [userRows] = await admin.query("SELECT User FROM mysql.user WHERE User = ? AND Host = 'localhost'", [cfg.appUser]);
        if (userRows.length) {
            log(`• User ${cfg.appUser}@localhost already exists (password left unchanged)`);
        } else {
            await admin.query("CREATE USER ?@'localhost' IDENTIFIED BY ?", [cfg.appUser, cfg.appPassword]);
            result.created.user = true;
            log(`✔ Created user ${cfg.appUser}@localhost`);
        }
        await admin.query(`GRANT ALL PRIVILEGES ON ${db}.* TO ?@'localhost'`, [cfg.appUser]);
        log(`✔ Granted ${cfg.appUser} privileges on ${cfg.dbName}.* (this database only)`);

        // 3. Schema + seed, only into an empty database.
        await admin.query(`USE ${db}`);
        const [tableRows] = await admin.query(
            "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (?)",
            [cfg.dbName, CORE_TABLES]
        );
        const existing = tableRows.map((r) => r.name);

        if (existing.length === CORE_TABLES.length) {
            log("• Tables already exist. Skipping schema.sql and seed.sql (your data was not touched).");
            log("  To start over with fresh sample data, run:  npm run db:reset");
        } else if (existing.length > 0) {
            throw new Error(
                `The database is only partly set up (found: ${existing.join(", ")}). ` +
                    "Not loading schema.sql over existing tables. Run `npm run db:reset` to rebuild it."
            );
        } else {
            await admin.query(readSql("schema.sql"));
            log("✔ Ran db/schema.sql");
            // All seed rows go in together, or none do.
            await admin.beginTransaction();
            try {
                await admin.query(readSql("seed.sql"));
                await admin.commit();
            } catch (err) {
                await admin.rollback();
                throw err;
            }
            result.loaded = true;
            log("✔ Ran db/seed.sql");
        }

        // 4. Summary: row count for every table in the database.
        const [allTables] = await admin.query(
            "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
            [cfg.dbName]
        );
        for (const { name } of allTables) {
            if (!SAFE_IDENTIFIER.test(name)) continue;
            const [[row]] = await admin.query(`SELECT COUNT(*) AS n FROM ${db}.\`${name}\``);
            result.counts[name] = Number(row.n);
        }
        log("");
        log(`Rows per table in ${cfg.dbName}:`);
        for (const [name, n] of Object.entries(result.counts)) log(`  ${name.padEnd(18)} ${String(n).padStart(5)}`);
    } finally {
        await admin.end();
    }

    // 5. Prove the app can log in with its own (non-admin) account.
    try {
        const app = await connect({ host: cfg.host, port: cfg.port, user: cfg.appUser, password: cfg.appPassword, database: cfg.dbName });
        await app.query("SELECT 1");
        await app.end();
        result.appLogin = true;
        log("");
        log(`✔ The app user ${cfg.appUser} can connect. Next: npm start`);
    } catch (err) {
        result.appLogin = false;
        log("");
        log(`✘ The app user ${cfg.appUser} could not connect: [${err.code || "ERROR"}] ${err.message}`);
        if (!result.created.user) {
            log("  The user already existed, so its password may differ from DB_PASSWORD in server/.env.");
            log(`  Fix it in MySQL as root:  ALTER USER '${cfg.appUser}'@'localhost' IDENTIFIED BY '<DB_PASSWORD from .env>';`);
        }
    }
    return result;
}

// ---------------------------------------------------------------------------
// Command-line entry point
// ---------------------------------------------------------------------------

/** Ask a question on the terminal. hidden: don't echo what is typed. */
function ask(question, { hidden = false } = {}) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
        if (hidden && process.stdin.isTTY) {
            // Print the question, but not the characters typed after it.
            rl._writeToOutput = (s) => {
                if (s.includes(question)) rl.output.write(question);
            };
        }
        rl.question(question, (answer) => {
            rl.close();
            if (hidden && process.stdin.isTTY) process.stdout.write("\n");
            resolve(answer);
        });
    });
}

async function main() {
    // mysql.js loads server/.env and holds the shared local defaults.
    const { LOCAL_DEFAULTS, connectionHints, pool } = require("./mysql");
    await pool.end(); // the setup script uses its own connections
    const mysql = require("mysql2/promise");

    const reset = process.argv.includes("--reset");
    const config = resolveConfig(process.env, LOCAL_DEFAULTS);
    console.log(`${reset ? "Resetting" : "Setting up"} MySQL database "${config.dbName}" on ${config.host}:${config.port}\n`);

    let stage = "admin";
    try {
        const result = await setupDatabase({
            config,
            reset,
            connect: async (opts) => {
                stage = opts.user === config.adminUser ? "admin" : "app";
                // Local server only: allow MySQL 8's default login method (see mysql.js).
                return mysql.createConnection({ ...opts, allowPublicKeyRetrieval: isLocalHost(opts.host) });
            },
            readSql: (file) => fs.readFileSync(path.join(DB_DIR, file), "utf8"),
            prompt: ask,
            log: (line) => console.log(line)
        });
        if (result.appLogin === false) process.exitCode = 1;
    } catch (err) {
        console.error(`\n✘ ${err.code ? `[${err.code}] ` : ""}${err.message || "could not connect to MySQL"}`);
        if (err.code) {
            const who = stage === "admin" ? config.adminUser : config.appUser;
            console.error("\nTroubleshooting:");
            for (const line of connectionHints(err, { host: config.host, port: config.port, user: who, database: config.dbName })) {
                console.error(` - ${line}`);
            }
            if (err.code === "ER_ACCESS_DENIED_ERROR" && stage === "admin") {
                console.error(" - This is the ADMIN login: check DB_ADMIN_USER / DB_ADMIN_PASSWORD (the root password you chose in the MySQL installer).");
            }
        }
        process.exitCode = 1;
    }
}

module.exports = { setupDatabase, resolveConfig, validateConfig, isLocalHost, CORE_TABLES };

if (require.main === module) main();
