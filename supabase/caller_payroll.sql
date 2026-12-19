-- Caller rates, interview time requests, and payments.
-- Safe to re-run.

alter table public.callers
  add column if not exists hourly_rate numeric(10, 2) not null default 0;

create table if not exists public.caller_time_requests (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null unique references public.interviews (id) on delete cascade,
  caller_id uuid not null references public.callers (id) on delete cascade,
  requested_minutes integer not null check (requested_minutes > 0),
  approved_minutes integer check (approved_minutes is null or approved_minutes > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  work_date date not null,
  comment text not null default '',
  reviewed_by uuid references public.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.caller_time_requests
  add column if not exists comment text not null default '';

alter table public.caller_time_requests
  add column if not exists caller_seen boolean not null default true;

create table if not exists public.caller_time_tickets (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.callers (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.caller_time_requests
  add column if not exists ticket_id uuid references public.caller_time_tickets (id) on delete set null;

create table if not exists public.caller_time_replies (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.caller_time_tickets (id) on delete cascade,
  author_id uuid references public.users (id) on delete set null,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now(),
  caller_seen boolean not null default true
);

alter table public.caller_time_replies
  add column if not exists caller_seen boolean not null default true;

do $$
declare
  rec record;
  cluster_ticket uuid;
  cluster_caller uuid;
  cluster_started timestamptz;
begin
  cluster_caller := null;
  cluster_started := null;
  cluster_ticket := null;

  for rec in
    select id, caller_id, created_at
    from public.caller_time_requests
    where ticket_id is null
    order by caller_id, created_at, id
  loop
    if cluster_caller is distinct from rec.caller_id
       or cluster_started is null
       or rec.created_at > cluster_started + interval '30 seconds' then
      cluster_caller := rec.caller_id;
      cluster_started := rec.created_at;
      insert into public.caller_time_tickets (caller_id, created_at)
      values (rec.caller_id, rec.created_at)
      returning id into cluster_ticket;
    end if;

    update public.caller_time_requests
    set ticket_id = cluster_ticket
    where id = rec.id
      and ticket_id is null;
  end loop;
end $$;

create table if not exists public.caller_payments (
  id uuid primary key default gen_random_uuid(),
  caller_id uuid not null references public.callers (id) on delete cascade,
  amount numeric(10, 2) not null check (amount > 0),
  paid_on date not null,
  note text not null default '',
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists caller_time_requests_caller_idx
  on public.caller_time_requests (caller_id, work_date);
create index if not exists caller_time_requests_status_idx
  on public.caller_time_requests (status, work_date);
create index if not exists caller_time_requests_ticket_idx
  on public.caller_time_requests (ticket_id);
create index if not exists caller_time_tickets_caller_idx
  on public.caller_time_tickets (caller_id, created_at desc);
create index if not exists caller_time_replies_ticket_idx
  on public.caller_time_replies (ticket_id, created_at);
create index if not exists caller_payments_caller_idx
  on public.caller_payments (caller_id, paid_on);

create or replace function public.protect_caller_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.hourly_rate is distinct from old.hourly_rate
     and not public.is_allowed_admin() then
    raise exception 'Only an admin can change a caller rate';
  end if;
  return new;
end;
$$;

drop trigger if exists callers_protect_rate on public.callers;
create trigger callers_protect_rate
  before update on public.callers
  for each row execute function public.protect_caller_rate();

alter table public.caller_time_requests enable row level security;
alter table public.caller_time_tickets enable row level security;
alter table public.caller_time_replies enable row level security;
alter table public.caller_payments enable row level security;

drop policy if exists "Read caller time requests" on public.caller_time_requests;
create policy "Read caller time requests"
  on public.caller_time_requests for select to authenticated
  using (
    public.is_allowed_admin()
    or caller_id = auth.uid()
    or exists (
      select 1 from public.users
      where id = auth.uid()
        and user_role = 'team_member'
        and status = 'allowed'
    )
  );

drop policy if exists "Callers submit own time requests" on public.caller_time_requests;
create policy "Callers submit own time requests"
  on public.caller_time_requests for insert to authenticated
  with check (
    caller_id = auth.uid()
    and status = 'pending'
    and exists (
      select 1
      from public.interviews i
      where i.id = interview_id
        and i.caller_id = auth.uid()
    )
  );

drop policy if exists "Callers update own pending time requests" on public.caller_time_requests;
create policy "Callers update own pending time requests"
  on public.caller_time_requests for update to authenticated
  using (caller_id = auth.uid() and status = 'pending')
  with check (caller_id = auth.uid() and status = 'pending');

drop policy if exists "Callers resubmit rejected time requests" on public.caller_time_requests;
create policy "Callers resubmit rejected time requests"
  on public.caller_time_requests for update to authenticated
  using (caller_id = auth.uid() and status = 'rejected')
  with check (caller_id = auth.uid() and status = 'pending');

drop policy if exists "Callers delete own pending time requests" on public.caller_time_requests;
create policy "Callers delete own pending time requests"
  on public.caller_time_requests for delete to authenticated
  using (caller_id = auth.uid() and status = 'pending');

drop policy if exists "Admins review time requests" on public.caller_time_requests;
create policy "Admins review time requests"
  on public.caller_time_requests for update to authenticated
  using (public.is_allowed_admin())
  with check (public.is_allowed_admin());

drop policy if exists "Read caller time tickets" on public.caller_time_tickets;
create policy "Read caller time tickets"
  on public.caller_time_tickets for select to authenticated
  using (
    public.is_allowed_admin()
    or caller_id = auth.uid()
  );

drop policy if exists "Callers create own time tickets" on public.caller_time_tickets;
create policy "Callers create own time tickets"
  on public.caller_time_tickets for insert to authenticated
  with check (caller_id = auth.uid());

drop policy if exists "Callers delete own empty time tickets" on public.caller_time_tickets;
create policy "Callers delete own empty time tickets"
  on public.caller_time_tickets for delete to authenticated
  using (
    caller_id = auth.uid()
    and not exists (
      select 1
      from public.caller_time_requests r
      where r.ticket_id = caller_time_tickets.id
    )
  );

drop policy if exists "Read caller time replies" on public.caller_time_replies;
create policy "Read caller time replies"
  on public.caller_time_replies for select to authenticated
  using (
    public.is_allowed_admin()
    or exists (
      select 1
      from public.caller_time_tickets t
      where t.id = ticket_id
        and t.caller_id = auth.uid()
    )
  );

drop policy if exists "Admins reply to time tickets" on public.caller_time_replies;
create policy "Admins reply to time tickets"
  on public.caller_time_replies for insert to authenticated
  with check (public.is_allowed_admin());

create or replace function public.mark_own_time_requests_seen()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.caller_time_requests
  set caller_seen = true
  where caller_id = auth.uid()
    and status in ('approved', 'rejected')
    and caller_seen = false;

  update public.caller_time_replies r
  set caller_seen = true
  from public.caller_time_tickets t
  where r.ticket_id = t.id
    and t.caller_id = auth.uid()
    and r.caller_seen = false;
end;
$$;

grant execute on function public.mark_own_time_requests_seen() to authenticated;

drop policy if exists "Read caller payments" on public.caller_payments;
create policy "Read caller payments"
  on public.caller_payments for select to authenticated
  using (
    public.is_allowed_admin()
    or caller_id = auth.uid()
    or exists (
      select 1 from public.users
      where id = auth.uid()
        and user_role = 'team_member'
        and status = 'allowed'
    )
  );

drop policy if exists "Admins manage caller payments" on public.caller_payments;
create policy "Admins manage caller payments"
  on public.caller_payments for all to authenticated
  using (public.is_allowed_admin())
  with check (public.is_allowed_admin());
