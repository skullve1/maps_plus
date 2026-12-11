-- The day a memory happened, chosen by the user. Optional, and separate from created_at
-- (when the pin was saved). Existing RLS policies on pins already cover the new column.
alter table public.pins
  add column memory_date date
  check (memory_date is null or memory_date between date '1000-01-01' and date '2999-12-31');

create index if not exists pins_user_memory_date_idx on public.pins (user_id, memory_date desc nulls last);
