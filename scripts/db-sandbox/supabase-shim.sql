-- =============================================================================
-- AQS DB sandbox: a minimal stand-in for the parts of Supabase that the AQS
-- migrations depend on. FOR A THROWAWAY TEST CLUSTER ONLY. Never run this
-- against a Supabase project or the local Supabase database: Supabase already
-- provides these objects and this file would conflict with them.
--
-- What it reproduces (from Supabase's own initial schema):
--   * roles anon, authenticated (no login, no inherit) and service_role (bypassrls)
--   * schemas auth and extensions; usage grants as Supabase sets them
--   * auth.users and auth.identities with the columns the migrations use
--   * auth.uid(), auth.role(), auth.jwt() with Supabase's definitions
--   * Supabase's default privileges in public as hosted projects have them since
--     30 October 2026 (no grants on new tables and sequences; EXECUTE on new
--     functions for anon, authenticated, service_role, which migration 0001
--     revokes for anon and authenticated) - P10 L4, 23 November 2026
-- What it does NOT reproduce: PostgREST, GoTrue, pg_graphql, the Storage API (only its two
-- tables, see the end of this file), realtime,
-- the exact Supabase role ownership model. Results from the sandbox are
-- evidence about the SQL logic only, never a substitute for the local Supabase
-- stack (D34, T11).
-- =============================================================================
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'supabase_admin')
     or exists (select 1 from pg_namespace where nspname in ('auth', 'storage', 'graphql')) then
    raise exception 'This looks like a Supabase database. The sandbox shim refuses to run here.';
  end if;
end $$;

create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit;
grant anon, authenticated, service_role to authenticator;

create schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;
-- Default privileges on NEW objects that `postgres` (the migration role) creates in `public`.
-- P10 L4 (23 November 2026): matched to hosted Supabase. Since Supabase's "tables not exposed to
-- the Data API automatically" change (new projects from 30 May 2026, every existing project from
-- 30 October 2026) new tables and sequences get NO grants for anon, authenticated or service_role.
-- Staging confirmed it before that date for service_role (staging-update-pack-1 section 9.3: the
-- service role has no right on any app table). New functions still get EXECUTE for the three client
-- roles, as on hosted Supabase; migration 0001 removes it for PUBLIC, anon and authenticated, so a
-- function stays callable by service_role unless its migration revokes it.
-- Before this change the stand-in granted ALL on new tables and sequences to all three roles, so a
-- test could pass for a service-role table path that hosted Supabase refuses.
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;

create table auth.users (
  instance_id uuid,
  id uuid primary key,
  aud varchar(255),
  role varchar(255),
  email varchar(255),
  encrypted_password varchar(255),
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  is_super_admin boolean,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  phone text,
  is_sso_user boolean not null default false,
  deleted_at timestamptz,
  is_anonymous boolean not null default false
);

create table auth.identities (
  provider_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  identity_data jsonb not null,
  provider text not null,
  last_sign_in_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  email text generated always as (lower(identity_data ->> 'email')) stored,
  id uuid not null default gen_random_uuid() primary key,
  unique (provider_id, provider)
);

create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;

-- Supabase puts `extensions` on the default search path (pgTAP, citext and
-- pgcrypto functions are found there).
alter database postgres set search_path to "$user", public, extensions;

-- Storage stand-in (added 27 October 2026 for migration 0010): the two tables the AQS
-- migration touches, with the columns Supabase Storage defines, RLS enabled as Supabase
-- ships it, and the client grants Supabase sets. It does NOT reproduce the Storage API
-- (uploads, signed URLs, size and type checks): those run only on a real stack.
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  public boolean default false,
  avif_autodetection boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  owner_id text
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  path_tokens text[] generated always as (string_to_array(name, '/')) stored,
  version text,
  owner_id text,
  user_metadata jsonb,
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
-- P10 L4: the client grants hosted Supabase Storage sets (Supabase troubleshooting note "Revoking
-- privileges on Storage ... has no effect"): anon and authenticated get SELECT, INSERT, UPDATE and
-- DELETE, and row rules decide; service_role gets every privilege (and bypasses row rules). Before
-- this change anon and authenticated also had TRUNCATE, REFERENCES and TRIGGER here.
grant select, insert, update, delete on storage.buckets, storage.objects to anon, authenticated;
grant all on storage.buckets, storage.objects to service_role;

-- 0032: a stand-in for Supabase Vault (supabase_vault). It keeps the hosted interface the migrations use
-- (vault.create_secret, vault.update_secret, the vault.decrypted_secrets view) and stores nothing
-- encrypted. It is for the throwaway sandbox only, like the rest of this file. As on hosted Supabase, client
-- roles get no access; the migrations' security-definer functions run as postgres.
create schema vault;
create table vault.secrets (
  id          uuid primary key default gen_random_uuid(),
  name        text unique,
  description text not null default '',
  secret      text not null,
  key_id      uuid,
  nonce       bytea,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null)
returns uuid language sql as $$
  insert into vault.secrets (secret, name, description, key_id) values (new_secret, new_name, coalesce(new_description, ''), new_key_id)
  returning id;
$$;
create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null,
                                    new_description text default null, new_key_id uuid default null)
returns void language sql as $$
  update vault.secrets
     set secret = coalesce(new_secret, secret), name = coalesce(new_name, name),
         description = coalesce(new_description, description), key_id = coalesce(new_key_id, key_id), updated_at = now()
   where id = secret_id;
$$;
create view vault.decrypted_secrets as
  select id, name, description, secret, secret as decrypted_secret, key_id, nonce, created_at, updated_at from vault.secrets;
revoke all on schema vault from public, anon, authenticated, service_role;
revoke all on all tables in schema vault from public, anon, authenticated, service_role;
revoke all on all functions in schema vault from public, anon, authenticated, service_role;
