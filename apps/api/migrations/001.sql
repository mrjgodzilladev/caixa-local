CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  admin INTEGER NOT NULL DEFAULT 0 CHECK(admin IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  theme TEXT NOT NULL DEFAULT 'system' CHECK(theme IN ('system','light','dark'))
) STRICT;

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE login_limits (
  address TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX login_expiry ON login_limits(expires);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1)),
  system INTEGER NOT NULL DEFAULT 0 CHECK(system IN (0,1))
) STRICT;
INSERT INTO categories(name, system) VALUES ('Pagamento de dívida',1);
INSERT INTO categories(name) VALUES ('Salário'),('Outras receitas'),('Moradia'),('Alimentação'),('Transporte'),('Saúde'),('Educação'),('Lazer'),('Outras despesas');

CREATE TABLE debts (
  id INTEGER PRIMARY KEY,
  creditor TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 99999999999),
  due TEXT NOT NULL
) STRICT;
CREATE INDEX debts_due ON debts(due);

CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('income','expense')),
  description TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 99999999999),
  date TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  note TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX movements_date ON movements(date DESC,id DESC);
CREATE INDEX movements_category ON movements(category_id,date);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  debt_id INTEGER NOT NULL REFERENCES debts(id),
  movement_id INTEGER NOT NULL UNIQUE REFERENCES movements(id)
) STRICT;
CREATE INDEX payments_debt ON payments(debt_id);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK(id=1),
  opening INTEGER NOT NULL CHECK(opening BETWEEN -99999999999 AND 99999999999)
) STRICT;
INSERT INTO settings VALUES (1,0);
