#!/usr/bin/env node
/**
 * Olives full-data backup: dumps every table in the Supabase database into
 * one JSON file — a safety net before applying a manual migration, or on
 * demand. Read-only, no dependencies. Credentials come from .env.local (or
 * the environment) and are never printed; table names are discovered from
 * the PostgREST OpenAPI root, so future tables are picked up automatically.
 *
 *   node scripts/backup-supabase.mjs [outputDir]   (default: ~/Downloads)
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
// PostgREST pages by Range header; Supabase caps a response at 1000 rows, so
// the loop drains each table regardless of how the server limits a request.
const PAGE = 1000;

/** Look a variable up in process.env, then in .env.local (values stay hidden). */
function envValue(name) {
  if (process.env[name]) return process.env[name];
  let file;
  try {
    file = readFileSync(path.join(ROOT, ".env.local"), "utf8");
  } catch {
    return undefined;
  }
  const line = file.match(new RegExp(`^${name}=(.*)$`, "m"));
  return line ? line[1].trim().replace(/^["']|["']$/g, "") : undefined;
}

async function main() {
  const url = envValue("NEXT_PUBLIC_SUPABASE_URL");
  const key = envValue("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    throw new Error(
      "Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (process env or .env.local).",
    );
  }
  const base = `${url.replace(/\/$/, "")}/rest/v1`;
  const auth = { apikey: key, Authorization: `Bearer ${key}` };

  // The OpenAPI root lists every queryable table (and view) under definitions.
  // (Only reachable with a trailing slash — /rest/v1 itself 404s.)
  const rootRes = await fetch(`${base}/`, { headers: auth });
  if (!rootRes.ok) {
    throw new Error(`Could not read the Supabase REST API root (HTTP ${rootRes.status}).`);
  }
  const spec = await rootRes.json();
  const tables = Object.keys(spec.definitions ?? {}).sort();

  /** Fetch every row of one table, paging until the exact count is drained. */
  async function dumpTable(name) {
    const rows = [];
    let total = null;
    for (let safety = 0; safety < 10000; safety++) {
      const offset = rows.length;
      const res = await fetch(`${base}/${name}?select=*`, {
        headers: {
          ...auth,
          Range: `${offset}-${offset + PAGE - 1}`,
          "Range-Unit": "items",
          Prefer: "count=exact",
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const chunk = await res.json();
      if (!Array.isArray(chunk)) throw new Error("response was not a row array");
      rows.push(...chunk);
      // "items 0-24/25" (or "items */25") — the exact total lets paging stop
      // even when the server hands back fewer rows than requested.
      const tail = (res.headers.get("content-range") ?? "").split("/")[1];
      if (tail && tail !== "*") total = Number(tail);
      if (chunk.length === 0) break;
      if (total !== null && rows.length >= total) break;
      if (total === null && chunk.length < PAGE) break;
    }
    return { rows, total };
  }

  console.log(`Olives backup — ${url}`);
  const tablesOut = {};
  const rowCounts = {};
  const skipped = [];
  for (const name of tables) {
    try {
      const { rows, total } = await dumpTable(name);
      tablesOut[name] = rows;
      rowCounts[name] = rows.length;
      // A truncated dump is the one failure a backup must never hide.
      if (total !== null && rows.length !== total) {
        console.warn(`  ${name}: expected ${total} rows, got ${rows.length} — the table changed mid-backup; re-run.`);
      }
      console.log(`  ${name.padEnd(24)}${String(rows.length).padStart(6)} rows`);
    } catch (e) {
      skipped.push({ name, error: String(e.message ?? e) });
      console.log(`  ${name.padEnd(24)}   skipped (${e.message})`);
    }
  }

  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  const backup = {
    meta: {
      app: "Olives",
      exportedAt: now.toISOString(),
      supabaseUrl: url,
      purpose:
        "Full row-level export of every table via the Supabase REST API. " +
        "Restore data by inserting these rows back; the schema lives in supabase/*.sql.",
      rowCounts,
      skipped,
    },
    tables: tablesOut,
  };

  const outDir = process.argv[2]
    ? path.resolve(process.argv[2])
    : path.join(homedir(), "Downloads");
  mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `olives-backup-${stamp}.json`);
  writeFileSync(file, `${JSON.stringify(backup, null, 2)}\n`);

  const totalRows = Object.values(rowCounts).reduce((a, b) => a + b, 0);
  const size = statSync(file).size;
  const sizeLabel =
    size >= 1024 * 1024
      ? `${(size / 1024 / 1024).toFixed(1)} MB`
      : `${(size / 1024).toFixed(1)} KB`;
  console.log(
    `\nWrote ${file} (${sizeLabel}, ${Object.keys(tablesOut).length} tables, ${totalRows} rows)`,
  );
  if (skipped.length > 0) {
    console.log(
      `Skipped ${skipped.length} definition(s) that were not queryable — see meta.skipped in the file.`,
    );
  }
  console.log(
    "This file contains api_keys and push subscriptions — treat it as sensitive; don't commit or share it.",
  );
}

main().catch((e) => {
  console.error(`Backup failed: ${e.message}`);
  process.exit(1);
});
