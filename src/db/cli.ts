import path from "node:path";
import { databaseUrl, getDb } from "./client";
import { seed } from "./seed";

async function main() {
  const cmd = process.argv[2];
  const url = databaseUrl();
  console.log(url ? `Database: hosted (${new URL(url).hostname})` : "Database: local PGlite (.data/pglite)");
  const db = await getDb();
  if (cmd === "migrate") {
    if (!url) {
      console.log("No DATABASE_URL: local PGlite migrates automatically.");
    } else {
      const { migrate } = await import("drizzle-orm/node-postgres/migrator");
      await migrate(db as never, { migrationsFolder: path.resolve("drizzle") });
      console.log("Migrations applied.");
    }
  } else if (cmd === "seed") {
    await seed(db);
    console.log("Seeded Verde Smoothie Bar demo data.");
  } else {
    console.error("usage: cli.ts migrate|seed");
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
