/**
 * Author: Daniel Jackson
 * Unit tests (no MySQL needed). Run: npm test
 *   1. Bracket logic: pure functions, plus whole tournaments (2..64 teams)
 *      played against an in-memory fake of the SQL the bracket code issues.
 *   2. setup-db.js safety rules, against a fake MySQL server.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const { nextPowerOfTwo, seedOrder, roundName, buildBracketPlan, decideWinner, winnerSlot, generateBracket, recordResult } = require("./tournaments");
const { setupDatabase, resolveConfig, CORE_TABLES } = require("./setup-db");

// ===========================================================================
// 1. Bracket
// ===========================================================================
test("seeding helpers", () => {
    assert.deepEqual([1, 2, 3, 5, 9, 64].map(nextPowerOfTwo), [1, 2, 4, 8, 16, 64]);
    assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
    assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
    assert.deepEqual([3, 2, 1].map((r) => roundName(r, 3)), ["Final", "Semifinals", "Quarterfinals"]);
    assert.equal(roundName(1, 4), "Round of 16");
});

test("plan: 4 teams pair 1v4 and 2v3; 5 teams give byes to seeds 1-3", () => {
    const four = buildBracketPlan([10, 20, 30, 40]);
    assert.deepEqual(four.rounds[0].map((m) => [m.team1, m.team2]), [[10, 40], [20, 30]]);
    const five = buildBracketPlan([1, 2, 3, 4, 5]);
    assert.deepEqual(five.rounds[0].filter((m) => m.isBye).map((m) => m.winner).sort(), [1, 2, 3]);
    assert.deepEqual(five.rounds[1].map((m) => [m.team1, m.team2]), [[1, null], [2, 3]]);
    assert.throws(() => buildBracketPlan([1]));
    assert.throws(() => buildBracketPlan([1, 1]));
});

test("winners and slots", () => {
    assert.equal(decideWinner(1, 2, 3, 1), 1);
    assert.equal(decideWinner(1, 2, 0, 2), 2);
    assert.throws(() => decideWinner(1, 2, 2, 2));
    assert.equal(winnerSlot([9, 7], 7), "team1");
    assert.equal(winnerSlot([9, 7], 9), "team2");
});

/** In-memory stand-in for the SQL used by generateBracket / recordResult. */
class FakeConn {
    constructor(n, seeds) {
        this.tournament = { id: 1, name: "Test Cup", format: "single_elimination", status: "open" };
        this.regs = Array.from({ length: n }, (_, i) => ({ id: i + 1, seed: seeds ? seeds[i] : i + 1 }));
        this.matches = [];
        this.nextId = 100;
    }
    m(id) {
        return this.matches.find((x) => x.match_id === id);
    }
    async execute(sql, p = []) {
        const s = sql.replace(/\s+/g, " ").trim();
        const is = (prefix) => s.startsWith(prefix);
        if (is("SELECT tournament_id AS id")) return [[this.tournament]];
        if (is("SELECT COUNT(*) AS n FROM matches")) return [[{ n: this.matches.length }]];
        if (is("SELECT team_id AS id FROM tournament_teams")) {
            const rows = [...this.regs].sort((a, b) => (a.seed == null) - (b.seed == null) || (a.seed ?? 0) - (b.seed ?? 0) || a.id - b.id);
            return [rows.map(({ id }) => ({ id }))];
        }
        if (is("INSERT INTO matches")) {
            const [tournament_id, round_number, team1_id, team2_id, winner_id, next_match_id, status] = p;
            this.matches.push({ match_id: this.nextId, tournament_id, round_number, team1_id, team2_id, winner_id, next_match_id, status });
            return [{ insertId: this.nextId++ }];
        }
        if (is("UPDATE tournament_teams SET seed")) { this.regs.find((r) => r.id === p[2]).seed = p[0]; return [{}]; }
        if (is("UPDATE tournaments SET status = 'in_progress'")) { this.tournament.status = "in_progress"; return [{}]; }
        if (is("UPDATE tournaments SET status = 'completed'")) { this.tournament.status = "completed"; return [{}]; }
        if (is("INSERT INTO audit_log")) return [{}];
        if (is("SELECT tournament_id FROM matches")) return [this.m(p[0]) ? [{ tournament_id: 1 }] : []];
        if (is("SELECT status FROM tournaments")) return [[{ status: this.tournament.status }]];
        if (is("SELECT team1_id AS team1")) {
            const m = this.m(p[0]);
            return [[{ team1: m.team1_id, team2: m.team2_id, nextMatchId: m.next_match_id, status: m.status }]];
        }
        if (is("UPDATE matches SET score1")) { Object.assign(this.m(p[3]), { score1: p[0], score2: p[1], winner_id: p[2], status: "completed" }); return [{}]; }
        if (is("SELECT match_id FROM matches WHERE next_match_id")) return [this.matches.filter((m) => m.next_match_id === p[0]).map((m) => ({ match_id: m.match_id }))];
        if (is("UPDATE matches SET team1_id")) { this.m(p[1]).team1_id = p[0]; return [{}]; }
        if (is("UPDATE matches SET team2_id")) { this.m(p[1]).team2_id = p[0]; return [{}]; }
        throw new Error(`FakeConn: unexpected SQL: ${s}`);
    }
}

/** Play every playable match; the lower team id (better seed) wins. */
async function playAll(conn) {
    for (;;) {
        const m = conn.matches
            .filter((x) => x.status === "scheduled" && x.team1_id && x.team2_id)
            .sort((a, b) => a.round_number - b.round_number || a.match_id - b.match_id)[0];
        if (!m) return;
        const t1 = m.team1_id < m.team2_id;
        await recordResult(conn, m.match_id, t1 ? 2 : 0, t1 ? 0 : 2, 99);
    }
}

test("generate: final inserted first, semis point at it", async () => {
    const conn = new FakeConn(4);
    assert.deepEqual(await generateBracket(conn, 1, 99), { teams: 4, matches: 3, byes: 0, rounds: 2 });
    const final = conn.matches.find((m) => m.next_match_id === null);
    const semis = conn.matches.filter((m) => m.round_number === 1);
    assert.ok(semis.every((m) => m.next_match_id === final.match_id && m.match_id > final.match_id));
    assert.equal(conn.tournament.status, "in_progress");
    await assert.rejects(generateBracket(Object.assign(conn, { tournament: { ...conn.tournament, status: "open" } }), 1, 99), /already has a bracket/);
    await assert.rejects(generateBracket(new FakeConn(1), 1, 99), /At least 2/);
});

test("results: winners land in the right slot; final completes the tournament", async () => {
    const conn = new FakeConn(4);
    await generateBracket(conn, 1, 99);
    const [a, b] = conn.matches.filter((m) => m.round_number === 1).sort((x, y) => x.match_id - y.match_id);
    const final = conn.matches.find((m) => m.round_number === 2);

    await assert.rejects(recordResult(conn, a.match_id, 1, 1, 99), /Validation failed/); // tie
    await assert.rejects(recordResult(conn, final.match_id, 1, 0, 99), /Both teams/);
    const r = await recordResult(conn, b.match_id, 0, 3, 99); // upset: seed 3 beats seed 2
    assert.deepEqual([r.winnerId, r.slot, final.team2_id], [3, "team2", 3]);
    await assert.rejects(recordResult(conn, b.match_id, 0, 3, 99), /already has a result/);
    await recordResult(conn, a.match_id, 2, 0, 99);
    assert.equal(final.team1_id, 1);
    const last = await recordResult(conn, final.match_id, 1, 3, 99);
    assert.equal(last.tournamentCompleted, true);
    assert.equal(conn.tournament.status, "completed");
});

test("every size 2..64: right match/bye counts, everyone placed, seed 1 wins", async () => {
    for (let n = 2; n <= 64; n++) {
        const conn = new FakeConn(n);
        const s = await generateBracket(conn, 1, 99);
        const size = nextPowerOfTwo(n);
        assert.equal(s.matches, size - 1, `n=${n}`);
        assert.equal(s.byes, size - n, `n=${n}`);
        const r1 = conn.matches.filter((m) => m.round_number === 1).flatMap((m) => [m.team1_id, m.team2_id]).filter(Boolean);
        assert.deepEqual(r1.sort((x, y) => x - y), Array.from({ length: n }, (_, i) => i + 1), `n=${n}`);
        await playAll(conn);
        assert.ok(conn.matches.every((m) => m.status === "completed"), `n=${n}`);
        const final = conn.matches.find((m) => m.next_match_id === null);
        assert.equal(final.winner_id, 1, `n=${n}`);
        assert.deepEqual([final.team1_id, final.team2_id].sort(), [1, 2], `n=${n}`);
    }
});

test("unseeded teams come after seeded ones", async () => {
    const conn = new FakeConn(4, [null, null, null, 1]); // team 4 is seed 1
    await generateBracket(conn, 1, 99);
    const first = conn.matches.filter((m) => m.round_number === 1).sort((a, b) => a.match_id - b.match_id)[0];
    assert.deepEqual([first.team1_id, first.team2_id], [4, 3]);
});

// ===========================================================================
// 2. setup-db.js against a fake MySQL server
// ===========================================================================
const DEFAULTS = { host: "localhost", port: 3306, user: "esports_app", database: "esports_platform" };
const config = (over = {}) => ({ ...resolveConfig({ DB_PASSWORD: "app-pw-1", DB_ADMIN_PASSWORD: "root-pw" }, DEFAULTS), ...over });

function fakeServer({ dbExists = false, userExists = false, tables = [], failSeed = false } = {}) {
    const st = { dbExists, userExists, tables: [...tables], sql: [], conns: [], committed: false, rolledBack: false };
    const connect = async (opts) => {
        st.conns.push(opts);
        return {
            async query(sql, params = []) {
                const s = sql.trim();
                st.sql.push({ s, params });
                if (s.startsWith("DROP DATABASE")) { st.dbExists = false; st.tables = []; return [{}]; }
                if (s.startsWith("SELECT SCHEMA_NAME")) return [st.dbExists ? [{}] : []];
                if (s.startsWith("CREATE DATABASE")) { st.dbExists = true; return [{}]; }
                if (s.startsWith("SELECT User")) return [st.userExists ? [{}] : []];
                if (s.startsWith("CREATE USER")) { st.userExists = true; return [{}]; }
                if (/^(GRANT|USE|SELECT 1)/.test(s)) return [{}];
                if (s.startsWith("SELECT TABLE_NAME") && s.includes("IN (?)")) return [st.tables.filter((t) => params[1].includes(t)).map((name) => ({ name }))];
                if (s.startsWith("SELECT TABLE_NAME")) return [st.tables.map((name) => ({ name }))];
                if (s.startsWith("SELECT COUNT(*)")) return [[{ n: 1 }]];
                if (s === "-- SCHEMA") { st.tables = [...CORE_TABLES, "sessions"]; return [{}]; }
                if (s === "-- SEED") { if (failSeed) throw Object.assign(new Error("Duplicate"), { code: "ER_DUP_ENTRY" }); return [{}]; }
                throw new Error(`fake: unexpected SQL ${s}`);
            },
            async beginTransaction() {},
            async commit() { st.committed = true; },
            async rollback() { st.rolledBack = true; },
            async end() {}
        };
    };
    return { st, connect };
}
const readSql = (f) => (f === "schema.sql" ? "-- SCHEMA" : "-- SEED");
const quiet = () => {};
const noPrompt = async () => { throw new Error("should not prompt"); };
const ran = (st, prefix) => st.sql.some((q) => q.s.startsWith(prefix));

test("setup: fresh server -> database, user, db-only grant, schema then seed", async () => {
    const { st, connect } = fakeServer();
    const r = await setupDatabase({ config: config(), connect, readSql, prompt: noPrompt, log: quiet });
    assert.deepEqual([r.created.database, r.created.user, r.loaded, r.appLogin, st.committed], [true, true, true, true, true]);
    const order = st.sql.map((q) => q.s);
    assert.ok(order.indexOf("-- SCHEMA") < order.indexOf("-- SEED"));
    assert.match(order.find((s) => s.startsWith("GRANT")), /ON `esports_platform`\.\* TO \?@'localhost'/);
    const createUser = st.sql.find((q) => q.s.startsWith("CREATE USER"));
    assert.deepEqual(createUser.params, ["esports_app", "app-pw-1"]); // password is a parameter, not in the SQL text
    assert.equal(st.conns[0].multipleStatements, true); // admin connection only
    assert.ok(!st.conns[1].multipleStatements);
});

test("setup: existing tables are never overwritten; partial setup is refused", async () => {
    const full = fakeServer({ dbExists: true, userExists: true, tables: [...CORE_TABLES] });
    const r = await setupDatabase({ config: config(), connect: full.connect, readSql, prompt: noPrompt, log: quiet });
    assert.equal(r.loaded, false);
    assert.ok(!ran(full.st, "-- SCHEMA") && !ran(full.st, "CREATE USER") && !ran(full.st, "DROP"));

    const partial = fakeServer({ dbExists: true, tables: ["users"] });
    await assert.rejects(setupDatabase({ config: config(), connect: partial.connect, readSql, prompt: noPrompt, log: quiet }), /partly set up/);
});

test("setup: a failing seed is rolled back", async () => {
    const { st, connect } = fakeServer({ failSeed: true });
    await assert.rejects(setupDatabase({ config: config(), connect, readSql, prompt: noPrompt, log: quiet }));
    assert.ok(st.rolledBack && !st.committed);
});

test("reset: local only, needs exactly 'yes', then drops and reloads", async () => {
    const remote = fakeServer();
    await assert.rejects(setupDatabase({ config: config({ host: "db.example.com" }), reset: true, connect: remote.connect, readSql, prompt: noPrompt, log: quiet }), /Refusing/);
    assert.equal(remote.st.conns.length, 0);

    for (const answer of ["", "y", "no"]) {
        const s = fakeServer();
        const r = await setupDatabase({ config: config(), reset: true, connect: s.connect, readSql, prompt: async () => answer, log: quiet });
        assert.ok(r.aborted && s.st.conns.length === 0);
    }

    const yes = fakeServer({ dbExists: true, userExists: true, tables: [...CORE_TABLES] });
    const r = await setupDatabase({ config: config(), reset: true, connect: yes.connect, readSql, prompt: async () => "yes", log: quiet });
    assert.ok(yes.st.sql[0].s.startsWith("DROP DATABASE IF EXISTS `esports_platform`"));
    assert.equal(r.loaded, true);
});

test("the app pool never enables multipleStatements", async () => {
    const { dbConfig, pool } = require("./mysql");
    assert.equal(dbConfig.multipleStatements, false);
    await pool.end();
});
