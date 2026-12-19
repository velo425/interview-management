-- Team member profile fields used by the Team cards and add/edit form.
-- Safe to re-run.

alter table public.teammembers
  add column if not exists city text not null default '',
  add column if not exists state text not null default '',
  add column if not exists zipcode text not null default '',
  add column if not exists address text not null default '',
  add column if not exists date_of_birth date,
  add column if not exists linkedin_url text not null default '',
  add column if not exists ssn_last4 text not null default '';

alter table public.teammembers
  drop constraint if exists teammembers_ssn_last4_check;

alter table public.teammembers
  add constraint teammembers_ssn_last4_check
  check (ssn_last4 = '' or ssn_last4 ~ '^[0-9]{4}$');

-- location was removed. City, state, zipcode, and address are the profile place fields.
