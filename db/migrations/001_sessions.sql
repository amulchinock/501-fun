CREATE TABLE sessions (
  id text PRIMARY KEY,
  date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL CHECK (status IN ('active', 'completed')),
  video_url text
);

CREATE TABLE players (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  photo_url text NOT NULL DEFAULT 'profile.png'
);

CREATE TABLE session_players (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id text NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  player_id text NOT NULL REFERENCES players(id),
  game_score integer NOT NULL DEFAULT 0 CHECK (game_score >= 0),
  UNIQUE (session_id, player_id)
);

CREATE INDEX session_players_player_id_idx ON session_players(player_id);
