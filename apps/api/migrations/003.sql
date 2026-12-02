CREATE TABLE ledger_ids (
  entity TEXT PRIMARY KEY,
  last_id INTEGER NOT NULL CHECK(last_id >= 0)
) STRICT;
INSERT INTO ledger_ids VALUES
  ('movements',(SELECT coalesce(max(id),0) FROM movements)),
  ('debts',(SELECT coalesce(max(id),0) FROM debts)),
  ('payments',(SELECT coalesce(max(id),0) FROM payments));
