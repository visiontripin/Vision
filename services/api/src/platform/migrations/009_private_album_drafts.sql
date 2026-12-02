-- Private drafts only. No publication state, public routes, or cover data here.
-- Composite foreign keys prevent associating tracks with another user's album.
CREATE TABLE album_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 300),
  artist_display text NOT NULL CHECK (length(trim(artist_display)) BETWEEN 1 AND 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
CREATE INDEX album_drafts_owner_idx ON album_drafts(owner_id, created_at DESC);
-- Needed for the ownership-preserving composite reference below.
ALTER TABLE tracks ADD CONSTRAINT tracks_id_owner_unique UNIQUE (id, owner_id);
CREATE TABLE album_draft_tracks (
  album_id uuid NOT NULL,
  track_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 100),
  PRIMARY KEY (album_id, track_id),
  UNIQUE (album_id, position) DEFERRABLE INITIALLY IMMEDIATE,
  UNIQUE (track_id),
  FOREIGN KEY (album_id, owner_id) REFERENCES album_drafts(id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (track_id, owner_id) REFERENCES tracks(id, owner_id) ON DELETE CASCADE
);
