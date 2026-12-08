-- OfferVault — A11y Lens tables (PostgreSQL). The serverless API uses an in-memory
-- repository with the same shape (backend/utils/lens-store.js); a database adapter
-- maps 1:1 onto these tables using parameterised queries only.

CREATE TABLE IF NOT EXISTS a11y_scans (
  id          TEXT PRIMARY KEY,
  source      TEXT NOT NULL,              -- scanned URL, or "Pasted HTML/CSS"
  kind        TEXT NOT NULL CHECK (kind IN ('url', 'code')),
  score       SMALLINT CHECK (score BETWEEN 0 AND 100),
  pairs       INTEGER NOT NULL DEFAULT 0, -- colour pairs graded
  failing     INTEGER NOT NULL DEFAULT 0, -- pairs below 4.5:1 for normal vision
  failing_cvd INTEGER NOT NULL DEFAULT 0, -- pairs below 4.5:1 under a colour-blindness simulation
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS a11y_scans_created_idx ON a11y_scans (created_at DESC);

CREATE TABLE IF NOT EXISTS a11y_palettes (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  source     TEXT,
  score      SMALLINT CHECK (score BETWEEN 0 AND 100),
  colors     JSONB NOT NULL,              -- [{ "hex": "#0f4c5c", "role": "text" }, ...]
  css        TEXT NOT NULL,               -- generated contrast-safe CSS
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS a11y_palettes_created_idx ON a11y_palettes (created_at DESC);
