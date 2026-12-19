-- Keep job link, title, company, and description.
-- Drop extracted posting fields; the detail page reads them from the description.
-- Safe to re-run.

alter table public.jobs
  add column if not exists job_description text not null default '';

drop index if exists jobs_title_company_location_unique;

alter table public.jobs
  drop column if exists workplace_location,
  drop column if exists work_setup,
  drop column if exists salary,
  drop column if exists required_level,
  drop column if exists required_experience;

create unique index if not exists jobs_title_company_link_unique
  on public.jobs (
    lower(btrim(job_title)),
    lower(btrim(company_name)),
    lower(btrim(coalesce(job_link, '')))
  );
