-- Keep USAGE so identity/serial inserts can call nextval(), but do not let API
-- roles reset or manipulate sequence state with setval(). service_role is intact.
REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
