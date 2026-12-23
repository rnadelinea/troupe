-- Everything in the bucket, and running totals that uploads are checked against.
CREATE TABLE objects (
  key TEXT PRIMARY KEY,
  bytes INTEGER NOT NULL,
  uid TEXT NOT NULL,
  created_at TEXT NOT NULL
) WITHOUT ROWID;

-- scope is "all", "user:<uid>" or "writes:<YYYY-MM>"
CREATE TABLE usage (
  scope TEXT PRIMARY KEY,
  amount INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TRIGGER objects_added AFTER INSERT ON objects BEGIN
  INSERT INTO usage VALUES ('all', NEW.bytes) ON CONFLICT (scope) DO UPDATE SET amount = amount + NEW.bytes;
  INSERT INTO usage VALUES ('user:' || NEW.uid, NEW.bytes) ON CONFLICT (scope) DO UPDATE SET amount = amount + NEW.bytes;
  INSERT INTO usage VALUES ('writes:' || substr(NEW.created_at, 1, 7), 1) ON CONFLICT (scope) DO UPDATE SET amount = amount + 1;
END;

CREATE TRIGGER objects_removed AFTER DELETE ON objects BEGIN
  UPDATE usage SET amount = amount - OLD.bytes WHERE scope IN ('all', 'user:' || OLD.uid);
END;
