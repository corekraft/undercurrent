CREATE TABLE IF NOT EXISTS heartbeat (
    source TEXT NOT NULL,
    lastPostAt TIMESTAMPTZ NOT NULL,
    CONSTRAINT heartbeat_pk PRIMARY KEY (source)
);
