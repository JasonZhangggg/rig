-- Rig's own copy of the Internet Archive's index of MSI's and Gigabyte's manual folders: one row per index
-- request, with the files it listed. A manual search reads it here instead of waiting on the Archive, which can
-- take half a minute; the hourly job keeps the rows recent.
create table saved_index (
  query text primary key,
  files jsonb not null,
  fetched_at timestamptz not null
);
