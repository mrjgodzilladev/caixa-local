CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  opening INTEGER NOT NULL DEFAULT 0 CHECK(opening BETWEEN -99999999999 AND 99999999999),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
) STRICT;
INSERT INTO accounts(id,name) VALUES (1,'Caixa principal');

ALTER TABLE movements ADD COLUMN account_id INTEGER REFERENCES accounts(id);
ALTER TABLE movements ADD COLUMN expense_type TEXT CHECK(expense_type IS NULL OR (expense_type IN ('fixed','variable') AND kind='expense'));
UPDATE movements SET account_id=1;
CREATE INDEX movements_account_date ON movements(coalesce(account_id,1),date DESC,id DESC);

CREATE TABLE transfers (
  id TEXT PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES accounts(id),
  target_id INTEGER NOT NULL REFERENCES accounts(id),
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 99999999999),
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  CHECK (source_id<>target_id)
) STRICT;
CREATE INDEX transfers_date ON transfers(date DESC,id DESC);
