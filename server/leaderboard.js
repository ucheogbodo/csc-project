/**
 * Author: Uche Ogbodo
 * leaderboard.js: GET /api/leaderboard
 * Ranks teams by how many matches they have won.
 */
const express = require("express");
const { pool } = require("./mysql");
const { requireLogin } = require("./lib");

const router = express.Router();
router.use(requireLogin);

router.get("/", async (req, res, next) => {
    try {
        // Count each team's wins and finished matches
        const [rows] = await pool.execute(
            `SELECT t.team_id, t.name,
                    (SELECT COUNT(*) FROM matches p
                      WHERE p.status = 'completed'
                        AND (p.team1_id = t.team_id OR p.team2_id = t.team_id)) AS played,
                    COUNT(m.match_id) AS wins
             FROM teams t
             LEFT JOIN matches m ON m.winner_id = t.team_id
             GROUP BY t.team_id, t.name
             ORDER BY wins DESC, t.name`
        );

        // Add rank and losses
        const leaderboard = rows.map((r, i) => ({
            rank: i + 1,
            teamId: r.team_id,
            name: r.name,
            played: r.played,
            wins: r.wins,
            losses: r.played - r.wins
        }));
        res.json({ leaderboard });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
