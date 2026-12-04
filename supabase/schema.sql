-- Dispensary.Reviews — Supabase schema for user reviews.
-- Run this once in Supabase SQL Editor (https://app.supabase.com → project → SQL Editor → New query).

-- 1) Reviews table
create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id text not null,
  rating int not null check (rating between 1 and 5),
  text text not null check (length(text) >= 10 and length(text) <= 2000),
  reviewer_name text not null check (length(reviewer_name) between 2 and 80),
  reviewer_email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','spam')),
  owner_response text,
  helpful_count int not null default 0,
  ip_hash text,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create index if not exists reviews_listing_approved_idx
  on reviews (listing_id, created_at desc)
  where status = 'approved';

create index if not exists reviews_pending_idx
  on reviews (status, created_at desc)
  where status = 'pending';

-- 2) One helpful-vote per browser per review
create table if not exists review_votes (
  review_id uuid not null references reviews(id) on delete cascade,
  voter_hash text not null,
  created_at timestamptz not null default now(),
  primary key (review_id, voter_hash)
);

-- 3) Row-level security. All browser access goes through our serverless
--    API with the service_role key, so no public read/write is needed.
alter table reviews       enable row level security;
alter table review_votes  enable row level security;
-- (no policies = no access via the anon key, which is what we want)

-- 4) Convenience view for the admin dashboard
create or replace view reviews_pending as
  select id, listing_id, rating, text, reviewer_name, reviewer_email, created_at
  from reviews
  where status = 'pending'
  order by created_at;

-- 4) Deals table (/deals board — operator-submitted weekly offers)
create table if not exists deals (
  id uuid primary key default gen_random_uuid(),
  biz text not null check (length(biz) between 2 and 120),
  loc text not null check (length(loc) between 3 and 80),
  title text not null check (length(title) between 3 and 140),
  pct int,
  cat text not null check (cat in ('first','daily','bogo','bulk','senior')),
  details text,
  expires date,
  contact text,
  email text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','spam','expired')),
  ip_hash text,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create index if not exists deals_approved_idx
  on deals (created_at desc)
  where status = 'approved';

create index if not exists deals_pending_idx
  on deals (status, created_at desc)
  where status = 'pending';

alter table deals enable row level security;
-- (no policies = service-role-only, same pattern as reviews)
