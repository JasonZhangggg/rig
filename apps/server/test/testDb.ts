import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { Kysely } from "kysely";
import { onTestFinished } from "vitest";
import { pgliteDialect } from "./pglite";

/** Databases a finished test gave back, emptied and with Rig's tables still in them. */
const spare: PGlite[] = [];

async function newDb(): Promise<PGlite> {
  const pg = new PGlite();
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await pg.exec(readFileSync(new URL(f, dir), "utf8"));
  return pg;
}

const EMPTY = `do $$ begin execute (
  select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' restart identity cascade' from pg_tables where schemaname = 'public'
); end $$`;

/**
 * An empty in-memory Postgres with Rig's migrations applied, the calling test's own until it ends. `seen` hears each query's SQL.
 * Starting one takes most of a second and a hundred megabytes or more, so when the test ends it's emptied for the next one.
 */
export async function testDb<DB>(seen?: (sql: string) => void): Promise<Kysely<DB>> {
  const pg = spare.pop() ?? await newDb();
  onTestFinished(async () => { await pg.exec(EMPTY); spare.push(pg); });
  return new Kysely<DB>({ dialect: pgliteDialect(pg, seen) });
}
