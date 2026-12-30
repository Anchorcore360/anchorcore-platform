create table public.academy_messages (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(id), sender_id uuid not null references public.profiles(id), owner_name text not null, sender_name text not null, sender_role text not null check(sender_role in ('worker','academy')), body text not null check(char_length(btrim(body)) between 1 and 2000), created_at timestamptz not null default now(), read_at timestamptz
);
alter table public.academy_messages enable row level security;
revoke all on table public.academy_messages from anon, authenticated;
grant select on public.academy_messages to authenticated;
grant insert(owner_id,body) on public.academy_messages to authenticated;
grant update(read_at) on public.academy_messages to authenticated;
create index academy_messages_owner_created_idx on public.academy_messages(owner_id,created_at desc,id);
create index academy_messages_unread_idx on public.academy_messages(sender_role,owner_id) where read_at is null;
create policy academy_messages_read on public.academy_messages for select to authenticated using (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and coalesce(p.account_status,'active')='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and (owner_id=(select auth.uid()) or (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin is true))));
create policy academy_messages_send on public.academy_messages for insert to authenticated with check (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and coalesce(p.account_status,'active')='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and sender_id=(select auth.uid()) and ((owner_id=(select auth.uid()) and sender_role='worker') or ((public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin is true)) and sender_role='academy' and owner_id<>(select auth.uid()))));
create policy academy_messages_mark_read on public.academy_messages for update to authenticated using (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and coalesce(p.account_status,'active')='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and read_at is null and ((sender_role='academy' and owner_id=(select auth.uid())) or (sender_role='worker' and (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin is true)) and owner_id<>(select auth.uid())))) with check (exists (select 1 from public.profiles p where p.id=(select auth.uid()) and coalesce(p.account_status,'active')='active' and p.login_enabled is distinct from false and p.must_change_password is distinct from true) and read_at is not null and ((sender_role='academy' and owner_id=(select auth.uid())) or (sender_role='worker' and (public.can_manage_academy((select auth.uid())) and exists(select 1 from public.portal_access a where a.user_id=(select auth.uid()) and a.academy_admin is true)) and owner_id<>(select auth.uid()))));
create function public.academy_message_prepare() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='UPDATE' then new.read_at=clock_timestamp();return new;end if;
 new.sender_id=auth.uid();new.created_at=clock_timestamp();new.read_at=null;new.body=btrim(new.body);
 select coalesce(nullif(btrim(concat_ws(' ',p.forename,p.surname)),''),nullif(btrim(p.full_name),''),'RRTA user') into new.sender_name from public.profiles p where p.id=new.sender_id;
 if new.sender_name is null then raise exception 'Account unavailable';end if;
 if new.owner_id=new.sender_id then new.sender_role='worker';new.owner_name=new.sender_name;
 else
   new.sender_role='academy';
   select m.owner_name into new.owner_name from public.academy_messages m where m.owner_id=new.owner_id and m.sender_role='worker' order by m.created_at desc limit 1;
   if new.owner_name is null then raise exception 'No existing conversation';end if;
 end if;
 return new;
end $$;
revoke all on function public.academy_message_prepare() from public,anon,authenticated;
create trigger academy_messages_prepare before insert or update on public.academy_messages for each row execute function public.academy_message_prepare();
create view public.academy_message_threads with (security_invoker=true) as
select last.owner_id,last.owner_name,last.sender_role,last.body,last.created_at,last.id as last_message_id,unreads.academy_unread,unreads.worker_unread from
(select distinct on (owner_id) owner_id,owner_name,sender_role,body,created_at,id from public.academy_messages order by owner_id,created_at desc,id desc) last
join (select owner_id,count(*) filter(where sender_role='worker' and read_at is null) as academy_unread,count(*) filter(where sender_role='academy' and read_at is null) as worker_unread from public.academy_messages group by owner_id) unreads on unreads.owner_id=last.owner_id;
revoke all on public.academy_message_threads from anon,authenticated;
grant select on public.academy_message_threads to authenticated;