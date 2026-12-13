-- A checkout URL must be HTTPS and must not carry credentials. The application
-- already refuses userinfo; the database check only tested the https:// prefix,
-- so a URL like https://user:pass@host was stored. Replace the check with one
-- that also refuses any '@' in the authority.
ALTER TABLE plan_version
  DROP CONSTRAINT plan_version_checkout_url_check;
ALTER TABLE plan_version
  ADD CONSTRAINT plan_version_checkout_url_check
  CHECK (
    checkout_url IS NULL
    OR (
      checkout_url LIKE 'https://%'
      AND checkout_url !~ '^https://[^/?#]*@'
    )
  );
