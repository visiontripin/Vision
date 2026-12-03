-- Existing albums remain private. Making an album available to all accounts
-- requires an explicit owner action and a rights confirmation.
ALTER TABLE album_drafts ADD COLUMN audience text NOT NULL DEFAULT 'private'
  CHECK (audience IN ('private', 'registered'));
ALTER TABLE album_drafts ADD COLUMN audience_rights_confirmed_at timestamptz;
ALTER TABLE album_drafts ADD CONSTRAINT album_registered_rights_required
  CHECK (audience <> 'registered' OR audience_rights_confirmed_at IS NOT NULL);
CREATE INDEX album_registered_idx ON album_drafts (id) WHERE audience = 'registered';
