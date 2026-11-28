-- One shared difficulty for new Chicken games. Existing wagers retain their terms.
CREATE TABLE demo_chicken_config (
 id smallint PRIMARY KEY CHECK (id = 1),
 difficulty text NOT NULL CHECK (difficulty IN ('Easy','Medium','Hard','Hardcore')),
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO demo_chicken_config(id,difficulty) VALUES(1,'Hard');
