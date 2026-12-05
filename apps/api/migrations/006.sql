CREATE TABLE recurrences (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
  description TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 99999999999),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  start TEXT NOT NULL,
  finish TEXT CHECK(finish>=start),
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
) STRICT;

CREATE TABLE occurrences (
  rule_id INTEGER NOT NULL REFERENCES recurrences(id),
  date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
  description TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 99999999999),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  state TEXT NOT NULL CHECK(state IN ('realized','cancelled')),
  movement_id INTEGER UNIQUE REFERENCES movements(id),
  PRIMARY KEY(rule_id,date),
  CHECK((state='realized')=(movement_id IS NOT NULL))
) STRICT;
CREATE INDEX occurrences_date ON occurrences(date,rule_id);

CREATE TABLE scenarios (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  opening INTEGER NOT NULL CHECK(opening BETWEEN -99999999999 AND 99999999999),
  income INTEGER NOT NULL CHECK(income BETWEEN 0 AND 99999999999),
  expense INTEGER NOT NULL CHECK(expense BETWEEN 0 AND 99999999999),
  reduction INTEGER NOT NULL CHECK(reduction BETWEEN 0 AND expense),
  commitments INTEGER NOT NULL CHECK(commitments BETWEEN 0 AND 99999999999),
  months INTEGER NOT NULL CHECK(months BETWEEN 1 AND 120)
) STRICT;
