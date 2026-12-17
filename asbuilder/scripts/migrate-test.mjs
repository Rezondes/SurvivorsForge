import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { migrate } from "./migrate.mjs";

const url = new URL(process.env.DATABASE_URL);
assert(["localhost","127.0.0.1"].includes(url.hostname), "Only use a disposable local PostgreSQL instance");
const client = new Client({connectionString:url.href});
const schema = "test_" + randomUUID().replaceAll("-","");
const db = new DatabaseSync(":memory:");
db.exec(`
 CREATE TABLE users(id INTEGER, name TEXT, name_lower TEXT, tag TEXT, created_at TEXT);
 CREATE TABLE recovery(user_id INTEGER, code_hash TEXT);
 CREATE TABLE builds(id TEXT, owner_id INTEGER, uid TEXT, class TEXT, name TEXT, code TEXT, talent TEXT, spec TEXT,
   spells TEXT, created_at TEXT, updated_at TEXT, hidden INTEGER, featured INTEGER, reports INTEGER, rating_sum INTEGER, rating_count INTEGER, views INTEGER);
 CREATE TABLE ratings(build_id TEXT, user_id INTEGER, stars INTEGER, created_at TEXT, updated_at TEXT);
 INSERT INTO users VALUES (3,'Örnek','örnek','0003','a'),(9,'İkinci','ikinci','0009','b');
 INSERT INTO recovery VALUES (3,'synthetic-3'),(9,'synthetic-9');
 INSERT INTO builds VALUES ('aaa',3,'same','mage','a','raw-old-code','opaque',NULL,',spell,','A','B',0,1,1,4,1,5),
                           ('bbb',9,'same','rogue','b','raw-new-code','','spec','','C','D',1,0,0,0,0,0);
 INSERT INTO ratings VALUES ('aaa',9,4,'E','F');
`);
await client.connect();
try {
  await client.query(readFileSync(new URL("../db/schema.sql", import.meta.url),"utf8").replaceAll("asbuilder",schema));
  function count() { return client.query("SELECT count(*)::int AS n FROM users").then(r=>r.rows[0].n); }
  const totals = {users:2,recovery:2,builds:2,ratings:1};
  await migrate(db,client,totals,false);
  assert.equal(await count(),0);
  await assert.rejects(migrate(db,client,{...totals,builds:3},true));
  db.exec("UPDATE builds SET owner_id=33 WHERE id='aaa'");
  await assert.rejects(migrate(db,client,totals,true));
  assert.equal(await count(),0);
  db.exec("UPDATE builds SET owner_id=3 WHERE id='aaa'");
  await migrate(db,client,totals,true);
  await assert.rejects(migrate(db,client,totals,true), /not empty/);
  assert.equal(await count(),2);
  assert.deepEqual((await client.query("SELECT owner_id,hidden,featured,code FROM builds ORDER BY id")).rows,
    [{owner_id:3,hidden:false,featured:true,code:"raw-old-code"},{owner_id:9,hidden:true,featured:false,code:"raw-new-code"}]);
  assert.equal((await client.query("INSERT INTO users(name,name_lower,tag) VALUES ('third','third','9012') RETURNING id")).rows[0].id,10);
  console.log("PASS: dry run, count mismatch, orphan rollback, exact ownership/content, duplicate UID across users, rerun refusal, identity sequence");
} finally {
  await client.query("DROP SCHEMA "+schema+" CASCADE");
  await client.end();
  db.close();
}
