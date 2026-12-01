-- Author: Uche Ogbodo
-- AI Notice: I used an LLM of choice to help generate a password hash. This was a security vulnerability I encountered and wanted a way to safely store user passwords.
-- Sample data. Run after schema_studio.sql, on empty tables.
-- All seeded users share the test password: Password123! (bcrypt hash below).

INSERT INTO users (user_id, username, email, password_hash, role) VALUES
(1, 'admin', 'admin@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'admin'),
(2, 'mod_alex', 'alex@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'moderator'),
(3, 'coach_maria', 'maria@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'coach'),
(4, 'coach_james', 'james@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'coach'),
(5, 'coach_priya', 'priya@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'coach'),
(6, 'coach_leo', 'leo@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'coach'),
(7, 'blaze', 'blaze@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(8, 'nova', 'nova@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(9, 'ember', 'ember@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(10, 'spark', 'spark@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(11, 'fang', 'fang@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(12, 'howl', 'howl@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(13, 'shade', 'shade@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(14, 'luna', 'luna@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(15, 'anvil', 'anvil@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(16, 'forge', 'forge@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(17, 'bolt', 'bolt@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(18, 'titan', 'titan@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(19, 'glitch', 'glitch@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(20, 'pixel', 'pixel@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(21, 'neon', 'neon@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(22, 'volt', 'volt@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(23, 'rookie1', 'rookie1@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player'),
(24, 'rookie2', 'rookie2@esports.test', '$2b$10$Qe2/jzFkQceQB0Y9Ez30c.XNtSU.qhwMU.TUeTvl.bcR7kB.wKqE.', 'player');

INSERT INTO teams (team_id, coach_id, name, max_roster_size) VALUES
(1, 3, 'Phoenix Rising', 7),
(2, 4, 'Shadow Wolves', 7),
(3, 5, 'Iron Titans', 7),
(4, 6, 'Neon Knights', 7);

INSERT INTO team_members (team_id, user_id, status, member_role) VALUES
(1, 7, 'accepted', 'starter'),
(1, 8, 'accepted', 'starter'),
(1, 9, 'accepted', 'substitute'),
(1, 10, 'accepted', 'substitute'),
(2, 11, 'accepted', 'starter'),
(2, 12, 'accepted', 'starter'),
(2, 13, 'accepted', 'substitute'),
(2, 14, 'accepted', 'substitute'),
(3, 15, 'accepted', 'starter'),
(3, 16, 'accepted', 'starter'),
(3, 17, 'accepted', 'substitute'),
(3, 18, 'accepted', 'substitute'),
(4, 19, 'accepted', 'starter'),
(4, 20, 'accepted', 'starter'),
(4, 21, 'accepted', 'substitute'),
(4, 22, 'accepted', 'substitute'),
(1, 23, 'pending', 'substitute'),
(2, 24, 'pending', 'substitute'),
(3, 23, 'rejected', 'substitute');

INSERT INTO tournaments (tournament_id, created_by, name, format, max_teams, status, start_date) VALUES
(1, 2, 'Fall Classic', 'single_elimination', 4, 'completed', '2026-09-15'),
(2, 2, 'Winter Showdown', 'single_elimination', 4, 'in_progress', '2026-11-20'),
(3, 2, 'Spring Open', 'single_elimination', 8, 'open', '2027-03-10');

INSERT INTO tournament_teams (tournament_id, team_id, status, seed) VALUES
(1, 1, 'approved', 1),
(1, 2, 'approved', 2),
(1, 3, 'approved', 3),
(1, 4, 'approved', 4),
(2, 2, 'approved', 1),
(2, 1, 'approved', 2),
(2, 4, 'approved', 3),
(2, 3, 'approved', 4),
(3, 2, 'approved', NULL),
(3, 1, 'pending', NULL),
(3, 3, 'pending', NULL);

-- Each final is inserted first so the semifinals can point to it with next_match_id.
-- Fall Classic (completed)
INSERT INTO matches (match_id, tournament_id, round_number, team1_id, team2_id, score1, score2, winner_id, next_match_id, status) VALUES
(1, 1, 2, 1, 2, 3, 1, 1, NULL, 'completed');
INSERT INTO matches (match_id, tournament_id, round_number, team1_id, team2_id, score1, score2, winner_id, next_match_id, status) VALUES
(2, 1, 1, 1, 4, 2, 0, 1, 1, 'completed'),
(3, 1, 1, 2, 3, 2, 1, 2, 1, 'completed');

-- Winter Showdown (in progress: one semifinal played, one still to play)
INSERT INTO matches (match_id, tournament_id, round_number, team1_id, team2_id, score1, score2, winner_id, next_match_id, status) VALUES
(4, 2, 2, 2, NULL, NULL, NULL, NULL, NULL, 'scheduled');
INSERT INTO matches (match_id, tournament_id, round_number, team1_id, team2_id, score1, score2, winner_id, next_match_id, status) VALUES
(5, 2, 1, 2, 3, 2, 1, 2, 4, 'completed'),
(6, 2, 1, 1, 4, NULL, NULL, NULL, 4, 'scheduled');

INSERT INTO audit_log (user_id, action) VALUES
(2, 'Created tournament Fall Classic'),
(2, 'Created tournament Winter Showdown'),
(2, 'Approved Shadow Wolves for Winter Showdown'),
(1, 'Changed role of coach_leo to coach');
