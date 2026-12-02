-- Experimental named-account grants. No route, media URL or public publication.
CREATE TABLE album_draft_account_grants (
  album_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rights_confirmed_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (album_id, recipient_id),
  FOREIGN KEY (album_id, owner_id) REFERENCES album_drafts(id, owner_id) ON DELETE CASCADE,
  CHECK (owner_id <> recipient_id),
  CHECK (expires_at > rights_confirmed_at)
);
CREATE INDEX album_draft_grants_recipient_idx ON album_draft_account_grants(recipient_id, album_id) WHERE revoked_at IS NULL;
