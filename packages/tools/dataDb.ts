// SQLite tools (read-only access to picked database files; new databases written from CSV/JSON) and SQL generators.
import { inflateSync } from "fflate";
import { file, tool, unb64, type Bytes, type Check, type Field, type Inputs, type Out, type Tool } from "./kit";
import { colType, column, jsonTable, parseJson, sqlId, sqlLit, table, toCsv, typedTable, type SqlCol, type Table } from "./dataLib";
import { createSql, dumpSql, integrity, SqliteDb, sqlReady, writeSqlite, type SqlValue } from "./dataSqlite";

// pets(id INTEGER PRIMARY KEY, name, kind, age REAL, photo BLOB) + index, tags(...) WITHOUT ROWID, view cats — made by sqlite3, 512-byte pages
const FIXTURE = "7VM7TsNAEJ3xGhsQECRjpWS6ECmioUZKAgtYODE4GwIVMsQECxIjYgEd4hg0nIELcAEkjgAdBQUcAbFrEJ9QQAvKk8a77816ZnbGrq26URLSTnzYDhKaAQ0QR4pEAGBI0+EDeg9H+BkGTJ9fjqYvXgCeYhEe5ebXqOimbduDZ3gUhcfbQdJVNufzkuC05vAGKU6lGtW4y+cEdYJ2SAu+V6GDUDoaS9zntBd1mrM5eTK3ysysbePZQBJs7YdJ0Ooq098CilLZ5aSUKfkgwdcFrfhOpeRv0DLfKFCHnKrIU8MRS15dkO81nPlZzchO2liXOcITlXRTpVMb9hbWqc7zdXp3kVdNyZQi+S6+VuSkFSldmfalovR01FTJ+SL3e2pSN05LrXrS6q5bSC+cagUKWiHJWFI82I2TmMquV85/7rCaDcMrwDu8kUsffwljzICsBbAcJTn1a2Q0AywLx/3wpBm3zOvnCVSCCSJuS3dx5HuI4XT+t4CPeIv3/Zb+K5jMQjl3plb5QWgGs4Yk752/hg+AD/jUb9g/hs4yQ8EAy+CW9ll+AQ==";
const fixture = () => file("pets.db", inflateSync(unb64(FIXTURE)), "application/vnd.sqlite3");
const DB: Field = { name: "db", label: "SQLite database", kind: "file", accept: ".db,.sqlite,.sqlite3,application/vnd.sqlite3,application/x-sqlite3" };
const dbTool = (id: string, name: string, summary: string, extra: Field[], run: (db: SqliteDb, i: Inputs) => Out, tests: Check[]): Tool =>
  tool({ id, name, summary, group: "data", in: [DB, ...extra], run: async (i) => { await sqlReady; return run(new SqliteDb((i.db as Bytes).data), i); }, tests });
const jsonCell = (v: SqlValue) => (v instanceof Uint8Array ? `x'${Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("")}'` : v);
const tableName = (i: Inputs) => String(i.table ?? "").trim() || "data";

const toText = (v: SqlValue) => (v === null ? "" : typeof v === "number" ? String(+v.toPrecision(15)) : String(v));
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
/** Rows of a SELECT as objects (blobs as X'..' hex). */
const query = (db: SqliteDb, sql: string) => db.all(sql).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? `X'${hex(v)}'` : v])));
function insertSql(t: Table, name: string, create: boolean, batch: number) {
  const { cols, rows } = typedTable(t), out = create ? [createSql(name, cols)] : [], n = Math.max(1, Math.floor(batch) || 500);
  for (let k = 0; k < rows.length; k += n) out.push(`INSERT INTO ${sqlId(name)} (${cols.map((c) => sqlId(c.name)).join(", ")}) VALUES\n${rows.slice(k, k + n).map((r) => `  (${r.map(sqlLit).join(", ")})`).join(",\n")};`);
  return out.join("\n");
}
const DIALECT: Record<string, Record<string, string> & { q: string }> = {
  sqlite: { integer: "INTEGER", real: "REAL", boolean: "INTEGER", date: "TEXT", datetime: "TEXT", text: "TEXT", empty: "TEXT", q: '"' },
  postgres: { integer: "BIGINT", real: "DOUBLE PRECISION", boolean: "BOOLEAN", date: "DATE", datetime: "TIMESTAMP", text: "TEXT", empty: "TEXT", q: '"' },
  mysql: { integer: "BIGINT", real: "DOUBLE", boolean: "BOOLEAN", date: "DATE", datetime: "DATETIME", text: "TEXT", empty: "TEXT", q: "`" },
};
const newDb = (name: string, t: { cols: SqlCol[]; rows: (number | string | null)[][] }) => file(`${name.replace(/[^\w.-]+/g, "_")}.sqlite`, writeSqlite(name, t.cols, t.rows), "application/vnd.sqlite3");
const readBack = (o: Out, sql: string) => JSON.stringify(query(new SqliteDb((o as Bytes).data), sql));
const made = (csv: string, name = "data") => newDb(name, typedTable(table(csv)));

export const tools: Tool[] = [
  dbTool("data.sqlite-dump", "SQLite Dump to SQL", "The whole database as SQL statements (like sqlite3 .dump).", [], (db) => dumpSql(db), [
    [{ db: fixture() }, "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nCREATE TABLE pets(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT, age REAL, photo BLOB);\nINSERT INTO pets VALUES(1,'Tom','cat',3.5,NULL);\nINSERT INTO pets VALUES(2,'Rex','dog',7.0,X'CAFE');\nINSERT INTO pets VALUES(3,'Kit''s','cat',NULL,NULL);\nCREATE TABLE tags(tag TEXT PRIMARY KEY, n INT) WITHOUT ROWID;\nINSERT INTO tags VALUES('a',1);\nINSERT INTO tags VALUES('b',2);\nCREATE VIEW cats AS SELECT name FROM pets WHERE kind='cat';\nCREATE INDEX pets_kind ON pets(kind);\nCOMMIT;"],
    [{ get db() { return made("a,b\n1,x'y\n2,"); } }, "PRAGMA foreign_keys=OFF;\nBEGIN TRANSACTION;\nCREATE TABLE data (a INTEGER, b TEXT);\nINSERT INTO data VALUES(1,'x''y');\nINSERT INTO data VALUES(2,NULL);\nCOMMIT;"],
  ]),
  tool({
    id: "data.sqlite-integrity", name: "SQLite Integrity Check", summary: "Walk every page and b-tree of a database and report damage (ok when sound).", group: "data", in: [DB],
    run: async (i) => (await sqlReady, integrity((i.db as Bytes).data).join("\n")),
    tests: [
      [{ db: fixture() }, "ok"],
      [{ db: (() => { const f = fixture(); f.data[512] = 7; return f; })() }, "database disk image is malformed"],
      [{ db: file("x.db", "not a database") }, "Not a SQLite 3 database"],
    ],
  }),
  dbTool("data.sqlite-query", "Query SQLite (read-only)", "Run a SELECT against a database file; rows come back as JSON.", [{ name: "sql", label: "SQL", kind: "long", value: "SELECT name FROM sqlite_master WHERE type = 'table'" }], (db, i) => query(db, String(i.sql ?? "")), [
    [{ db: fixture(), sql: "SELECT kind, count(*) AS n, avg(age) AS age FROM pets GROUP BY kind ORDER BY n DESC" }, [{ kind: "cat", n: 2, age: 3.5 }, { kind: "dog", n: 1, age: 7 }]],
    [{ db: fixture(), sql: "select p.name, t.tag from pets p left join tags t on t.n = p.id where p.name like 'k%' or p.id = 1 order by 1" }, [{ name: "Kit's", tag: null }, { name: "Tom", tag: "a" }]],
    [{ db: fixture(), sql: "SELECT * FROM cats" }, [{ name: "Tom" }, { name: "Kit's" }]],
  ]),
  dbTool("data.sqlite-schema", "SQLite Schema", "The CREATE statements of every table, index, view and trigger.", [], (db) => db.schema.filter((s) => s.sql).map((s) => `${s.sql};`).join("\n"), [
    [{ db: fixture() }, "CREATE TABLE pets(id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT, age REAL, photo BLOB);\nCREATE INDEX pets_kind ON pets(kind);\nCREATE TABLE tags(tag TEXT PRIMARY KEY, n INT) WITHOUT ROWID;\nCREATE VIEW cats AS SELECT name FROM pets WHERE kind='cat';"],
    [{ get db() { return newDb("select", jsonTable([{ "a b": 1 }])); } }, 'CREATE TABLE "select" ("a b" INTEGER);'],
  ]),
  dbTool("data.sqlite-table-counts", "SQLite Row Counts", "Every table with its number of rows.", [], (db) => Object.fromEntries(db.tables().map((t) => [t.name, db.count(t.name)])), [[{ db: fixture() }, { pets: 3, tags: 2 }], [{ get db() { return made("a", "empty"); } }, { empty: 0 }]]),
  dbTool("data.sqlite-table-to-csv", "SQLite Table to CSV", "Export one table as CSV with a header row.", [{ name: "table" }], (db, i) => {
    const t = db.table(String(i.table ?? "")), rows = [...db.tableRows(t.name)], head = rows[0] ? Object.keys(rows[0]) : [];
    return toCsv([head, ...rows.map((r) => Object.values(r).map((v) => (v instanceof Uint8Array ? jsonCell(v) : v === null ? "" : toText(v))))]);
  }, [[{ db: fixture(), table: "pets" }, "id,name,kind,age,photo\n1,Tom,cat,3.5,\n2,Rex,dog,7,x'cafe'\n3,Kit's,cat,,"], [{ db: fixture(), table: "TAGS" }, "tag,n\na,1\nb,2"]]),
  dbTool("data.sqlite-table-to-json", "SQLite Table to JSON", "Every row of one table as a JSON array of objects.", [{ name: "table" }], (db, i) => [...db.tableRows(String(i.table ?? ""))].map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, jsonCell(v)]))), [
    [{ db: fixture(), table: "pets" }, [{ id: 1, name: "Tom", kind: "cat", age: 3.5, photo: null }, { id: 2, name: "Rex", kind: "dog", age: 7, photo: "x'cafe'" }, { id: 3, name: "Kit's", kind: "cat", age: null, photo: null }]],
    [{ db: fixture(), table: "tags" }, [{ tag: "a", n: 1 }, { tag: "b", n: 2 }]],
  ]),
  dbTool("data.sqlite-tables", "SQLite Tables", "The names of the tables in a database.", [], (db) => db.tables().map((t) => t.name).join("\n"), [[{ db: fixture() }, "pets\ntags"], [{ get db() { return made("a\n1", "my t"); } }, "my t"]]),
  tool({
    id: "data.csv-to-sql", name: "CSV to SQL INSERT", summary: "CREATE TABLE (types detected) plus batched INSERT statements with safe quoting.", group: "data",
    in: [{ name: "csv", label: "CSV", kind: "long" }, { name: "table", value: "data" }, { name: "create", label: "Include CREATE TABLE", kind: "bool", value: true }, { name: "batch", label: "Rows per INSERT", kind: "number", value: 500 }],
    run: (i) => insertSql(table(String(i.csv ?? "")), tableName(i), i.create !== false, Number(i.batch ?? 500)),
    tests: [
      [{ csv: "id,name,score\n1,O'Neil,9.5\n2,,7", table: "people" }, "CREATE TABLE people (id INTEGER, name TEXT, score REAL);\nINSERT INTO people (id, name, score) VALUES\n  (1, 'O''Neil', 9.5),\n  (2, NULL, 7);"],
      [{ csv: "select\nx\ny\nz", create: false, batch: 2 }, 'INSERT INTO data ("select") VALUES\n  (\'x\'),\n  (\'y\');\nINSERT INTO data ("select") VALUES\n  (\'z\');'],
    ],
  }),
  tool({
    id: "data.csv-sql-schema", name: "CSV to SQL CREATE TABLE", summary: "Infer column types from a CSV and write a CREATE TABLE statement for SQLite, PostgreSQL or MySQL.", group: "data",
    in: [{ name: "csv", label: "CSV", kind: "long" }, { name: "dialect", kind: "choice", options: Object.keys(DIALECT), value: "sqlite" }, { name: "table", value: "data" }],
    run: (i) => {
      const t = table(String(i.csv ?? "")), d = DIALECT[i.dialect] ?? DIALECT.sqlite, q = (s: string) => d.q + s.replace(new RegExp(d.q, "g"), d.q + d.q) + d.q;
      return `CREATE TABLE ${q(tableName(i))} (\n${t.head.map((h, k) => { const vals = column(t, k); return `  ${q(h)} ${d[colType(vals)]}${vals.length && vals.every((v) => v.trim() !== "") ? " NOT NULL" : ""}`; }).join(",\n")}\n);`;
    },
    tests: [
      [{ csv: "id,name,price,day,ok\n1,a,1.5,2024-01-02,true\n2,,2,2024-02-03,false", dialect: "postgres", table: "items" }, 'CREATE TABLE "items" (\n  "id" BIGINT NOT NULL,\n  "name" TEXT,\n  "price" DOUBLE PRECISION NOT NULL,\n  "day" DATE NOT NULL,\n  "ok" BOOLEAN NOT NULL\n);'],
      [{ csv: "a\n1", dialect: "mysql" }, "CREATE TABLE `data` (\n  `a` BIGINT NOT NULL\n);"],
    ],
  }),
  tool({
    id: "data.csv-to-sqlite", name: "CSV to SQLite Database", summary: "A new SQLite database file holding the CSV as a table (column types detected).", group: "data",
    in: [{ name: "csv", label: "CSV", kind: "long" }, { name: "table", value: "data" }],
    run: async (i) => (await sqlReady, newDb(tableName(i), typedTable(table(String(i.csv ?? ""))))),
    tests: [
      [{ csv: "id,name,score\n1,Ann,9.5\n2,Bo,", table: "people" }, (o) => (o as Bytes).name === "people.sqlite" && readBack(o, "select * from people") === JSON.stringify([{ id: 1, name: "Ann", score: 9.5 }, { id: 2, name: "Bo", score: null }]) && integrity((o as Bytes).data)[0] === "ok"],
      [{ csv: "n,t\n" + Array.from({ length: 3000 }, (_, k) => `${k},${"row " + k + " ".repeat(k % 5 ? 0 : 900)}`).join("\n") }, (o) => readBack(o, "select count(*) c, sum(n) s, max(length(t)) m from data") === JSON.stringify([{ c: 3000, s: 4498500, m: 908 }]) && integrity((o as Bytes).data)[0] === "ok"],
    ],
  }),
  tool({
    id: "data.json-to-sqlite", name: "JSON to SQLite Database", summary: "A new SQLite database file from a JSON array of objects (column types detected; nested values stored as JSON).", group: "data",
    in: [{ name: "json", label: "JSON", kind: "long" }, { name: "table", value: "data" }],
    run: async (i) => (await sqlReady, newDb(tableName(i), jsonTable(parseJson(i.json)))),
    tests: [
      [{ json: '[{"id":1,"tags":["a"],"ok":true},{"id":2,"price":1.25}]' }, (o) => readBack(o, "select id, tags, ok, price, typeof(price) t from data order by id") === JSON.stringify([{ id: 1, tags: '["a"]', ok: 1, price: null, t: "null" }, { id: 2, tags: null, ok: null, price: 1.25, t: "real" }])],
      [{ json: '{"name":"solo"}', table: "one row" }, (o) => (o as Bytes).name === "one_row.sqlite" && readBack(o, 'select * from "one row"') === JSON.stringify([{ name: "solo" }])],
    ],
  }),
];

