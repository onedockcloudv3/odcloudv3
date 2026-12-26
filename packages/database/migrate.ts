import pg from "pg";
import {readFile, readdir} from "node:fs/promises";

export async function migrateDatabase(connectionString: string) {
  const client = new pg.Client({connectionString, connectionTimeoutMillis: 5000});
  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '30s'");
    await client.query("SELECT pg_advisory_xact_lock(7132941)");
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY)");
    const directory = new URL("./", import.meta.url);
    const files = (await readdir(directory)).filter(file => /^\d{3,4}\.sql$/.test(file)).sort((a,b)=>{const order=(f:string)=>{const n=Number(f.slice(0,-4));// 972 writes columns that 074 adds, so it must run after 074 (position 1074).
      return n===972?1074.5:n>=1000?5000+n:n===996?4000:n>=889&&n<=899?3000+(899-n):n>=58&&n<900?n+1000:n;};return order(a)-order(b);});
    for (const file of files) {
      const version = file.slice(0, -4);
      const applied = await client.query("SELECT version FROM schema_migrations WHERE version = $1", [version]);
      if (applied.rowCount) continue;
      await client.query(await readFile(new URL(file, directory), "utf8"));
      await client.query("INSERT INTO schema_migrations VALUES ($1)", [version]);
    }
    await client.query("COMMIT");
  } finally {
    // Closing the connection also rolls back any transaction left open by an error.
    await client.end();
  }
}
