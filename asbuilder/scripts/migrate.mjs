// Run only against a local restored SQLite snapshot and an empty, provisioned PostgreSQL schema.
// Supply independently verified totals for users, recovery, builds and ratings, in that order.
// node scripts/migrate.mjs path/to/snapshot.sqlite users recovery builds ratings [--commit]
import { DatabaseSync } from "node:sqlite";
import { Client } from "pg";
import { isDeepStrictEqual } from "node:util";

const tables = ["users","recovery","builds","ratings"];
const canonical = (rows, fields) => rows.map(row => JSON.stringify(fields.map(k => row[k]))).sort();

export async function migrate(source, target, expected, commit = false) {
  source.exec("BEGIN");
  try {
    await target.query("BEGIN");
    await target.query("LOCK TABLE users, recovery, builds, ratings IN ACCESS EXCLUSIVE MODE NOWAIT");
    for (const table of tables) {
      if ((await target.query("SELECT 1 FROM " + table + " LIMIT 1")).rowCount) throw Error(table + " is not empty");
      const cols = (await target.query("SELECT * FROM " + table + " LIMIT 0")).fields.map(f => f.name);
      const stmt = source.prepare("SELECT * FROM " + table);
      if (!isDeepStrictEqual(stmt.columns().map(c => c.name).sort(), [...cols].sort())) throw Error(table + " schema mismatch");
      const rows = stmt.all();
      if (rows.length !== expected[table]) throw Error(table + " source total differs from expected count");
      if (table === "builds") {
        for (const row of rows) for (const key of ["hidden","featured"]) {
          if (![0,1].includes(row[key])) throw Error("Invalid build visibility");
          row[key] = Boolean(row[key]);
        }
      }
      // Fixed table names, bound values. Do not decode or normalise historical build codes.
      for (let i=0; i<rows.length; i+=500) {
        await target.query("INSERT INTO " + table + " SELECT * FROM jsonb_populate_recordset(null::" + table + ", $1::jsonb)",
          [JSON.stringify(rows.slice(i,i+500))]);
      }
      const actual = (await target.query("SELECT * FROM " + table)).rows;
      if (!isDeepStrictEqual(canonical(rows,cols),canonical(actual,cols))) throw Error(table + " verification failed");
    }
    if ((await target.query("SELECT 1 FROM users LEFT JOIN recovery ON recovery.user_id=users.id WHERE recovery.user_id IS NULL LIMIT 1")).rowCount)
      throw Error("Missing account recovery data");
    const max = (await target.query("SELECT coalesce(max(id),0) AS high FROM users")).rows[0].high;
    const hasSequence = source.prepare("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").get();
    const high = hasSequence ? source.prepare("SELECT seq FROM sqlite_sequence WHERE name='users'").get()?.seq : 0;
    const next = Math.max(max,high ?? 0)+1;
    if (!Number.isSafeInteger(next) || next > 2147483647) throw Error("Invalid user sequence");
    await target.query("ALTER TABLE users ALTER COLUMN id RESTART WITH " + next);
    await target.query(commit ? "COMMIT" : "ROLLBACK");
  } catch (err) {
    await target.query("ROLLBACK");
    throw err;
  } finally {
    source.exec("ROLLBACK");
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const commit = args.at(-1) === "--commit";
  if (commit) args.pop();
  const [path,...counts] = args;
  if (!process.env.DATABASE_URL || counts.length !== 4 || !counts.every(x => /^\d+$/.test(x)) || !Number(counts[0]))
    throw Error("Set DATABASE_URL and supply SQLite path and totals for users, recovery, builds, ratings");
  const source = new DatabaseSync(path,{readOnly:true,allowExtension:false});
  const client = new Client({connectionString:process.env.DATABASE_URL, options:"-c search_path=asbuilder"});
  try {
    await client.connect();
    if ((await client.query("SELECT current_schema() AS name")).rows[0].name !== "asbuilder") throw Error("Wrong target schema");
    const expected = Object.fromEntries(tables.map((t,i)=>[t, Number(counts[i])]));
    await migrate(source,client,expected,commit);
    console.log(commit ? "Committed and verified" : "Verified, rolled back",expected);
  } catch (e) {
    console.error("Migration failed:",e.code || e.message);
    process.exitCode = 1;
  } finally {
    source.close();
    await client.end();
  }
}
