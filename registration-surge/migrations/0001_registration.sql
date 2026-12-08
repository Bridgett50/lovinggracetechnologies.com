CREATE TABLE inventory (
  event TEXT PRIMARY KEY CHECK (event IN ('vigil', 'march')),
  capacity INTEGER NOT NULL CHECK (capacity >= 0),
  issued INTEGER NOT NULL CHECK (issued BETWEEN 0 AND capacity)
) WITHOUT ROWID;

CREATE TABLE registrations (
  id INTEGER PRIMARY KEY CHECK (id BETWEEN 1 AND 999999999),
  attempt TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL,
  claim TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  bus TEXT NOT NULL,
  vigil INTEGER NOT NULL CHECK (vigil BETWEEN 0 AND 6),
  march INTEGER NOT NULL CHECK (march BETWEEN 0 AND 6),
  created INTEGER NOT NULL,
  CHECK (vigil + march > 0)
);
CREATE INDEX registrations_email_time ON registrations(email, created);

CREATE TRIGGER registration_inventory AFTER INSERT ON registrations
BEGIN
  UPDATE inventory SET issued = issued + NEW.vigil WHERE event = 'vigil' AND NEW.vigil > 0;
  UPDATE inventory SET issued = issued + NEW.march WHERE event = 'march' AND NEW.march > 0;
END;
