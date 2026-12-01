//*** Daniel Jackson
//*** Database Management Systems
//*** December 3, 2026
//*** Final Project: E-Sports Tournament Platform (server tier).
//***   teams.js handles /api/teams: teams, rosters and player applications.

/**
 * teams.js: /api/teams. Teams, rosters and applications.
 *
 *   GET    /                          list (?search=&mine=1)
 *   GET    /:id                       detail + roster + my membership + tournaments
 *   GET    /:id/members               roster (pending/rejected visible to the coach only)
 *   POST   /                          coach: create (you become the coach)
 *   PATCH  /:id                       owner: { name?, maxRosterSize? }
 *   DELETE /:id                       owner (blocked if the team played matches)
 *   POST   /:id/apply                 player/coach: apply
 *   DELETE /:id/apply                 withdraw an application or leave the team
 *   PATCH  /:id/members/:userId       owner: { status: accepted | rejected }
 *   PATCH  /:id/members/:userId/role  owner: { memberRole: starter | substitute }
 *   DELETE /:id/members/:userId       owner: remove a member
 *
 * Rules (enforced in transactions with row locks):
 *   - accepted members never exceed max_roster_size
 *   - a user is an accepted member of at most one team
 *   - only the team's coach (or an admin) manages it
 */
const express = require("express");
const { pool, withTransaction } = require("./mysql");
const { z, HttpError, badRequest, forbidden, notFound, conflict, validate, id, idParams, requireLogin, requireRole, logAction } = require("./lib");

const router = express.Router();
router.use(requireLogin);

const teamName = z.string({ error: "Team name is required" }).trim().min(3, "Team name must be at least 3 characters").max(60, "Team name must be at most 60 characters");
const rosterSize = z.coerce.number({ error: "Roster size must be a number" }).int("Roster size must be a whole number").min(1, "Roster size must be between 1 and 15").max(15, "Roster size must be between 1 and 15");
const memberParams = z.object({ id, userId: id });
// Team names are UNIQUE: turn the duplicate-key error into a field error.
const nameTaken = (err) => {
    if (err.code === "ER_DUP_ENTRY") throw new HttpError(409, "A team with that name already exists", { name: "This name is taken" });
    throw err;
};

// ---- Helpers -----------------------------------------------------------------------
async function loadTeam(conn, teamId, lock = false) {
    const [[team]] = await conn.execute(
        `SELECT team_id AS id, name, coach_id AS coachId, max_roster_size AS maxRosterSize FROM teams WHERE team_id = ? ${lock ? "FOR UPDATE" : ""}`,
        [teamId]
    );
    if (!team) throw notFound("Team");
    return team;
}
const canManage = (user, team) => user.role === "admin" || team.coachId === user.id;
function assertCanManage(user, team) {
    if (!canManage(user, team)) throw forbidden("Only this team's coach can do that");
}
/** Roster rows; pending/rejected applicants only when includeAll (the coach). */
async function loadMembers(teamId, includeAll) {
    const [rows] = await pool.execute(
        `SELECT u.user_id AS userId, u.username, tm.status, tm.member_role AS memberRole
           FROM team_members tm JOIN users u ON u.user_id = tm.user_id
          WHERE tm.team_id = ? ${includeAll ? "" : "AND tm.status = 'accepted'"}
          ORDER BY FIELD(tm.status, 'accepted', 'pending', 'rejected'), FIELD(tm.member_role, 'starter', 'substitute'), u.username`,
        [teamId]
    );
    return rows;
}
async function acceptedCount(conn, teamId) {
    const [[{ n }]] = await conn.execute("SELECT COUNT(*) AS n FROM team_members WHERE team_id = ? AND status = 'accepted'", [teamId]);
    return Number(n);
}

// ---- Routes --------------------------------------------------------------------------
router.get(
    "/",
    validate({ query: z.object({ search: z.string().trim().max(60).optional(), mine: z.enum(["0", "1"]).optional() }) }),
    async (req, res) => {
        const { search, mine } = req.valid.query;
        const where = [];
        const params = [];
        if (search) { where.push("t.name LIKE ?"); params.push(`%${search}%`); }
        if (mine === "1") { where.push("t.coach_id = ?"); params.push(req.user.id); }
        const [rows] = await pool.execute(
            `SELECT t.team_id AS id, t.name, t.max_roster_size AS maxRosterSize, t.coach_id AS coachId, u.username AS coach,
                    (SELECT COUNT(*) FROM team_members m WHERE m.team_id = t.team_id AND m.status = 'accepted') AS memberCount
               FROM teams t JOIN users u ON u.user_id = t.coach_id
               ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY t.name`,
            params
        );
        res.json({ teams: rows.map((r) => ({ ...r, memberCount: Number(r.memberCount) })) });
    }
);

router.get("/:id", validate({ params: idParams }), async (req, res) => {
    const team = await loadTeam(pool, req.valid.params.id);
    const manage = canManage(req.user, team);
    const members = await loadMembers(team.id, manage);
    const [[coach]] = await pool.execute("SELECT username FROM users WHERE user_id = ?", [team.coachId]);
    const [[myMembership]] = await pool.execute(
        "SELECT status, member_role AS memberRole FROM team_members WHERE team_id = ? AND user_id = ?",
        [team.id, req.user.id]
    );
    const [tournaments] = await pool.execute(
        `SELECT tn.tournament_id AS id, tn.name, tt.status AS registrationStatus, tt.seed
           FROM tournament_teams tt JOIN tournaments tn ON tn.tournament_id = tt.tournament_id
          WHERE tt.team_id = ? ORDER BY tn.start_date DESC`,
        [team.id]
    );
    res.json({
        team: { ...team, coach: coach?.username, memberCount: members.filter((m) => m.status === "accepted").length },
        members,
        myMembership: myMembership || null,
        canManage: manage,
        tournaments
    });
});

router.get("/:id/members", validate({ params: idParams }), async (req, res) => {
    const team = await loadTeam(pool, req.valid.params.id);
    res.json({ members: await loadMembers(team.id, canManage(req.user, team)) });
});

router.post("/", requireRole("coach"), validate({ body: z.object({ name: teamName, maxRosterSize: rosterSize.default(7) }) }), async (req, res) => {
    const { name, maxRosterSize } = req.body;
    const team = await withTransaction(async (conn) => {
        const [r] = await conn.execute("INSERT INTO teams (coach_id, name, max_roster_size) VALUES (?, ?, ?)", [req.user.id, name, maxRosterSize]).catch(nameTaken);
        await logAction(req.user.id, "team.create", "team", r.insertId, { name, maxRosterSize }, conn);
        return { id: r.insertId, name, maxRosterSize, coachId: req.user.id };
    });
    res.status(201).json({ team });
});

router.patch(
    "/:id",
    validate({ params: idParams, body: z.object({ name: teamName.optional(), maxRosterSize: rosterSize.optional() }) }),
    async (req, res) => {
        const team = await withTransaction(async (conn) => {
            const t = await loadTeam(conn, req.valid.params.id, true);
            assertCanManage(req.user, t);
            const name = req.body.name ?? t.name;
            const maxRosterSize = req.body.maxRosterSize ?? t.maxRosterSize;
            const current = await acceptedCount(conn, t.id);
            if (maxRosterSize < current) throw badRequest("Validation failed", { maxRosterSize: `The team already has ${current} accepted members` });
            await conn.execute("UPDATE teams SET name = ?, max_roster_size = ? WHERE team_id = ?", [name, maxRosterSize, t.id]).catch(nameTaken);
            await logAction(req.user.id, "team.update", "team", t.id, { name, maxRosterSize }, conn);
            return { ...t, name, maxRosterSize };
        });
        res.json({ team });
    }
);

router.delete("/:id", validate({ params: idParams }), async (req, res) => {
    await withTransaction(async (conn) => {
        const t = await loadTeam(conn, req.valid.params.id, true);
        assertCanManage(req.user, t);
        const [[{ n }]] = await conn.execute("SELECT COUNT(*) AS n FROM matches WHERE ? IN (team1_id, team2_id, winner_id)", [t.id]);
        if (Number(n) > 0) throw conflict("This team has tournament matches and cannot be deleted");
        await conn.execute("DELETE FROM teams WHERE team_id = ?", [t.id]);
        await logAction(req.user.id, "team.delete", "team", t.id, { name: t.name }, conn);
    });
    res.status(204).end();
});

router.post("/:id/apply", requireRole("player", "coach"), validate({ params: idParams }), async (req, res) => {
    const userId = req.user.id;
    await withTransaction(async (conn) => {
        const team = await loadTeam(conn, req.valid.params.id, true);
        if (team.coachId === userId) throw badRequest("You coach this team; you cannot apply to it");
        // Lock this user's memberships so the "one team" check can't race.
        const [mine] = await conn.execute(
            "SELECT tm.team_id AS teamId, tm.status, t.name FROM team_members tm JOIN teams t ON t.team_id = tm.team_id WHERE tm.user_id = ? FOR UPDATE",
            [userId]
        );
        const onTeam = mine.find((m) => m.status === "accepted");
        if (onTeam) throw conflict(`You are already a member of ${onTeam.name}. Leave that team first.`);
        const existing = mine.find((m) => m.teamId === team.id);
        if (existing) throw conflict(existing.status === "pending" ? "You already applied to this team" : "Your application to this team was rejected");
        if ((await acceptedCount(conn, team.id)) >= team.maxRosterSize) throw conflict("This team's roster is full");
        await conn.execute("INSERT INTO team_members (team_id, user_id, status) VALUES (?, ?, 'pending')", [team.id, userId]);
        await logAction(userId, "team.apply", "team", team.id, { team: team.name }, conn);
    });
    res.status(201).json({ membership: { status: "pending", memberRole: "substitute" } });
});

router.delete("/:id/apply", validate({ params: idParams }), async (req, res) => {
    await withTransaction(async (conn) => {
        const team = await loadTeam(conn, req.valid.params.id);
        const [[row]] = await conn.execute("SELECT status FROM team_members WHERE team_id = ? AND user_id = ? FOR UPDATE", [team.id, req.user.id]);
        if (!row) throw notFound("Application");
        if (row.status === "rejected") throw conflict("A rejected application cannot be withdrawn");
        await conn.execute("DELETE FROM team_members WHERE team_id = ? AND user_id = ?", [team.id, req.user.id]);
        await logAction(req.user.id, row.status === "accepted" ? "team.leave" : "team.withdraw", "team", team.id, { team: team.name }, conn);
    });
    res.status(204).end();
});

router.patch(
    "/:id/members/:userId",
    validate({ params: memberParams, body: z.object({ status: z.enum(["accepted", "rejected"], { error: "Status must be accepted or rejected" }) }) }),
    async (req, res) => {
        const { id: teamId, userId } = req.valid.params;
        const { status } = req.body;
        await withTransaction(async (conn) => {
            // Locking the team row serializes roster changes, so the limit check can't race.
            const team = await loadTeam(conn, teamId, true);
            assertCanManage(req.user, team);
            const [[member]] = await conn.execute(
                "SELECT tm.status, u.username FROM team_members tm JOIN users u ON u.user_id = tm.user_id WHERE tm.team_id = ? AND tm.user_id = ? FOR UPDATE",
                [teamId, userId]
            );
            if (!member) throw notFound("Application");
            if (member.status === status) throw conflict(`This member is already ${status}`);
            if (status === "accepted") {
                if ((await acceptedCount(conn, teamId)) >= team.maxRosterSize) throw conflict(`Roster is full (${team.maxRosterSize} players)`);
                const [[elsewhere]] = await conn.execute(
                    "SELECT t.name FROM team_members tm JOIN teams t ON t.team_id = tm.team_id WHERE tm.user_id = ? AND tm.status = 'accepted' AND tm.team_id <> ? FOR UPDATE",
                    [userId, teamId]
                );
                if (elsewhere) throw conflict(`${member.username} is already on ${elsewhere.name}`);
                // Joining a team closes the player's other open applications.
                await conn.execute("UPDATE team_members SET status = 'rejected' WHERE user_id = ? AND team_id <> ? AND status = 'pending'", [userId, teamId]);
            }
            await conn.execute("UPDATE team_members SET status = ? WHERE team_id = ? AND user_id = ?", [status, teamId, userId]);
            await logAction(req.user.id, `team.member_${status}`, "team", teamId, { userId, username: member.username }, conn);
        });
        res.json({ member: { userId, status } });
    }
);

router.patch(
    "/:id/members/:userId/role",
    validate({ params: memberParams, body: z.object({ memberRole: z.enum(["starter", "substitute"], { error: "Role must be starter or substitute" }) }) }),
    async (req, res) => {
        const { id: teamId, userId } = req.valid.params;
        const { memberRole } = req.body;
        await withTransaction(async (conn) => {
            assertCanManage(req.user, await loadTeam(conn, teamId, true));
            const [[m]] = await conn.execute("SELECT status FROM team_members WHERE team_id = ? AND user_id = ? FOR UPDATE", [teamId, userId]);
            if (!m) throw notFound("Member");
            if (m.status !== "accepted") throw conflict("Only accepted members can be starters or substitutes");
            await conn.execute("UPDATE team_members SET member_role = ? WHERE team_id = ? AND user_id = ?", [memberRole, teamId, userId]);
            await logAction(req.user.id, "team.member_role", "team", teamId, { userId, memberRole }, conn);
        });
        res.json({ member: { userId, memberRole } });
    }
);

router.delete("/:id/members/:userId", validate({ params: memberParams }), async (req, res) => {
    const { id: teamId, userId } = req.valid.params;
    await withTransaction(async (conn) => {
        assertCanManage(req.user, await loadTeam(conn, teamId, true));
        const [r] = await conn.execute("DELETE FROM team_members WHERE team_id = ? AND user_id = ?", [teamId, userId]);
        if (!r.affectedRows) throw notFound("Member");
        await logAction(req.user.id, "team.member_removed", "team", teamId, { userId }, conn);
    });
    res.status(204).end();
});

module.exports = router;
