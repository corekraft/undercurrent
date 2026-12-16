CREATE TABLE IF NOT EXISTS subject (
    subjectKey TEXT NOT NULL,
    CONSTRAINT subject_pk PRIMARY KEY (subjectKey)
);

CREATE TABLE IF NOT EXISTS alias (
    aliasKind TEXT NOT NULL,
    alias TEXT NOT NULL,
    subjectKey TEXT NOT NULL,
    CONSTRAINT alias_pk PRIMARY KEY (aliasKind, alias),
    CONSTRAINT alias_subject_fk FOREIGN KEY (subjectKey) REFERENCES subject (subjectKey)
);

CREATE TABLE IF NOT EXISTS record (
    recordId BIGINT GENERATED ALWAYS AS IDENTITY,
    subjectKey TEXT NOT NULL,
    kind TEXT NOT NULL,
    body JSONB NOT NULL,
    schemaVersion BIGINT NOT NULL,
    observedAt TIMESTAMPTZ NOT NULL,
    source TEXT NOT NULL,
    sourceVersion TEXT NOT NULL,
    supersedesId BIGINT,
    CONSTRAINT record_pk PRIMARY KEY (recordId),
    CONSTRAINT record_subject_fk FOREIGN KEY (subjectKey) REFERENCES subject (subjectKey),
    CONSTRAINT record_supersedes_fk FOREIGN KEY (supersedesId) REFERENCES record (recordId),
    CONSTRAINT record_post_unique UNIQUE (subjectKey, source, sourceVersion, observedAt)
);
