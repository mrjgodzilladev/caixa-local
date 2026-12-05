ALTER TABLE debts ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE debts ADD COLUMN note TEXT NOT NULL DEFAULT '';
ALTER TABLE debts ADD COLUMN installment_count INTEGER NOT NULL DEFAULT 1 CHECK(installment_count BETWEEN 1 AND 120 AND installment_count<=amount);

CREATE TABLE budgets (
  month TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 99999999999),
  PRIMARY KEY(month,category_id)
) STRICT;

CREATE TABLE goals (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 99999999999),
  due TEXT,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1))
) STRICT;
CREATE TABLE goal_contributions (
  id TEXT PRIMARY KEY,
  goal_id INTEGER NOT NULL REFERENCES goals(id),
  amount INTEGER NOT NULL CHECK(amount BETWEEN -99999999999 AND 99999999999 AND amount<>0),
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX goal_contributions_goal ON goal_contributions(goal_id,date DESC,id);
