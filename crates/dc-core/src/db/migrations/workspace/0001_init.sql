-- Base d'un workspace : tâches, permissions, historique d'exécutions.
CREATE TABLE task (
  id          TEXT PRIMARY KEY,                  -- UUID v7
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL CHECK (status IN ('todo','doing','review','done')),
  priority    INTEGER NOT NULL DEFAULT 0,
  position    REAL NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);

CREATE TABLE task_link (
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('file','folder','symbol','branch','commit',
                'test','sonar_issue','pipeline_run','preview_element')),
  target      TEXT NOT NULL,
  meta        TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX task_link_task ON task_link(task_id);

CREATE TABLE task_event (
  id          TEXT PRIMARY KEY,
  task_id     TEXT NOT NULL,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  at          TEXT NOT NULL
);
CREATE INDEX task_event_task ON task_event(task_id, at);

CREATE TABLE permission (
  subject     TEXT NOT NULL,
  action      TEXT NOT NULL,
  scope       TEXT NOT NULL DEFAULT '*',
  decision    TEXT NOT NULL CHECK (decision IN ('allow','ask','deny')),
  PRIMARY KEY (subject, action, scope)
);

CREATE TABLE run (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  command     TEXT NOT NULL,
  started_at  TEXT NOT NULL,
  ended_at    TEXT,
  exit_code   INTEGER
);
