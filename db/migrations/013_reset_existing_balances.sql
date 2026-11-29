-- One-time adjustment for registered accounts; serialize with game transactions.
SELECT id FROM demo_treasury WHERE id=1 FOR UPDATE;
ALTER TABLE demo_wallet_events DROP CONSTRAINT demo_wallet_events_kind_check;
ALTER TABLE demo_wallet_events ADD CONSTRAINT demo_wallet_events_kind_check CHECK (kind IN ('initial','stake','payout','refund','adjustment'));
CREATE TEMP TABLE jetx_balance_adjustment ON COMMIT DROP AS
 SELECT a.player_id, COALESCE(w.balance,0)::bigint AS previous_balance
 FROM demo_accounts a LEFT JOIN demo_shared_wallets w ON w.player_id=a.player_id;
INSERT INTO demo_wallets(player_id,game,balance)
 SELECT player_id,'skyjet',0 FROM jetx_balance_adjustment
 ON CONFLICT(player_id,game) DO NOTHING;
INSERT INTO demo_shared_wallets(player_id,balance)
 SELECT player_id,10000000 FROM jetx_balance_adjustment WHERE true
 ON CONFLICT(player_id) DO UPDATE SET balance=EXCLUDED.balance;
INSERT INTO demo_wallet_events(operation_id,player_id,game,kind,amount,balance_after)
 SELECT gen_random_uuid(),player_id,'skyjet','adjustment',10000000-previous_balance,10000000
 FROM jetx_balance_adjustment WHERE previous_balance<>10000000;
