-- Temporary authorisation for synthetic players, never usable as account sessions.
CREATE TABLE demo_load_runs (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES demo_accounts(player_id),
 state text NOT NULL CHECK(state IN ('active','stopped')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 player_count integer NOT NULL DEFAULT 0 CHECK(player_count BETWEEN 0 AND 1000)
);
CREATE INDEX demo_load_runs_owner ON demo_load_runs(owner_id,state);
CREATE TABLE demo_load_players (
 token_hash text PRIMARY KEY,
 player_id uuid NOT NULL UNIQUE,
 run_id uuid NOT NULL REFERENCES demo_load_runs(id) ON DELETE CASCADE
);
