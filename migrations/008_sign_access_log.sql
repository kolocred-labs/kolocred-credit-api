ALTER TABLE access_log
  ADD COLUMN prev_hash TEXT,
  ADD COLUMN hash TEXT,
  ADD COLUMN signature TEXT;
