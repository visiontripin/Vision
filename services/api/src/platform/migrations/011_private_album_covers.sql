-- Private, re-encoded JPEGs live with PostgreSQL backups; quota tracks bytes.
CREATE TABLE album_draft_covers (
  album_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES user_quotas(user_id) ON DELETE RESTRICT,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152),
  content_type text NOT NULL DEFAULT 'image/jpeg' CHECK (content_type = 'image/jpeg'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (album_id, owner_id) REFERENCES album_drafts(id, owner_id) ON DELETE CASCADE
);

-- Enforced for inserts, replacement and cascaded album deletion alike. The
-- locked quota row serializes cover changes with ordinary upload reservations.
CREATE FUNCTION account_album_cover_quota() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE delta bigint; account_id uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    delta := octet_length(NEW.content); account_id := NEW.owner_id;
  ELSIF TG_OP = 'DELETE' THEN
    delta := -octet_length(OLD.content); account_id := OLD.owner_id;
  ELSE
    IF NEW.owner_id <> OLD.owner_id THEN RAISE EXCEPTION 'cover_owner_immutable'; END IF;
    delta := octet_length(NEW.content) - octet_length(OLD.content); account_id := NEW.owner_id;
  END IF;
  UPDATE user_quotas SET storage_used_bytes = storage_used_bytes + delta, updated_at = now()
    WHERE user_id = account_id AND storage_used_bytes + delta >= 0
      AND (delta <= 0 OR storage_used_bytes + storage_reserved_bytes + delta <= storage_limit_bytes);
  IF NOT FOUND THEN RAISE EXCEPTION 'album_cover_quota_exceeded'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER album_cover_quota BEFORE INSERT OR UPDATE OR DELETE ON album_draft_covers
  FOR EACH ROW EXECUTE FUNCTION account_album_cover_quota();
