create extension if not exists pgcrypto;

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 100),
  description text not null default '',
  scheduled_at timestamptz not null,
  timezone text not null default 'Africa/Lagos',
  status text not null default 'pending' check (status in ('pending','completed','cancelled')),
  source text not null default 'manual' check (source in ('manual','chatgpt')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reminders_user_schedule_idx on public.reminders(user_id, scheduled_at) where status='pending';
alter table public.reminders enable row level security;
create policy "Users can read their reminders" on public.reminders for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can create their reminders" on public.reminders for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update their reminders" on public.reminders for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users can delete their reminders" on public.reminders for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'onesignal',
  provider_message_id text,
  status text not null default 'queued' check (status in ('queued','sent','failed')),
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  error_message text,
  created_at timestamptz not null default now(),
  unique(reminder_id, scheduled_for)
);
alter table public.notification_deliveries enable row level security;
create policy "Users can read their notification delivery records" on public.notification_deliveries for select to authenticated using ((select auth.uid()) = user_id);
revoke insert, update, delete on public.notification_deliveries from anon, authenticated;
grant select on public.notification_deliveries to authenticated;
