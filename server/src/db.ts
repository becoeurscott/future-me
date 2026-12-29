import pg from "pg";

/** The one thing the rest of the server needs from a database. */
export interface DB {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

// Days are stored as text ("2026-12-25") in the user's own time zone, so no driver turns them into dates.
const schema = `
create table if not exists users (
  id uuid primary key,
  apple_sub text unique,
  restore_credits integer not null default 0,
  restores_used integer not null default 0,
  created_at timestamptz not null default now()
);
alter table users add column if not exists apple_refresh_token text;
create table if not exists profiles (
  user_id uuid primary key references users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists voices (
  user_id uuid primary key references users(id) on delete cascade,
  consent_version text,
  consented_at timestamptz,
  voice_id text,
  about_me text not null default '',
  recording bytea
);
create table if not exists messages (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  day text not null,
  slot integer,
  situation text not null,
  script text not null,
  theme text not null default '',
  written_by text not null,
  heard_at timestamptz,
  heard_day text,
  favourite boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists messages_slot on messages (user_id, day, slot) where slot is not null;
create index if not exists messages_user on messages (user_id, created_at desc);
create table if not exists audio (
  key text primary key,
  user_id uuid references users(id) on delete cascade,
  bytes bytea not null
);
create table if not exists checkins (
  user_id uuid not null references users(id) on delete cascade,
  day text not null,
  trained boolean not null,
  feeling text,
  obstacle text,
  primary key (user_id, day)
);
create table if not exists streak_restores (
  user_id uuid not null references users(id) on delete cascade,
  day text not null,
  primary key (user_id, day)
);
create table if not exists subscriptions (
  user_id uuid primary key references users(id) on delete cascade,
  status text not null,
  product text,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists devices (
  token text primary key,
  user_id uuid not null references users(id) on delete cascade
);
create table if not exists webhook_events (
  id text primary key,
  received_at timestamptz not null default now()
);
alter table messages add column if not exists feedback text;
create table if not exists notes (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  day text not null,
  mood text,
  text text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists notes_user on notes (user_id, created_at desc);
create table if not exists usage (
  user_id uuid not null references users(id) on delete cascade,
  day text not null,
  kind text not null,
  count integer not null,
  primary key (user_id, day, kind)
);
alter table messages add column if not exists approach text;
alter table messages add column if not exists lesson text;
alter table users add column if not exists noticed_after text;
alter table subscriptions add column if not exists event_at timestamptz;
alter table users add column if not exists app_build text;
alter table users add column if not exists seen_at timestamptz;
create table if not exists payments (
  event_id text primary key,
  user_id uuid references users(id) on delete set null,
  kind text not null,
  product text,
  usd double precision not null,
  currency text,
  period text,
  store text,
  sandbox boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists payments_at on payments (at desc);
create table if not exists setup_steps (
  user_id uuid not null references users(id) on delete cascade,
  step text not null,
  reached_at timestamptz not null default now(),
  primary key (user_id, step)
);
create table if not exists spend (
  user_id uuid not null references users(id) on delete cascade,
  day text not null,
  kind text not null,
  calls integer not null default 0,
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  characters integer not null default 0,
  primary key (user_id, day, kind)
);
create table if not exists settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists waitlist (
  email text primary key,
  joined_at timestamptz not null default now()
);
create index if not exists waitlist_joined on waitlist (joined_at desc);
`;

/**
 * Postgres when a connection string is given (production). Otherwise an embedded Postgres that
 * keeps its files in `dataDir`, or lives in memory when `dataDir` is undefined (tests).
 */
export async function openDatabase(url: string | undefined, dataDir?: string): Promise<DB> {
  let db: DB;
  if (url) {
    const pool = new pg.Pool({ connectionString: url, ssl: url.includes("localhost") ? undefined : { rejectUnauthorized: false } });
    db = {
      query: async (sql, params) => (await pool.query(sql, params as unknown[])).rows,
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const lite = await PGlite.create(dataDir);
    db = {
      query: async (sql, params) => (await lite.query(sql, params as unknown[])).rows as never,
      close: () => lite.close(),
    };
  }
  for (const statement of schema.split(";").map((part) => part.trim()).filter(Boolean)) {
    await db.query(statement);
  }
  return db;
}
