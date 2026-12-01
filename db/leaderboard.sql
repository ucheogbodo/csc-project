-- *** Uche Ogbodo
-- *** Leaderboard (LEFT JOIN + GROUP BY + ORDER BY)
 
USE esports_platform;
 
-- Wins = number of matches a team won.
-- LEFT JOIN keeps teams with no wins (they show 0).
SELECT t.name,
       COUNT(m.match_id) AS wins
FROM teams t
LEFT JOIN matches m ON m.winner_id = t.team_id
GROUP BY t.team_id, t.name
ORDER BY wins DESC, t.name;
 
-- Same idea, plus games played (a subquery counts each team's finished matches).
SELECT t.name,
       (SELECT COUNT(*) FROM matches p
         WHERE p.status = 'completed'
           AND (p.team1_id = t.team_id OR p.team2_id = t.team_id)) AS played,
       COUNT(m.match_id) AS wins
FROM teams t
LEFT JOIN matches m ON m.winner_id = t.team_id
GROUP BY t.team_id, t.name
ORDER BY wins DESC, t.name;
