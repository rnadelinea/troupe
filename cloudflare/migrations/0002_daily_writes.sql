-- Counts each person's uploads per day, as "day:<uid>:<YYYY-MM-DD>". Their earlier days are dropped.
CREATE TRIGGER objects_counted AFTER INSERT ON objects WHEN NEW.uid <> 'admin' BEGIN
  DELETE FROM usage WHERE scope >= 'day:' || NEW.uid || ':' AND scope < 'day:' || NEW.uid || ':' || substr(NEW.created_at, 1, 10);
  INSERT INTO usage VALUES ('day:' || NEW.uid || ':' || substr(NEW.created_at, 1, 10), 1) ON CONFLICT (scope) DO UPDATE SET amount = amount + 1;
END;
