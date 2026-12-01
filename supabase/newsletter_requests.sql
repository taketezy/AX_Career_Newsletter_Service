create table if not exists public.newsletter_requests (
 id uuid primary key default gen_random_uuid(),
 email text not null check (length(email) <= 254),
 created_at timestamptz not null default now(),
 notified_at timestamptz,
 claimed_at timestamptz,
 claim_token uuid,
 attempts integer not null default 0
);
alter table public.newsletter_requests enable row level security;
revoke all on public.newsletter_requests from anon, authenticated;
grant all on public.newsletter_requests to service_role;
create index if not exists newsletter_requests_pending on public.newsletter_requests(created_at) where notified_at is null;

create or replace function public.submit_newsletter_request(request_email text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare normalized text := lower(trim(request_email));
begin
 if length(normalized)>254 or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   raise exception 'Invalid email';
 end if;
 perform pg_advisory_xact_lock(90271134);
 if exists(select 1 from public.newsletter_requests where email=normalized and created_at>now()-interval '24 hours') then return true; end if;
 if (select count(*) from public.newsletter_requests where created_at>now()-interval '1 minute') >= 20 then return false; end if;
 insert into public.newsletter_requests(email) values(normalized);
 return true;
end $$;
revoke all on function public.submit_newsletter_request(text) from public, anon, authenticated;
grant execute on function public.submit_newsletter_request(text) to service_role;

create or replace function public.claim_newsletter_requests()
returns setof public.newsletter_requests language plpgsql security invoker set search_path = '' as $$
begin
 delete from public.newsletter_requests where created_at<now()-interval '30 days';
 return query
 with pending as (
   select id from public.newsletter_requests
   where notified_at is null and (claimed_at is null or claimed_at<now()-interval '20 minutes')
   order by created_at for update skip locked limit 30
 )
 update public.newsletter_requests r set claimed_at=now(),claim_token=gen_random_uuid(),attempts=r.attempts+1
 from pending where r.id=pending.id returning r.*;
end $$;
revoke all on function public.claim_newsletter_requests() from public, anon, authenticated;
grant execute on function public.claim_newsletter_requests() to service_role;