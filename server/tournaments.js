//*** Daniel Jackson
//*** Database Management Systems
//*** December 3, 2026
//*** Final Project: E-Sports Tournament Platform (server tier).
//***   tournaments.js handles tournaments, team registration, brackets and match results.

/**
 * tournaments.js: tournaments, registrations, seeds, brackets and results.
 *
 *   GET    /api/tournaments                       list (?status=)
 *   GET    /api/tournaments/:id                   detail + registered teams
 *   POST   /api/tournaments                       moderator: create
 *   PATCH  /api/tournaments/:id                   moderator: edit (open only)
 *   DELETE /api/tournaments/:id                   moderator
 *   GET    /api/tournaments/:id/teams             registrations
 *   POST   /api/tournaments/:id/teams             coach: register own team { teamId }
 *   DELETE /api/tournaments/:id/teams/:teamId     coach (own team) / moderator: withdraw
 *   PATCH  /api/tournaments/:id/teams/:teamId     moderator: { status: approved | rejected }
 *   PUT    /api/tournaments/:id/seeds             moderator: { seeds: [{ teamId, seed|null }] }
 *   GET    /api/tournaments/:id/bracket           matches grouped by round
 *   POST   /api/tournaments/:id/bracket/generate  moderator
 *   PATCH  /api/matches/:id/result                moderator: { score1, score2 }
 *
 * HOW THE BRACKET IS STORED
 *   Each match has next_match_id = the match its winner moves into (the final
 *   has NULL). Of the two matches feeding a match, the one with the LOWER
 *   match_id fills team1 and the other fills team2. Generation inserts each
 *   round top-to-bottom, so lower ids are higher in the bracket.
 *   Byes: teams are padded to the next power of two; a bye match has
 *   team2 = NULL, is already completed, and its team goes straight to round 2.
 */
const express = require("express");
const { pool, withTransaction } = require("./mysql");
const { z, badRequest, forbidden, notFound, conflict, validate, id, idParams, futureDate, requireLogin, requireRole, isStaff, logAction } = require("./lib");

// ===========================================================================
// Bracket logic: pure functions (no database)
// ===========================================================================

/** Smallest power of two >= n. */
function nextPowerOfTwo(n) {
    let p = 1;
    while (p < n) p *= 2;
    return p;
}

/**
 * Standard seed order, top to bottom: 4 -> [1,4,2,3], 8 -> [1,8,4,5,2,7,3,6].
 * So round 1 is 1v8, 4v5, 2v7, 3v6, and seeds 1 and 2 can only meet in the final.
 */
function seedOrder(size) {
    let order = [1];
    while (order.length < size) {
        const sum = order.length * 2 + 1;
        order = order.flatMap((s) => [s, sum - s]);
    }
    return order;
}

function roundName(round, totalRounds) {
    const fromEnd = totalRounds - round;
    return ["Final", "Semifinals", "Quarterfinals"][fromEnd] || `Round of ${2 ** (fromEnd + 1)}`;
}

/**
 * Plan a whole bracket in memory from team ids in seed order.
 * Returns { totalRounds, rounds } where rounds[r][p] is
 * { round, position, team1, team2, winner, status, isBye, next: {position, slot} | null }.
 */
function buildBracketPlan(teamIds) {
    if (teamIds.length < 2) throw new Error("A bracket needs at least 2 teams");
    if (new Set(teamIds).size !== teamIds.length) throw new Error("Duplicate team in bracket");

    const size = nextPowerOfTwo(teamIds.length);
    const totalRounds = Math.log2(size);
    const rounds = [];
    for (let r = 1; r <= totalRounds; r++) {
        rounds.push(
            Array.from({ length: size / 2 ** r }, (_, p) => ({
                round: r, position: p, team1: null, team2: null, winner: null, status: "scheduled", isBye: false,
                // Match p feeds match floor(p/2) of the next round: even p -> team1, odd p -> team2.
                next: r < totalRounds ? { position: Math.floor(p / 2), slot: p % 2 === 0 ? "team1" : "team2" } : null
            }))
        );
    }

    const order = seedOrder(size);
    const team = (seed) => (seed <= teamIds.length ? teamIds[seed - 1] : null); // null = bye
    rounds[0].forEach((m, p) => {
        m.team1 = team(order[2 * p]);
        m.team2 = team(order[2 * p + 1]);
        if (m.team1 === null || m.team2 === null) {
            // A bye: the real team wins immediately and moves to round 2.
            m.isBye = true;
            m.status = "completed";
            m.winner = m.team1 ?? m.team2;
            m.team1 = m.winner;
            m.team2 = null;
            if (m.next) rounds[1][m.next.position][m.next.slot] = m.winner;
        }
    });
    return { totalRounds, rounds };
}

/** Winner by score; single elimination has no ties. */
function decideWinner(team1, team2, score1, score2) {
    if (score1 === score2) throw badRequest("Validation failed", { score2: "A match cannot end in a tie" });
    return score1 > score2 ? team1 : team2;
}

/** Which slot of the next match a winner enters: lower feeder id -> team1. */
function winnerSlot(feederIds, matchId) {
    const sorted = feederIds.map(Number).sort((a, b) => a - b);
    const i = sorted.indexOf(Number(matchId));
    if (i === -1) throw new Error(`Match ${matchId} does not feed this match`);
    return i === 0 ? "team1" : "team2";
}

// ===========================================================================
// Bracket database operations (always inside withTransaction)
// ===========================================================================

/** Lock the tournament, check it, seed the approved teams, insert all matches. */
async function generateBracket(conn, tournamentId, userId) {
    const [[t]] = await conn.execute("SELECT tournament_id AS id, name, format, status FROM tournaments WHERE tournament_id = ? FOR UPDATE", [tournamentId]);
    if (!t) throw notFound("Tournament");
    if (t.format !== "single_elimination") throw badRequest("Only single-elimination brackets are supported");
    if (t.status !== "open") throw conflict("The bracket can only be generated while the tournament is open");
    const [[{ n }]] = await conn.execute("SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ?", [tournamentId]);
    if (Number(n) > 0) throw conflict("This tournament already has a bracket");

    // Seeded teams first (by seed), then unseeded by team id.
    const [teams] = await conn.execute(
        "SELECT team_id AS id FROM tournament_teams WHERE tournament_id = ? AND status = 'approved' ORDER BY seed IS NULL, seed, team_id",
        [tournamentId]
    );
    if (teams.length < 2) throw conflict("At least 2 approved teams are needed to generate a bracket");
    const plan = buildBracketPlan(teams.map((x) => x.id));

    // Insert from the final back to round 1 so next_match_id already exists;
    // within a round, top to bottom.
    const ids = [];
    for (let r = plan.totalRounds - 1; r >= 0; r--) {
        ids[r] = [];
        for (const m of plan.rounds[r]) {
            const [res] = await conn.execute(
                "INSERT INTO matches (tournament_id, round_number, team1_id, team2_id, winner_id, next_match_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [tournamentId, m.round, m.team1, m.team2, m.winner, m.next ? ids[r + 1][m.next.position] : null, m.status]
            );
            ids[r][m.position] = res.insertId;
        }
    }
    for (let i = 0; i < teams.length; i++) {
        await conn.execute("UPDATE tournament_teams SET seed = ? WHERE tournament_id = ? AND team_id = ?", [i + 1, tournamentId, teams[i].id]);
    }
    await conn.execute("UPDATE tournaments SET status = 'in_progress' WHERE tournament_id = ?", [tournamentId]);

    const summary = {
        teams: teams.length,
        matches: plan.rounds.reduce((sum, r) => sum + r.length, 0),
        byes: plan.rounds[0].filter((m) => m.isBye).length,
        rounds: plan.totalRounds
    };
    await logAction(userId, "bracket.generate", "tournament", tournamentId, { name: t.name, ...summary }, conn);
    return summary;
}

/** Save a result, advance the winner, and complete the tournament after the final. */
async function recordResult(conn, matchId, score1, score2, userId) {
    const [[found]] = await conn.execute("SELECT tournament_id FROM matches WHERE match_id = ?", [matchId]);
    if (!found) throw notFound("Match");
    const tournamentId = found.tournament_id;
    // Lock the tournament first: serializes all result entry in it.
    const [[t]] = await conn.execute("SELECT status FROM tournaments WHERE tournament_id = ? FOR UPDATE", [tournamentId]);
    if (t.status !== "in_progress") throw conflict("Results can only be entered while the tournament is in progress");

    const [[m]] = await conn.execute(
        "SELECT team1_id AS team1, team2_id AS team2, next_match_id AS nextMatchId, status FROM matches WHERE match_id = ? FOR UPDATE",
        [matchId]
    );
    if (m.status === "completed") throw conflict("This match already has a result");
    if (!m.team1 || !m.team2) throw conflict("Both teams must be known before a result can be entered");

    const winnerId = decideWinner(m.team1, m.team2, score1, score2);
    await conn.execute("UPDATE matches SET score1 = ?, score2 = ?, winner_id = ?, status = 'completed' WHERE match_id = ?", [score1, score2, winnerId, matchId]);

    let slot = null;
    if (m.nextMatchId) {
        const [feeders] = await conn.execute("SELECT match_id FROM matches WHERE next_match_id = ?", [m.nextMatchId]);
        slot = winnerSlot(feeders.map((f) => f.match_id), matchId);
        const [[next]] = await conn.execute("SELECT team1_id AS team1, team2_id AS team2, status FROM matches WHERE match_id = ? FOR UPDATE", [m.nextMatchId]);
        if (next.status === "completed") throw conflict("The next match has already been played");
        if (next[slot] !== null && next[slot] !== winnerId) throw conflict("The next match slot is already filled");
        // Two fixed statements: the column name never comes from input.
        const sql = slot === "team1" ? "UPDATE matches SET team1_id = ? WHERE match_id = ?" : "UPDATE matches SET team2_id = ? WHERE match_id = ?";
        await conn.execute(sql, [winnerId, m.nextMatchId]);
    } else {
        await conn.execute("UPDATE tournaments SET status = 'completed' WHERE tournament_id = ?", [tournamentId]);
    }
    const result = { matchId, winnerId, advancedTo: m.nextMatchId, slot, tournamentCompleted: !m.nextMatchId };
    await logAction(userId, "match.result", "match", matchId, { tournamentId, score1, score2, winnerId, advancedTo: m.nextMatchId }, conn);
    return result;
}

// ===========================================================================
// Routes
// ===========================================================================
const router = express.Router();
router.use(["/tournaments", "/matches"], requireLogin);

const name = z.string({ error: "Name is required" }).trim().min(3, "Name must be at least 3 characters").max(100, "Name must be at most 100 characters");
const maxTeams = z.coerce.number({ error: "Max teams must be a number" }).int("Max teams must be a whole number").min(2, "Max teams must be between 2 and 64").max(64, "Max teams must be between 2 and 64");
const teamParams = z.object({ id, teamId: id });

async function loadTournament(conn, tournamentId, lock = false) {
    const [[t]] = await conn.execute(
        `SELECT tn.tournament_id AS id, tn.name, tn.format, tn.max_teams AS maxTeams, tn.status, tn.start_date AS startDate,
                u.username AS createdBy
           FROM tournaments tn JOIN users u ON u.user_id = tn.created_by
          WHERE tn.tournament_id = ? ${lock ? "FOR UPDATE" : ""}`,
        [tournamentId]
    );
    if (!t) throw notFound("Tournament");
    return t;
}
async function loadRegistrations(tournamentId) {
    const [rows] = await pool.execute(
        `SELECT tm.team_id AS teamId, tm.name, tm.coach_id AS coachId, u.username AS coach, tt.status, tt.seed
           FROM tournament_teams tt JOIN teams tm ON tm.team_id = tt.team_id JOIN users u ON u.user_id = tm.coach_id
          WHERE tt.tournament_id = ?
          ORDER BY FIELD(tt.status, 'approved', 'pending', 'rejected'), tt.seed IS NULL, tt.seed, tm.name`,
        [tournamentId]
    );
    return rows;
}
async function approvedCount(conn, tournamentId) {
    const [[{ n }]] = await conn.execute("SELECT COUNT(*) AS n FROM tournament_teams WHERE tournament_id = ? AND status = 'approved'", [tournamentId]);
    return Number(n);
}

router.get(
    "/tournaments",
    validate({ query: z.object({ status: z.enum(["open", "in_progress", "completed"]).optional() }) }),
    async (req, res) => {
        const { status } = req.valid.query;
        const [rows] = await pool.execute(
            `SELECT tn.tournament_id AS id, tn.name, tn.max_teams AS maxTeams, tn.status, tn.start_date AS startDate, u.username AS createdBy,
                    SUM(tt.status = 'approved') AS approvedTeams, SUM(tt.status = 'pending') AS pendingTeams
               FROM tournaments tn
               JOIN users u ON u.user_id = tn.created_by
               LEFT JOIN tournament_teams tt ON tt.tournament_id = tn.tournament_id
              ${status ? "WHERE tn.status = ?" : ""}
              GROUP BY tn.tournament_id, u.username
              ORDER BY FIELD(tn.status, 'in_progress', 'open', 'completed'), tn.start_date`,
            status ? [status] : []
        );
        res.json({ tournaments: rows.map((r) => ({ ...r, approvedTeams: Number(r.approvedTeams || 0), pendingTeams: Number(r.pendingTeams || 0) })) });
    }
);

router.get("/tournaments/:id", validate({ params: idParams }), async (req, res) => {
    const t = await loadTournament(pool, req.valid.params.id);
    const teams = await loadRegistrations(t.id);
    const [[{ n }]] = await pool.execute("SELECT COUNT(*) AS n FROM matches WHERE tournament_id = ?", [t.id]);
    // The coach's teams that aren't registered yet (for the register form).
    const [myEligibleTeams] = await pool.execute(
        "SELECT team_id AS id, name FROM teams WHERE coach_id = ? AND team_id NOT IN (SELECT team_id FROM tournament_teams WHERE tournament_id = ?) ORDER BY name",
        [req.user.id, t.id]
    );
    res.json({
        tournament: { ...t, approvedTeams: teams.filter((x) => x.status === "approved").length },
        teams,
        hasBracket: Number(n) > 0,
        myEligibleTeams
    });
});

router.post(
    "/tournaments",
    requireRole("moderator"),
    validate({ body: z.object({ name, startDate: futureDate, maxTeams }) }),
    async (req, res) => {
        const { name: tName, startDate, maxTeams: max } = req.body;
        const newId = await withTransaction(async (conn) => {
            const [r] = await conn.execute(
                "INSERT INTO tournaments (created_by, name, format, max_teams, status, start_date) VALUES (?, ?, 'single_elimination', ?, 'open', ?)",
                [req.user.id, tName, max, startDate]
            );
            await logAction(req.user.id, "tournament.create", "tournament", r.insertId, { name: tName, maxTeams: max, startDate }, conn);
            return r.insertId;
        });
        res.status(201).json({ tournament: await loadTournament(pool, newId) });
    }
);

router.patch(
    "/tournaments/:id",
    requireRole("moderator"),
    validate({ params: idParams, body: z.object({ name: name.optional(), startDate: futureDate.optional(), maxTeams: maxTeams.optional() }) }),
    async (req, res) => {
        await withTransaction(async (conn) => {
            const t = await loadTournament(conn, req.valid.params.id, true);
            if (t.status !== "open") throw conflict("Only open tournaments can be edited");
            const next = { name: req.body.name ?? t.name, startDate: req.body.startDate ?? t.startDate, maxTeams: req.body.maxTeams ?? t.maxTeams };
            const approved = await approvedCount(conn, t.id);
            if (next.maxTeams < approved) throw badRequest("Validation failed", { maxTeams: `${approved} teams are already approved` });
            await conn.execute("UPDATE tournaments SET name = ?, start_date = ?, max_teams = ? WHERE tournament_id = ?", [next.name, next.startDate, next.maxTeams, t.id]);
            await logAction(req.user.id, "tournament.update", "tournament", t.id, next, conn);
        });
        res.json({ tournament: await loadTournament(pool, req.valid.params.id) });
    }
);

router.delete("/tournaments/:id", requireRole("moderator"), validate({ params: idParams }), async (req, res) => {
    await withTransaction(async (conn) => {
        const t = await loadTournament(conn, req.valid.params.id, true);
        // Unlink matches first: they reference each other through next_match_id.
        await conn.execute("UPDATE matches SET next_match_id = NULL WHERE tournament_id = ?", [t.id]);
        await conn.execute("DELETE FROM matches WHERE tournament_id = ?", [t.id]);
        await conn.execute("DELETE FROM tournaments WHERE tournament_id = ?", [t.id]);
        await logAction(req.user.id, "tournament.delete", "tournament", t.id, { name: t.name }, conn);
    });
    res.status(204).end();
});

// ---- Registrations ------------------------------------------------------------------
router.get("/tournaments/:id/teams", validate({ params: idParams }), async (req, res) => {
    const t = await loadTournament(pool, req.valid.params.id);
    res.json({ teams: await loadRegistrations(t.id) });
});

router.post(
    "/tournaments/:id/teams",
    requireRole("coach"),
    validate({ params: idParams, body: z.object({ teamId: id }) }),
    async (req, res) => {
        const { teamId } = req.body;
        await withTransaction(async (conn) => {
            const t = await loadTournament(conn, req.valid.params.id, true);
            if (t.status !== "open") throw conflict("Registration is closed for this tournament");
            const [[team]] = await conn.execute("SELECT name, coach_id AS coachId FROM teams WHERE team_id = ?", [teamId]);
            if (!team) throw notFound("Team");
            if (team.coachId !== req.user.id && req.user.role !== "admin") throw forbidden("You can only register teams you coach");
            if ((await approvedCount(conn, t.id)) >= t.maxTeams) throw conflict("This tournament is full");
            const [[dup]] = await conn.execute("SELECT 1 AS x FROM tournament_teams WHERE tournament_id = ? AND team_id = ?", [t.id, teamId]);
            if (dup) throw conflict("This team is already registered");
            await conn.execute("INSERT INTO tournament_teams (tournament_id, team_id, status) VALUES (?, ?, 'pending')", [t.id, teamId]);
            await logAction(req.user.id, "tournament.register", "tournament", t.id, { teamId, team: team.name }, conn);
        });
        res.status(201).json({ registration: { teamId, status: "pending" } });
    }
);

router.delete("/tournaments/:id/teams/:teamId", validate({ params: teamParams }), async (req, res) => {
    const { id: tournamentId, teamId } = req.valid.params;
    await withTransaction(async (conn) => {
        const t = await loadTournament(conn, tournamentId, true);
        if (t.status !== "open") throw conflict("Registrations cannot change after the bracket is generated");
        const [[team]] = await conn.execute("SELECT coach_id AS coachId FROM teams WHERE team_id = ?", [teamId]);
        if (!team) throw notFound("Team");
        if (team.coachId !== req.user.id && !isStaff(req.user)) throw forbidden();
        const [r] = await conn.execute("DELETE FROM tournament_teams WHERE tournament_id = ? AND team_id = ?", [tournamentId, teamId]);
        if (!r.affectedRows) throw notFound("Registration");
        await logAction(req.user.id, "tournament.withdraw", "tournament", tournamentId, { teamId }, conn);
    });
    res.status(204).end();
});

router.patch(
    "/tournaments/:id/teams/:teamId",
    requireRole("moderator"),
    validate({ params: teamParams, body: z.object({ status: z.enum(["approved", "rejected"], { error: "Status must be approved or rejected" }) }) }),
    async (req, res) => {
        const { id: tournamentId, teamId } = req.valid.params;
        const { status } = req.body;
        await withTransaction(async (conn) => {
            // Lock the tournament so two moderators can't both fill the last spot.
            const t = await loadTournament(conn, tournamentId, true);
            if (t.status !== "open") throw conflict("Registrations can only change while the tournament is open");
            const [[reg]] = await conn.execute(
                "SELECT tt.status, tm.name FROM tournament_teams tt JOIN teams tm ON tm.team_id = tt.team_id WHERE tt.tournament_id = ? AND tt.team_id = ? FOR UPDATE",
                [tournamentId, teamId]
            );
            if (!reg) throw notFound("Registration");
            if (reg.status === status) throw conflict(`This team is already ${status}`);
            if (status === "approved" && (await approvedCount(conn, tournamentId)) >= t.maxTeams) throw conflict(`The tournament is full (${t.maxTeams} teams)`);
            const sql = status === "approved"
                ? "UPDATE tournament_teams SET status = 'approved' WHERE tournament_id = ? AND team_id = ?"
                : "UPDATE tournament_teams SET status = 'rejected', seed = NULL WHERE tournament_id = ? AND team_id = ?";
            await conn.execute(sql, [tournamentId, teamId]);
            await logAction(req.user.id, `tournament.team_${status}`, "tournament", tournamentId, { teamId, team: reg.name }, conn);
        });
        res.json({ registration: { teamId, status } });
    }
);

router.put(
    "/tournaments/:id/seeds",
    requireRole("moderator"),
    validate({
        params: idParams,
        body: z.object({ seeds: z.array(z.object({ teamId: id, seed: z.coerce.number().int().min(1).max(64).nullable() })).min(1).max(64) })
    }),
    async (req, res) => {
        const { seeds } = req.body;
        const used = seeds.map((s) => s.seed).filter((s) => s !== null);
        if (new Set(used).size !== used.length) throw badRequest("Validation failed", { seeds: "Each seed number can only be used once" });
        await withTransaction(async (conn) => {
            const t = await loadTournament(conn, req.valid.params.id, true);
            if (t.status !== "open") throw conflict("Seeds can only change before the bracket is generated");
            const [approved] = await conn.execute("SELECT team_id FROM tournament_teams WHERE tournament_id = ? AND status = 'approved'", [t.id]);
            const approvedIds = new Set(approved.map((r) => r.team_id));
            for (const s of seeds) {
                if (!approvedIds.has(s.teamId)) throw badRequest("Validation failed", { seeds: `Team ${s.teamId} is not approved` });
                if (s.seed !== null && s.seed > t.maxTeams) throw badRequest("Validation failed", { seeds: `Seeds must be between 1 and ${t.maxTeams}` });
            }
            await conn.execute("UPDATE tournament_teams SET seed = NULL WHERE tournament_id = ?", [t.id]);
            for (const s of seeds) {
                await conn.execute("UPDATE tournament_teams SET seed = ? WHERE tournament_id = ? AND team_id = ?", [s.seed, t.id, s.teamId]);
            }
            await logAction(req.user.id, "tournament.seeds", "tournament", t.id, { seeds }, conn);
        });
        res.json({ ok: true });
    }
);

// ---- Bracket and results ---------------------------------------------------------------
router.get("/tournaments/:id/bracket", validate({ params: idParams }), async (req, res) => {
    const t = await loadTournament(pool, req.valid.params.id);
    const [matches] = await pool.execute(
        `SELECT m.match_id AS id, m.round_number AS round, m.status,
                m.team1_id AS team1Id, t1.name AS team1Name, s1.seed AS team1Seed, m.score1,
                m.team2_id AS team2Id, t2.name AS team2Name, s2.seed AS team2Seed, m.score2,
                m.winner_id AS winnerId, m.next_match_id AS nextMatchId
           FROM matches m
           LEFT JOIN teams t1 ON t1.team_id = m.team1_id
           LEFT JOIN teams t2 ON t2.team_id = m.team2_id
           LEFT JOIN tournament_teams s1 ON s1.tournament_id = m.tournament_id AND s1.team_id = m.team1_id
           LEFT JOIN tournament_teams s2 ON s2.tournament_id = m.tournament_id AND s2.team_id = m.team2_id
          WHERE m.tournament_id = ? ORDER BY m.round_number, m.match_id`,
        [t.id]
    );
    const totalRounds = Math.max(0, ...matches.map((m) => m.round));
    const rounds = Array.from({ length: totalRounds }, (_, i) => ({
        round: i + 1,
        name: roundName(i + 1, totalRounds),
        matches: matches
            .filter((m) => m.round === i + 1)
            .map((m) => ({ ...m, isBye: m.status === "completed" && (!m.team1Id || !m.team2Id) }))
    }));
    res.json({ tournament: t, rounds });
});

router.post("/tournaments/:id/bracket/generate", requireRole("moderator"), validate({ params: idParams }), async (req, res) => {
    const bracket = await withTransaction((conn) => generateBracket(conn, req.valid.params.id, req.user.id));
    res.status(201).json({ bracket });
});

const score = (label) => z.coerce.number({ error: `${label} must be a number` }).int(`${label} must be a whole number`).min(0, `${label} must be between 0 and 99`).max(99, `${label} must be between 0 and 99`);

router.patch(
    "/matches/:id/result",
    requireRole("moderator"),
    validate({
        params: idParams,
        body: z.object({ score1: score("Score 1"), score2: score("Score 2") }).refine((v) => v.score1 !== v.score2, { message: "A match cannot end in a tie", path: ["score2"] })
    }),
    async (req, res) => {
        const { score1, score2 } = req.body;
        const result = await withTransaction((conn) => recordResult(conn, req.valid.params.id, score1, score2, req.user.id));
        res.json({ result });
    }
);

module.exports = router;
