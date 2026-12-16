-- The bootstrap administrator is never a runtime identity.
DO $$
BEGIN
  EXECUTE format('CREATE ROLE mesiteia LOGIN PASSWORD %L',
                 pg_read_file('/run/mesiteia/client/password'));
END
$$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO mesiteia;
