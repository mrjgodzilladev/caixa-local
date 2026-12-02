CREATE TABLE payment_requests (
  key TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX categories_system ON categories(system) WHERE system=1;
