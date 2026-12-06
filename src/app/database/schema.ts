export const MIGRATIONS = `
  CREATE TABLE IF NOT EXISTS weight_entries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    weight_kg  REAL NOT NULL,
    logged_at  TEXT NOT NULL UNIQUE,
    notes      TEXT
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id        INTEGER PRIMARY KEY,
    name           TEXT,
    birth_date     TEXT,
    gender         TEXT,
    height_cm      REAL,
    weight_unit    TEXT DEFAULT 'kg',
    height_unit    TEXT DEFAULT 'cm',
    activity_level TEXT,
    experience     TEXT
  );

  CREATE TABLE IF NOT EXISTS goals (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    start_weight_kg REAL NOT NULL DEFAULT 0,
    goal_weight_kg REAL NOT NULL,
    start_date     TEXT NOT NULL,
    goal_date      TEXT NOT NULL,
    type           TEXT NOT NULL
  );
`;

// Dev only: drops every table so the schema is recreated and reseeded on each start.
export const DROP_TABLES = `
  DROP TABLE IF EXISTS weight_entries;
  DROP TABLE IF EXISTS user_settings;
  DROP TABLE IF EXISTS goals;
`;
