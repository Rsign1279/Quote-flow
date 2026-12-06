-- QuoteFollow schema. Multi-business ready; pilot runs with one business + one owner.

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  timezone text not null default 'America/Chicago',
  created_at timestamptz not null default now()
);

create table public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner')),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index on public.business_members(user_id);

create type public.estimate_status as enum ('open', 'won', 'lost');
create type public.contact_method as enum ('email', 'text', 'call');

create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_name text not null check (length(trim(customer_name)) between 1 and 120),
  project_name text not null check (length(trim(project_name)) between 1 and 120),
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  sent_on date not null,
  customer_email text check (customer_email is null or (length(customer_email) <= 254 and customer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  customer_phone text check (customer_phone is null or length(customer_phone) <= 40),
  notes text check (notes is null or length(notes) <= 2000),
  next_follow_up_on date,
  status public.estimate_status not null default 'open',
  closed_on date,
  last_contacted_at timestamptz,
  follow_up_count integer not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint closed_consistency check ((status = 'open') = (closed_on is null)),
  constraint closed_after_sent check (closed_on is null or closed_on >= sent_on),
  unique (id, business_id)
);
create index on public.estimates(business_id, status, next_follow_up_on);

create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  estimate_id uuid not null,
  method public.contact_method not null,
  note text check (note is null or length(note) <= 2000),
  next_follow_up_on date,
  contacted_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  foreign key (estimate_id, business_id) references public.estimates(id, business_id) on delete cascade
);
create index on public.follow_ups(estimate_id, contacted_at desc);

-- Membership helper (security definer avoids RLS recursion on business_members).
create or replace function public.is_business_member(b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.business_members m where m.business_id = b and m.user_id = auth.uid());
$$;
revoke all on function public.is_business_member(uuid) from public, anon;
grant execute on function public.is_business_member(uuid) to authenticated;

-- Server-maintained columns cannot be forged by the client.
create or replace function public.estimates_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'open'; new.closed_on := null; new.last_contacted_at := null;
    new.follow_up_count := 0; new.created_by := auth.uid(); new.created_at := now();
  else
    if current_setting('quotefollow.internal', true) is distinct from 'on' then
      new.last_contacted_at := old.last_contacted_at;
      new.follow_up_count := old.follow_up_count;
    end if;
    new.business_id := old.business_id; new.created_by := old.created_by; new.created_at := old.created_at;
    -- A closed date can't precede the last logged follow-up (keeps "Won after a logged follow-up" honest).
    if new.status <> 'open' and new.last_contacted_at is not null and new.closed_on <
       (new.last_contacted_at at time zone coalesce((select b.timezone from public.businesses b where b.id = new.business_id), 'America/Chicago'))::date then
      raise exception 'Closed date can''t be before the last logged follow-up' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.estimates_guard() from public, anon, authenticated;
create trigger estimates_guard before insert or update on public.estimates
  for each row execute function public.estimates_guard();

alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.estimates enable row level security;
alter table public.follow_ups enable row level security;

create policy "members read business" on public.businesses for select to authenticated
  using (public.is_business_member(id));
create policy "read own memberships" on public.business_members for select to authenticated
  using (user_id = auth.uid());

create policy "members read estimates" on public.estimates for select to authenticated
  using (public.is_business_member(business_id));
create policy "members insert estimates" on public.estimates for insert to authenticated
  with check (public.is_business_member(business_id));
create policy "members update estimates" on public.estimates for update to authenticated
  using (public.is_business_member(business_id)) with check (public.is_business_member(business_id));
create policy "members delete estimates" on public.estimates for delete to authenticated
  using (public.is_business_member(business_id));

create policy "members read follow_ups" on public.follow_ups for select to authenticated
  using (public.is_business_member(business_id));
-- Follow-ups are written only through log_follow_up().

revoke all on all tables in schema public from anon;
revoke all on public.businesses, public.business_members, public.follow_ups from authenticated;
grant select on public.businesses, public.business_members, public.follow_ups to authenticated;
revoke all on public.estimates from authenticated;
grant select, insert, delete on public.estimates to authenticated;
grant update (customer_name, project_name, amount_cents, sent_on, customer_email, customer_phone,
  notes, next_follow_up_on, status, closed_on) on public.estimates to authenticated;

-- Atomically record a contact and reschedule (or clear) the next follow-up.
create or replace function public.log_follow_up(
  p_estimate_id uuid, p_method public.contact_method, p_next_follow_up_on date default null, p_note text default null)
returns public.follow_ups language plpgsql security definer set search_path = '' as $$
declare e public.estimates; f public.follow_ups;
begin
  select * into e from public.estimates where id = p_estimate_id for update;
  if not found or not public.is_business_member(e.business_id) then
    raise exception 'Estimate not found' using errcode = 'P0002';
  end if;
  if e.status <> 'open' then
    raise exception 'Only open estimates can get follow-ups' using errcode = '22023';
  end if;
  insert into public.follow_ups (business_id, estimate_id, method, note, next_follow_up_on, created_by)
  values (e.business_id, e.id, p_method, nullif(trim(p_note), ''), p_next_follow_up_on, auth.uid())
  returning * into f;
  perform set_config('quotefollow.internal', 'on', true);
  update public.estimates set next_follow_up_on = p_next_follow_up_on, last_contacted_at = f.contacted_at,
    follow_up_count = follow_up_count + 1 where id = e.id;
  perform set_config('quotefollow.internal', 'off', true);
  return f;
end $$;
revoke all on function public.log_follow_up(uuid, public.contact_method, date, text) from public, anon;
grant execute on function public.log_follow_up(uuid, public.contact_method, date, text) to authenticated;

-- Admin-only: create the pilot business and attach the owner account (run in SQL editor).
create or replace function public.setup_pilot_owner(p_email text, p_business_name text,
  p_timezone text default 'America/Chicago')
returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid; b uuid;
begin
  select id into u from auth.users where lower(email) = lower(p_email);
  if u is null then raise exception 'No auth user with email %', p_email; end if;
  select business_id into b from public.business_members where user_id = u limit 1;
  if b is not null then return b; end if;
  insert into public.businesses (name, timezone) values (p_business_name, p_timezone) returning id into b;
  insert into public.business_members (business_id, user_id, role) values (b, u, 'owner');
  return b;
end $$;
revoke all on function public.setup_pilot_owner(text, text, text) from public, anon, authenticated;
