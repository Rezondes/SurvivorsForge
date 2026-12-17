// Container entry: create or update the asbuilder schema (db/schema.sql only adds what is missing), then start Next.
// Never drops or rewrites data. Also the health check: `schema.mjs healthcheck`.
import { readFileSync } from "node:fs";
import pg from "pg";

if (process.argv[2] === "healthcheck") {
  const r = await fetch("http://127.0.0.1:" + (process.env.PORT || 3000) + "/asbuilder").catch(() => null);
  process.exitCode = r?.ok ? 0 : 1;
} else {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(readFileSync(new URL("./db/schema.sql", import.meta.url), "utf8"));
  } finally {
    await client.end();
  }
  await import("./server.js");
}
