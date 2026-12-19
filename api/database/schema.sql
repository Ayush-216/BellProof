CREATE TABLE IF NOT EXISTS revisions (
  revision INTEGER PRIMARY KEY,
  board TEXT NOT NULL CHECK (json_valid(board) AND json_array_length(board, '$.decisions') IS 12)
) STRICT;

-- Store each accepted document with its own revision to preserve replays after resets.
CREATE TABLE IF NOT EXISTS documents (
  revision INTEGER PRIMARY KEY REFERENCES revisions(revision),
  circular_id TEXT NOT NULL,
  document TEXT NOT NULL CHECK (json_valid(document))
) STRICT;

CREATE TABLE IF NOT EXISTS drafts (
  draft_id TEXT PRIMARY KEY,
  base_revision INTEGER NOT NULL REFERENCES revisions(revision),
  candidate TEXT NOT NULL CHECK (json_valid(candidate)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;

CREATE TABLE IF NOT EXISTS audit_events (
  revision INTEGER PRIMARY KEY REFERENCES revisions(revision),
  action TEXT NOT NULL CHECK (action IN ('seed','publish','reset')),
  actor TEXT NOT NULL CHECK (length(trim(actor)) > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
