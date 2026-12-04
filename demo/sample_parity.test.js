// Parity test: pages/shared/nori-sample.js (the nori the demo apps run on
// inside the browser) against a real nori. Every request goes to both and
// the answers must match: status and body, with row ids mapped.
//
// It creates a "parity" table and reads the demo apps' tables, so start a
// throwaway nori with the sample workbooks loaded:
//   go build -o /tmp/nori . && /tmp/nori -addr :8099 -data /tmp/nori-parity -admin-pass parity1234 -rate-limit 0 &
//   NORI=http://localhost:8099 NORI_PASS=parity1234 python3 demo/sample_data.py
//   NORI=http://localhost:8099 NORI_PASS=parity1234 node demo/sample_parity.test.js
"use strict";
const assert = require("assert");
const NoriSample = require("../pages/shared/nori-sample.js");

const NORI = process.env.NORI || "http://localhost:8099";
const PASS = process.env.NORI_PASS;
if (!PASS) { console.error("set NORI_PASS (and NORI) to a throwaway nori's admin password"); process.exit(2); }

let token = "";
async function real(method, path, body) {
  const init = {method, headers: {Authorization: "Bearer " + token}};
  if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = typeof body === "string" ? body : JSON.stringify(body); }
  const res = await fetch(NORI + path, init);
  if (res.status === 429) throw new Error("the nori rate-limited the test: start it with -rate-limit 0");
  return {status: res.status, body: await res.json()};
}

let sample;                  // NoriSample.Server over a copy of the real data
const ids = new Map();       // sample id -> real id
let failures = 0, checks = 0;

function mapIds(v) {
  if (Array.isArray(v)) return v.map(mapIds);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v)) out[k] = k === "id" && ids.has(v[k]) ? ids.get(v[k]) : mapIds(v[k]);
    return out;
  }
  return v;
}

// same(): one request to both; returns the real answer.
async function same(method, path, body) {
  const r = await real(method, path, body);
  const sid = path.match(/\/rows\/([^/?]+)/);
  let spath = path;
  if (sid) for (const [s, re] of ids) if (re === decodeURIComponent(sid[1])) spath = path.replace(sid[1], encodeURIComponent(s));
  const s = sample.handle(method, spath, body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  if (method === "POST" && r.status === 201 && s.status === 201) ids.set(s.body.id, r.body.id);
  checks++;
  try {
    assert.deepStrictEqual({status: s.status, body: mapIds(JSON.parse(JSON.stringify(s.body)))}, r);
  } catch (e) {
    failures++;
    console.log(`\nDIFF ${method} ${path} ${body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body)}`);
    console.log("  real:  ", JSON.stringify(r));
    console.log("  sample:", JSON.stringify(s));
  }
  return r;
}

(async () => {
  token = (await real("POST", "/api/login", {username: process.env.NORI_USER || "admin", password: PASS})).body.token;
  assert.ok(token, "login");

  // a table with every column type
  await real("DELETE", "/api/tables/parity");
  const cols = [["name", "text"], ["qty", "number"], ["reorder", "number"], ["day", "date"], ["at", "datetime"], ["code", "text"]];
  const made = await real("POST", "/api/tables", {name: "parity", columns: cols.map(([name, type]) => ({name, type}))});
  assert.strictEqual(made.status, 201, JSON.stringify(made.body));

  // the sample server starts from the real server's data
  const data = {tables: []};
  for (const t of (await real("GET", "/api/tables")).body) {
    const rows = (await real("GET", `/api/tables/${t.name}/rows?limit=1000`)).body.rows;
    data.tables.push({name: t.name, columns: t.columns, types: t.types, rows});
    rows.forEach(r => ids.set(r.id, r.id));
  }
  sample = new NoriSample.Server(data);

  // ---- writes: values each type accepts and rejects
  const inserts = [
    {name: "Beans", qty: "1,040", reorder: 200, day: "2026-12-04", at: "2026-12-04 09:30", code: "007"},
    {name: "Milk", qty: "12.50", reorder: "20", day: "4/12/2569", at: "2026-12-04T10:00:00+07:00"},
    {name: "Sugar", qty: 0.1, reorder: 1000000, day: "2026-12-04T23:30:00-05:00", at: "04/12/2026 08:05"},
    {name: "  padded  ", qty: " 3 ", day: "2026-12-04 08:00:00", at: "2026-12-04T07:15"},
    {name: "Cups", qty: "-0", reorder: "+5", at: "2569-12-04 10:00"},
    {name: "Lids", qty: "1e3", reorder: true, code: null},
    {name: "Straws", qty: 1e-7, reorder: 12345678.9},
    {qty: "lots"}, {qty: "007"}, {qty: "1e400"}, {qty: "NaN"}, {qty: "inf"}, {qty: "1e15"}, {qty: "999999999999999"},
    {day: "2026-02-30"}, {day: "31/12/2026"}, {day: "12/31/2026"}, {day: "2026-1-5"}, {day: "tomorrow"},
    {at: "2026-12-04 24:00"}, {at: "2026-12-04"}, {at: "2026-12-04 9:30"}, {at: "29/02/2567 10:00"}, {at: "2026-12-04T10:00:00.250Z"},
    {nope: 1}, {id: "ignored", name: "with id"}
  ];
  for (const row of inserts) await same("POST", "/api/tables/parity/rows", row);
  await same("POST", "/api/tables/parity/rows", "not json");
  await same("POST", "/api/tables/parity/rows", "[1,2]");
  await same("POST", "/api/tables/parity/rows", "null");
  await same("POST", "/api/tables/nope/rows", {name: "x"});

  // ---- reads
  const reads = [
    "", "?limit=3", "?limit=3&offset=2", "?offset=99", "?limit=0", "?limit=5000", "?limit=-1", "?limit=abc", "?offset=x",
    "?q=MIL", "?q=2026", "?name=s", "?name=s&name=u", "?nope=1", "?sort=nope", "?sort=qty", "?sort=qty&order=desc",
    "?sort=name", "?sort=day&order=desc", "?sort=at", "?sort=code",
    "?qty=gt:10", "?qty=gte:12.5", "?qty=lt:1,000", "?qty=eq:1040", "?qty=ne:1040", "?qty=lt:lots", "?qty=lt:", "?qty=lt: ",
    "?qty=lt:col:reorder", "?qty=gt:col:reorder", "?qty=eq:col:name", "?name=lt:a", "?name=eq:milk", "?name=ne:milk",
    "?name=eq:", "?name=ne:", "?code=eq:col:name", "?name=lt:col:code", "?qty=contains:1", "?qty=contains:col:x",
    "?day=gte:2026-12-04", "?day=lt:5/12/2026", "?day=eq:2569-12-04", "?day=gt:nope", "?at=gte:2026-12-04 03:00",
    "?at=lt:2026-12-04T10:00:00+07:00", "?at=ne:", "?qty=gt:0&name=u", "?qty=lt:col:nope", "?unknown=eq:1",
    "?name=other:x", "?q=&sort=", "?order=desc"
  ];
  for (const r of reads) await same("GET", "/api/tables/parity/rows" + r);
  await same("GET", "/api/tables/nope/rows");

  // ---- the demo apps' own queries
  const appReads = [
    "/api/tables/stock/rows?qty=lt:col:reorder_level", "/api/tables/orders/rows?status=ne:picked%20up&sort=created",
    "/api/tables/menu/rows?available=eq:no", "/api/tables/downtime/rows?reason=eq:jam", "/api/tables/downtime/rows?minutes=gte:60",
    "/api/tables/downtime/rows?minutes=lt:15&sort=minutes&order=desc", "/api/tables/work_orders/rows?qty_done=gte:col:qty_target",
    "/api/tables/visits/rows?status=waiting&sort=queue", "/api/tables/visits/rows?limit=1000", "/api/tables/schedule/rows?status=eq:draft"
  ];
  for (const p of appReads) await same("GET", p);
  await same("GET", "/api/tables");

  // ---- updates, increments and deletes
  const all = (await real("GET", "/api/tables/parity/rows?limit=100")).body.rows;
  const beans = all.find(r => r.name === "Beans").id, milk = all.find(r => r.name === "Milk").id, cups = all.find(r => r.name === "Cups").id;
  const patches = [
    [beans, {qty: {inc: -40}}], [beans, {qty: {inc: "0.1"}}], [beans, {qty: {inc: 0.2}}], [beans, {qty: {inc: 1e-13}}],
    [beans, {qty: {inc: "lots"}}], [beans, {qty: {inc: ""}}], [beans, {qty: {inc: 5, x: 1}}], [beans, {qty: {set: 5}}],
    [beans, {name: {inc: 1}}], [beans, {qty: 5, reorder: {inc: 1}}], [beans, {day: "1/1/2027", code: 42}],
    [beans, {qty: "abc"}], [beans, {nope: 1}], [beans, {}], [milk, {at: "2026-12-05 7:00", qty: 1000000}],
    [cups, {qty: {inc: 999999999999999}}], [cups, {reorder: {inc: 0.1}}], [milk, {name: null}],
    ["00000000-0000-0000-0000-000000000000", {qty: 1}], ["00000000-0000-0000-0000-000000000000", {qty: "abc"}]
  ];
  for (const [id, body] of patches) await same("PATCH", `/api/tables/parity/rows/${id}`, body);
  await same("PATCH", `/api/tables/parity/rows/${beans}`, "not json");
  await same("GET", `/api/tables/parity/rows/${beans}`);
  await same("GET", "/api/tables/parity/rows/00000000-0000-0000-0000-000000000000");
  await same("DELETE", `/api/tables/parity/rows/${cups}`);
  await same("DELETE", `/api/tables/parity/rows/${cups}`);
  await same("DELETE", `/api/tables/nope/rows/${cups}`);
  await same("GET", "/api/tables/parity/rows?sort=qty");

  await real("DELETE", "/api/tables/parity");
  console.log(`\n${checks - failures}/${checks} requests answered the same`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
