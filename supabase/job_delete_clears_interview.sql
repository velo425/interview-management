-- Deleting a job clears interviews.job_id instead of blocking the delete.
-- Safe to re-run.

alter table public.interviews
  alter column job_id drop not null;

alter table public.interviews
  drop constraint if exists interviews_job_id_fkey;

alter table public.interviews
  add constraint interviews_job_id_fkey
  foreign key (job_id) references public.jobs (id) on delete set null;
