-- Author: Uche Ogbodo

-- 1. USERS: everyone who has an account. The role decides what they can do.
CREATE TABLE users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(30) NOT NULL UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('player','coach','moderator','admin') NOT NULL DEFAULT 'player',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. TEAMS: each team is run by one coach (one user can coach many teams).
CREATE TABLE teams (
  team_id INT AUTO_INCREMENT PRIMARY KEY,
  coach_id INT NOT NULL,
  name VARCHAR(60) NOT NULL UNIQUE,
  max_roster_size INT NOT NULL DEFAULT 7 CHECK (max_roster_size BETWEEN 1 AND 15),
  FOREIGN KEY (coach_id) REFERENCES users(user_id)
);

-- 3. TEAM_MEMBERS: links users to teams (many-to-many).
-- A user can apply to many teams, and a team has many users.
-- The primary key is the pair (team_id, user_id), so nobody can apply twice.
CREATE TABLE team_members (
  team_id INT NOT NULL,
  user_id INT NOT NULL,
  status ENUM('pending','accepted','rejected') NOT NULL DEFAULT 'pending',
  member_role ENUM('starter','substitute') NOT NULL DEFAULT 'substitute',
  PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (team_id) REFERENCES teams(team_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);

-- 4. TOURNAMENTS: a competition created by a moderator.
CREATE TABLE tournaments (
  tournament_id INT AUTO_INCREMENT PRIMARY KEY,
  created_by INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  format ENUM('single_elimination','double_elimination','round_robin') NOT NULL,
  max_teams INT NOT NULL CHECK (max_teams >= 2),
  status ENUM('open','in_progress','completed') NOT NULL DEFAULT 'open',
  start_date DATE NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(user_id)
);

-- 5. TOURNAMENT_TEAMS: links teams to tournaments (many-to-many).
CREATE TABLE tournament_teams (
  tournament_id INT NOT NULL,
  team_id INT NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  seed INT NULL,
  PRIMARY KEY (tournament_id, team_id),
  FOREIGN KEY (tournament_id) REFERENCES tournaments(tournament_id) ON DELETE CASCADE,
  FOREIGN KEY (team_id) REFERENCES teams(team_id) ON DELETE CASCADE
);

-- 6. MATCHES: one game between two teams inside a tournament.
-- next_match_id points to the match the winner moves on to (the bracket).
-- Team columns can be NULL while we wait for earlier rounds to finish.
CREATE TABLE matches (
  match_id INT AUTO_INCREMENT PRIMARY KEY,
  tournament_id INT NOT NULL,
  round_number INT NOT NULL,
  team1_id INT NULL,
  team2_id INT NULL,
  score1 INT NULL,
  score2 INT NULL,
  winner_id INT NULL,
  next_match_id INT NULL,
  status ENUM('scheduled','completed','disputed') NOT NULL DEFAULT 'scheduled',
  CHECK (team1_id <> team2_id),
  FOREIGN KEY (tournament_id) REFERENCES tournaments(tournament_id) ON DELETE CASCADE,
  FOREIGN KEY (team1_id) REFERENCES teams(team_id),
  FOREIGN KEY (team2_id) REFERENCES teams(team_id),
  FOREIGN KEY (winner_id) REFERENCES teams(team_id),
  FOREIGN KEY (next_match_id) REFERENCES matches(match_id)
);

-- 7. AUDIT_LOG: a simple record of who did what, and when.
-- If a user is deleted, the log entry stays and user_id becomes NULL.
CREATE TABLE audit_log (
  log_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  action VARCHAR(100) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
);
