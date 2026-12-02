-- High-entropy single-use enrollment codes are stored only as hashes.
-- They grant a bounded quota to the person who chooses to register; they do
-- not create accounts or grant access to any album.
CREATE TABLE family_registration_invitations (
  code_hash char(64) PRIMARY KEY CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  storage_limit_bytes bigint NOT NULL CHECK (storage_limit_bytes BETWEEN 0 AND 1099511627776),
  monthly_upload_limit integer NOT NULL CHECK (monthly_upload_limit BETWEEN 0 AND 10000),
  consumed_at timestamptz,
  consumed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at),
  CHECK (consumed_at IS NOT NULL OR consumed_by IS NULL)
);
