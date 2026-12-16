CREATE TABLE IF NOT EXISTS ingest_rate (
    credential TEXT NOT NULL,
    minute BIGINT NOT NULL,
    posts BIGINT NOT NULL,
    CONSTRAINT ingest_rate_pk PRIMARY KEY (credential, minute)
);
