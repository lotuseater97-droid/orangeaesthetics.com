-- Disposable PostgreSQL fixture compatibility only; no external identity provider.
-- The existing review-only business schema references auth.users and browser roles.
-- This minimal stand-in stores exclusively generated fixture UUIDs.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);
REVOKE ALL ON SCHEMA auth FROM PUBLIC, anon, authenticated;
REVOKE ALL ON auth.users FROM PUBLIC, anon, authenticated;
