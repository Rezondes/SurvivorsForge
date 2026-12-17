import { Pool } from "pg";

type Row = Record<string, unknown>;
const cache = globalThis as typeof globalThis & { asbuilderPool?: Pool };
function pool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  return cache.asbuilderPool ??= new Pool({
    connectionString,
    options: "-c search_path=asbuilder -c timezone=UTC",
    max: 8,
    allowExitOnIdle: true,
  });
}

// Query construction must be lazy: transaction() runs every statement on the same connection.
class Query implements PromiseLike<Row[]> {
  constructor(readonly text: string, readonly values: unknown[]) {}
  then<A = Row[], B = never>(ok?: ((rows: Row[]) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return pool().query<Row>(this.text, this.values).then(r => r.rows).then(ok, no);
  }
}

export function postgres() {
  function sql(parts: TemplateStringsArray, ...values: unknown[]) {
    return new Query(parts.reduce((s, part, i) => s + "$" + i + part), values);
  }
  sql.transaction = async (queries: Query[]): Promise<Row[][]> => {
    const client = await pool().connect();
    try {
      await client.query("BEGIN");
      const results: Row[][] = [];
      for (const q of queries) results.push((await client.query<Row>(q.text, q.values)).rows);
      await client.query("COMMIT");
      return results;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  };
  return sql;
}
