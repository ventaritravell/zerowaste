import path from "node:path";
import fs from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.resolve(process.cwd(), "drizzle");

/** In-memory PGlite with migrations applied — used by tests. */
export async function createMemoryDb(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Db;
}

/** ZWK_LOCAL_DB=1 forces the local PGlite file even when .env.local holds the hosted DATABASE_URL (safe local testing). */
export function databaseUrl(): string | undefined {
  return process.env.ZWK_LOCAL_DB === "1" ? undefined : process.env.DATABASE_URL || undefined;
}

async function createDb(): Promise<Db> {
  const url = databaseUrl();
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    // Supabase poolers speak TLS with a certificate from Supabase's own CA, which Node doesn't
    // ship. Encrypt the connection; skip chain verification only for Supabase hosts.
    const ssl = /\.supabase\.(com|co)/.test(url) ? { rejectUnauthorized: false } : undefined;
    const pool = new Pool({ connectionString: url, max: 3, ssl });
    return drizzle(pool, { schema }) as unknown as Db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = path.resolve(process.cwd(), ".data/pglite");
  fs.mkdirSync(dir, { recursive: true });
  const db = drizzle(new PGlite(dir), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Db;
}

const g = globalThis as unknown as { __zwkDb?: Promise<Db> };

/** Shared DB: Postgres when DATABASE_URL is set, otherwise a local PGlite file in `.data/`. */
export function getDb(): Promise<Db> {
  g.__zwkDb ??= createDb();
  return g.__zwkDb;
}
