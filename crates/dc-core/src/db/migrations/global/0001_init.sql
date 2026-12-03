-- Base globale : workspaces connus et réglages de l'application.
CREATE TABLE workspace (
  id          TEXT PRIMARY KEY,                  -- UUID v7
  path        TEXT NOT NULL UNIQUE,              -- chemin canonique
  name        TEXT NOT NULL,
  trusted     INTEGER NOT NULL DEFAULT 0,
  layout      TEXT,                              -- JSON de la disposition
  opened_at   TEXT NOT NULL                      -- ISO 8601 UTC
);
CREATE INDEX workspace_opened_at ON workspace(opened_at DESC);

CREATE TABLE setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL                            -- JSON
);
