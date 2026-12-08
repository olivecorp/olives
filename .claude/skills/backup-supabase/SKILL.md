---
name: backup-supabase
description: Export every table in the Olives Supabase database to one dated JSON file in ~/Downloads. Run before applying any manual supabase/*.sql migration, or whenever a full backup is requested.
---

# Olives full-data backup

`scripts/backup-supabase.mjs` dumps every table in the Supabase database into
a single JSON file, so a bad migration can't lose data. It's read-only, needs
no flags, discovers tables from the PostgREST OpenAPI root (future tables are
picked up automatically), and pages through tables of any size. Credentials
come from `.env.local` and are never printed.

## Run

```bash
export PATH="$HOME/.nvm/versions/node/v22.23.1/bin:$PATH"
npm run backup
```

The PATH prefix is required — `/usr/local/bin/node` is a broken x86_64 binary.
Optional argument: a different output directory (default `~/Downloads`):

```bash
node scripts/backup-supabase.mjs /path/to/dir
```

## Then

- Report the printed file path, per-table row counts, and file size to the user.
- Warn that the file contains `api_keys` and `push_subscriptions` — it is
  sensitive; never commit it, never paste its contents anywhere.
- A backup covers only what has already synced to Supabase. While sync is down
  ("Not synced" on the dashboard), recent local device edits are NOT in it —
  suggest re-running once sync goes green for a complete snapshot.

## When

- **Before the user applies any `supabase/*.sql` migration** in the Supabase
  SQL editor — offer this backup first unless they decline.
- Any time they ask for a backup / export of their data.
