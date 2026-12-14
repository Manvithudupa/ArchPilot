export const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS files (
    rel_path TEXT PRIMARY KEY,
    abs_path TEXT NOT NULL,
    language TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime_ms REAL NOT NULL,
    content_hash TEXT NOT NULL,
    imports TEXT NOT NULL,
    exports TEXT NOT NULL,
    symbols TEXT NOT NULL,
    role TEXT NOT NULL,
    is_test INTEGER NOT NULL,
    test_association TEXT NOT NULL,
    flags TEXT NOT NULL,
    git_status TEXT,
    excerpt TEXT NOT NULL DEFAULT '',
    parse_error INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_files_role ON files(role);
  CREATE INDEX IF NOT EXISTS idx_files_language ON files(language);
`;
