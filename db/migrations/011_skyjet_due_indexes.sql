-- Support selective settlement of open SkyJet wagers.
CREATE INDEX IF NOT EXISTS demo_skyjet_open_crash_due ON demo_skyjet_bets(crash_at) WHERE status='open';
CREATE INDEX IF NOT EXISTS demo_skyjet_open_auto_due ON demo_skyjet_bets((flight_start + ln(auto_target) / .00006)) WHERE status='open' AND auto_target > 0;
