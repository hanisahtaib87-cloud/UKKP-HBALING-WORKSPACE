-- =====================================================================
-- Skema Pangkalan Data Supabase untuk Platform UKKP Hospital Baling
-- Cara guna:
-- 1. Buka Supabase -> SQL Editor -> New Query
-- 2. Tampal semua kod di bawah dan klik RUN
-- =====================================================================

create table if not exists public.ukkp_staff (
  id text primary key,
  name text not null,
  role text not null default '',
  email text default '',
  is_admin boolean default false,
  color text not null default '#0f766e',
  telegram text default '',
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_tasks (
  id text primary key,
  title text not null,
  description text default '',
  category text default 'Keselamatan',
  priority text default 'sederhana',
  status text default 'pending',
  location text default '',
  due_at timestamptz not null,
  pic_id text default '',
  assignee_ids jsonb default '[]'::jsonb,
  steps jsonb default '[]'::jsonb,
  comments jsonb default '[]'::jsonb,
  logs jsonb default '[]'::jsonb,
  warn_sent_at timestamptz,
  last_alarm_sent_at timestamptz,
  created_by text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Tambah lajur baru jika jadual sedia ada telah dicipta sebelum ini
alter table public.ukkp_staff add column if not exists email text default '';
alter table public.ukkp_staff add column if not exists is_admin boolean default false;
alter table public.ukkp_tasks add column if not exists pic_id text default '';
alter table public.ukkp_tasks add column if not exists steps jsonb default '[]'::jsonb;

create table if not exists public.ukkp_daily_routines (
  id text primary key,
  title text not null,
  category text default 'Keselamatan',
  target_time text default '11:00',
  assignee_ids jsonb default '[]'::jsonb,
  today_date text default '',
  today_status text default 'pending',
  updated_by text default '',
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_programs (
  id text primary key,
  title text not null,
  program_date text not null,
  location text default '',
  status text default 'planned',
  progress integer default 0,
  assignee_ids jsonb default '[]'::jsonb,
  notes text default '',
  updated_at timestamptz default now()
);

create table if not exists public.ukkp_messages (
  id text primary key,
  sender_id text not null,
  sender_name text not null,
  channel text default 'Umum',
  body text not null,
  created_at timestamptz default now()
);

create table if not exists public.ukkp_config (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);

alter table public.ukkp_staff enable row level security;
alter table public.ukkp_tasks enable row level security;
alter table public.ukkp_daily_routines enable row level security;
alter table public.ukkp_programs enable row level security;
alter table public.ukkp_messages enable row level security;
alter table public.ukkp_config enable row level security;

drop policy if exists "ukkp_staff_all" on public.ukkp_staff;
drop policy if exists "ukkp_tasks_all" on public.ukkp_tasks;
drop policy if exists "ukkp_daily_all" on public.ukkp_daily_routines;
drop policy if exists "ukkp_programs_all" on public.ukkp_programs;
drop policy if exists "ukkp_messages_all" on public.ukkp_messages;
drop policy if exists "ukkp_config_all" on public.ukkp_config;

create policy "ukkp_staff_all" on public.ukkp_staff for all using (true) with check (true);
create policy "ukkp_tasks_all" on public.ukkp_tasks for all using (true) with check (true);
create policy "ukkp_daily_all" on public.ukkp_daily_routines for all using (true) with check (true);
create policy "ukkp_programs_all" on public.ukkp_programs for all using (true) with check (true);
create policy "ukkp_messages_all" on public.ukkp_messages for all using (true) with check (true);
create policy "ukkp_config_all" on public.ukkp_config for all using (true) with check (true);
