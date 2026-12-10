-- Storage read policies check `p.album @> jsonb_build_array(jsonb_build_object('path', name))`
-- for every public media request. jsonb_path_ops supports @> and keeps the index small.
create index if not exists pins_album_path_idx on public.pins using gin (album jsonb_path_ops);
