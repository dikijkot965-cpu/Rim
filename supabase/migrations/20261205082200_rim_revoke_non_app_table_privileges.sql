-- Remove table privileges that ordinary API clients never need.
-- TRUNCATE bypasses row-level security; TRIGGER, REFERENCES, and PostgreSQL 17
-- MAINTAIN are administrative/DDL-adjacent capabilities, not CRUD permissions.
-- Preserve existing SELECT/INSERT/UPDATE/DELETE grants and service_role access.
REVOKE TRUNCATE, TRIGGER, REFERENCES, MAINTAIN
ON ALL TABLES IN SCHEMA public
FROM anon, authenticated;
