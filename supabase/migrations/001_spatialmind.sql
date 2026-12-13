begin;

create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;
grant usage on schema extensions to authenticated;

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(trim(title)) between 1 and 100),
  graph jsonb not null default '{"nodes":[],"edges":[]}'::jsonb
    check (jsonb_typeof(graph) = 'object'
      and graph ? 'nodes' and graph ? 'edges'
      and jsonb_typeof(graph->'nodes') = 'array'
      and jsonb_typeof(graph->'edges') = 'array'
      and jsonb_array_length(graph->'nodes') <= 100
      and jsonb_array_length(graph->'edges') <= 400
      and octet_length(graph::text) <= 1500000),
  revision integer not null default 0 check (revision >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index boards_owner_idx on public.boards (owner_id);

create table public.board_members (
  board_id uuid not null references public.boards on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('editor', 'reader')),
  primary key (board_id, user_id)
);
create index board_members_user_idx on public.board_members (user_id);

create table public.document_chunks (
  board_id uuid not null references public.boards on delete cascade,
  node_id uuid not null,
  document_id uuid not null,
  ordinal integer not null check (ordinal between 0 and 199),
  page integer not null check (page between 1 and 80),
  body text not null check (length(body) between 1 and 1600),
  embedding extensions.vector(1536),
  primary key (board_id, node_id, document_id, ordinal)
);

create table private.usage_windows (
  user_id uuid not null references auth.users on delete cascade,
  action text not null,
  period timestamptz not null,
  count integer not null,
  primary key (user_id, action, period)
);
alter table private.usage_windows enable row level security;

alter table public.boards enable row level security;
alter table public.board_members enable row level security;
alter table public.document_chunks enable row level security;

create function private.board_role(p_board uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case when b.owner_id = auth.uid() then 'owner' else m.role end
  from public.boards b
  left join public.board_members m on m.board_id = b.id and m.user_id = auth.uid()
  where b.id = p_board
$$;
revoke execute on function private.board_role(uuid) from public;
grant execute on function private.board_role(uuid) to authenticated;

create policy board_read on public.boards for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.board_role(id)) is not null);
create policy board_create on public.boards for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy membership_read on public.board_members for select to authenticated
  using (user_id = (select auth.uid()) or (select private.board_role(board_id)) = 'owner');

revoke all on public.boards, public.board_members, public.document_chunks from anon, authenticated;
grant select on public.boards, public.board_members to authenticated;
grant insert (title, graph) on public.boards to authenticated;

create function public.save_board(p_board uuid, p_revision integer, p_title text, p_graph jsonb)
returns table(revision integer, updated_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
begin
  if coalesce(private.board_role(p_board), '') not in ('owner', 'editor') then
    raise exception using errcode = '42501', message = 'Board edit access required.';
  end if;

  return query update public.boards b
  set title = p_title, graph = p_graph, revision = b.revision + 1, updated_at = clock_timestamp()
  where b.id = p_board and b.revision = p_revision
  returning b.revision, b.updated_at;
end
$$;

create function public.share_board(p_board uuid, p_email text, p_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare recipient uuid;
begin
  if private.board_role(p_board) is distinct from 'owner' then
    raise exception using errcode = '42501', message = 'Board owner access required.';
  end if;
  if p_role is null or p_role not in ('editor', 'reader', 'remove') then
    raise exception using errcode = '22023', message = 'Choose a valid role.';
  end if;

  select u.id into recipient from auth.users u
  where lower(u.email) = lower(trim(p_email)) and u.email_confirmed_at is not null limit 1;
  if recipient is null or recipient = auth.uid() then
    raise exception using errcode = '22023', message = 'Use a different account with a confirmed email.';
  end if;

  if p_role = 'remove' then
    delete from public.board_members where board_id = p_board and user_id = recipient;
  else
    insert into public.board_members(board_id, user_id, role) values (p_board, recipient, p_role)
    on conflict (board_id, user_id) do update set role = excluded.role;
  end if;
end
$$;

create function public.consume_research_quota(p_board uuid, p_action text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  window_start timestamptz := date_trunc('hour', now());
  threshold integer;
  new_count integer;
begin
  if actor is null or coalesce(private.board_role(p_board), '') not in ('owner', 'editor') then
    raise exception using errcode = '42501', message = 'Board edit access required.';
  end if;
  if p_action = 'synthesis' then
    threshold := 20;
  elsif p_action = 'pdf' then
    threshold := 10;
  else
    raise exception using errcode = '42501', message = 'Board edit access required.';
  end if;

  delete from private.usage_windows q where q.user_id = actor and q.period < window_start - interval '24 hours';
  insert into private.usage_windows as q values (actor, p_action, window_start, 1)
  on conflict on constraint usage_windows_pkey do update set count = q.count + 1 where q.count < threshold
  returning count into new_count;
  return new_count is not null;
end
$$;

create function public.index_board_document(p_board uuid, p_node uuid, p_document uuid, p_chunks jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare board_graph jsonb;
begin
  if coalesce(private.board_role(p_board), '') not in ('owner', 'editor') then
    raise exception using errcode = '42501', message = 'Board edit access required.';
  end if;

  select b.graph into board_graph from public.boards b where b.id = p_board for update;
  if not exists (
    select 1 from jsonb_array_elements(board_graph->'nodes') n
    where n->>'id' = p_node::text and n->>'type' = 'pdf'
  ) then
    raise exception using errcode = '22023', message = 'The PDF card must exist on the saved board.';
  end if;
  if p_chunks is null or jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) not between 1 and 200 then
    raise exception using errcode = '22023', message = 'A document must contain between 1 and 200 excerpts.';
  end if;

  insert into public.document_chunks(board_id, node_id, document_id, ordinal, page, body, embedding)
  select p_board, p_node, p_document, (c.ordinal - 1)::integer, (c.chunk->>'page')::integer,
    c.chunk->>'body', (c.chunk->>'embedding')::extensions.vector
  from jsonb_array_elements(p_chunks) with ordinality as c(chunk, ordinal)
  on conflict (board_id, node_id, document_id, ordinal) do nothing;
end
$$;

create function public.research_context(p_board uuid, p_target uuid, p_query extensions.vector default null)
returns table (source_id text, title text, kind text, body text, page integer)
language plpgsql stable security definer set search_path = ''
as $$
declare board_graph jsonb;
begin
  if private.board_role(p_board) is null then
    raise exception using errcode = '42501', message = 'Board access required.';
  end if;

  select b.graph into board_graph from public.boards b where b.id = p_board;
  if not exists (
    select 1 from jsonb_array_elements(board_graph->'nodes') n
    where n->>'id' = p_target::text and n->>'type' = 'synthesis'
  ) then
    raise exception using errcode = '22023', message = 'Choose a synthesis card on the saved board.';
  end if;

  return query
  with parents as (
    select n.card, n.position
    from jsonb_array_elements(board_graph->'nodes') with ordinality as n(card, position)
    where n.card->>'type' in ('note', 'pdf', 'link', 'result')
      and exists (
        select 1 from jsonb_array_elements(board_graph->'edges') e
        where e->>'target' = p_target::text and e->>'source' = n.card->>'id'
      )
    order by n.position
    limit 9
  )
  select p.card->>'id', left(p.card->'data'->>'title', 100), p.card->>'type',
    case when p.card->>'type' = 'pdf' and p.card->'data'->>'documentId' is not null
      then c.body else left(p.card->'data'->>'body', 6000) end,
    c.page
  from parents p
  left join lateral (
    select d.body, d.page, d.ordinal,
      case when p_query is not null then d.embedding operator(extensions.<=>) p_query end as distance
    from public.document_chunks d
    where d.board_id = p_board and d.node_id::text = p.card->>'id'
      and d.document_id::text = p.card->'data'->>'documentId'
      and p.card->>'type' = 'pdf'
    order by distance nulls last, d.ordinal
    limit 4
  ) c on true
  order by p.position, c.distance nulls last, c.ordinal;
end
$$;

revoke execute on function public.save_board(uuid, integer, text, jsonb),
  public.share_board(uuid, text, text),
  public.consume_research_quota(uuid, text),
  public.index_board_document(uuid, uuid, uuid, jsonb),
  public.research_context(uuid, uuid, extensions.vector) from public, anon;
grant execute on function public.save_board(uuid, integer, text, jsonb),
  public.share_board(uuid, text, text),
  public.consume_research_quota(uuid, text),
  public.index_board_document(uuid, uuid, uuid, jsonb),
  public.research_context(uuid, uuid, extensions.vector) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.boards;
  end if;
end
$$;

commit;
