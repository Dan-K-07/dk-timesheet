-- From supabase/supabase docker/volumes/db (Apache 2.0), trimmed to what DK Timesheet and DK Jobs use.
\set pguser `echo "$POSTGRES_USER"`

create schema if not exists _realtime;
alter schema _realtime owner to :pguser;
