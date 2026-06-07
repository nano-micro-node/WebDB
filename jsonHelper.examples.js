/**
 * jsonHelper.examples.js
 * ──────────────────────
 * One example per function in jsonHelper.js, using WebDB as the storage backend.
 *
 * Run in the browser after loading:
 *   <script src="webdb.js"></script>
 *   <script src="webdbapi.js"></script>
 *   <script type="module" src="jsonHelper.examples.js"></script>
 *
 * Every example is wrapped in a self-contained async function so you can
 * run them individually from the browser console:
 *   await examples.section1_mergeObjects();
 */

import {
  // Section 0 — FS wrappers (WebDB)
  readFile,
  writeFile,
  // Section 1 — Core merge utilities
  mergeObjects,
  deepMerge,
  // Section 2 — Path-based access
  jsonReadPath,
  jsonWritePath,
  // Section 3 — MessagePack
  jsonToMsgPack,
  msgPackToJson,
  readBinaryFileToJson,
  writeJsonToBinaryFile,
  // Section 4 — Standard read / write
  jsonRead,
  jsonWrite,
  // Section 5 — Queue system
  addGenericQue,
  popGenericQue,
  // Section 6 — Wrappers & debug
  jwobject,
  jsontype,
  jsonDebug,
} from "./jsonHelper.js";

// ─── shared WebDB database name used by every example ───────────────────────
const DB = "examples_db";

// Helper: make sure the DB exists before running any example
async function ensureDB() {
  const dbs = await webdb.listDBs();
  if (!dbs.find(d => d.name === DB)) {
    await webdb.createDB(DB);
  }
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 0 — FS WRAPPERS
// ════════════════════════════════════════════════════════════════════════════

/**
 * writeFile / readFile
 * Store and retrieve a plain JSON string in WebDB.
 */
async function section0_fileIO() {
  await ensureDB();

  const path = `${DB}/config/app.json`;
  const payload = JSON.stringify({ version: "1.0.0", debug: true });

  // Write
  await writeFile(path, payload);
  console.log("writeFile → stored:", payload);

  // Read back
  const result = await readFile(path);
  console.log("readFile  → loaded:", result);
  // → '{"version":"1.0.0","debug":true}'

  console.assert(result === payload, "round-trip mismatch");
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 1 — CORE MERGE UTILITIES
// ════════════════════════════════════════════════════════════════════════════

/**
 * mergeObjects
 * Shallow-merge two objects, then persist the result to WebDB.
 */
async function section1_mergeObjects() {
  await ensureDB();

  const base    = { host: "localhost", port: 3000, debug: false };
  const patch   = { port: 8080, debug: true, timeout: 5000 };

  // Merge in memory
  const merged = mergeObjects(base, patch);
  console.log("mergeObjects →", merged);
  // → { host: 'localhost', port: 8080, debug: true, timeout: 5000 }

  // Persist to WebDB
  await webdb.upsert(`${DB}/config/server.json`, merged);
  const stored = await webdb.read(`${DB}/config/server.json`);
  console.log("stored in WebDB →", stored.content);
}

/**
 * deepMerge
 * Recursively merge nested objects, then save to WebDB.
 */
async function section1_deepMerge() {
  await ensureDB();

  const base = {
    user: { name: "Alice", prefs: { theme: "light", lang: "en" } },
    version: 1,
  };
  const update = {
    user: { prefs: { theme: "dark" }, role: "admin" },
    version: 2,
  };

  deepMerge(base, update);
  console.log("deepMerge →", JSON.stringify(base, null, 2));
  // user.prefs.lang is still "en" — only theme was overwritten
  // user.role "admin" was added
  // → { user: { name:'Alice', prefs:{ theme:'dark', lang:'en' }, role:'admin' }, version:2 }

  await webdb.upsert(`${DB}/users/alice.json`, base);
  const stored = await webdb.read(`${DB}/users/alice.json`);
  console.log("stored in WebDB →", stored.content);
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 2 — PATH-BASED ACCESS
// ════════════════════════════════════════════════════════════════════════════

/**
 * jsonReadPath
 * Read a deeply nested value from a JSON string loaded out of WebDB.
 */
async function section2_jsonReadPath() {
  await ensureDB();

  // Store a nested document
  const doc = { sensor: { gps: { lat: 19.076, lng: 72.877 } } };
  await webdb.upsert(`${DB}/device/telemetry.json`, doc);

  // Load it back as a JSON string
  const file = await webdb.read(`${DB}/device/telemetry.json`);
  const json = JSON.stringify(file.content);

  // Read nested paths
  const lat = jsonReadPath(json, "sensor.gps.lat");
  const lng = jsonReadPath(json, "sensor.gps.lng");
  const missing = jsonReadPath(json, "sensor.gps.alt");

  console.log("lat →", lat);      // "19.076"
  console.log("lng →", lng);      // "72.877"
  console.log("alt →", missing);  // "" (key doesn't exist)
}

/**
 * jsonWritePath
 * Write a new nested key into a JSON string and save the result to WebDB.
 */
async function section2_jsonWritePath() {
  await ensureDB();

  // Start with existing document
  const file = await webdb.read(`${DB}/device/telemetry.json`);
  let json = JSON.stringify(file.content);

  // Add / update nested keys without touching the rest of the document
  json = jsonWritePath(json, "sensor.gps.alt", 14);
  json = jsonWritePath(json, "sensor.temp.celsius", 28.5);
  json = jsonWritePath(json, "meta.firmware", "v2.3.1");

  console.log("after jsonWritePath →", json);
  // → {"sensor":{"gps":{"lat":19.076,"lng":72.877,"alt":14},"temp":{"celsius":28.5}},"meta":{"firmware":"v2.3.1"}}

  // Persist the updated string back to WebDB
  await webdb.upsert(`${DB}/device/telemetry.json`, JSON.parse(json));
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 3 — MESSAGEPACK
// ════════════════════════════════════════════════════════════════════════════

/**
 * jsonToMsgPack / msgPackToJson
 * Encode and decode a JSON string using MessagePack (in memory).
 * Requires: @msgpack/msgpack  (npm install @msgpack/msgpack)
 */
function section3_msgPackInMemory() {
  const original = JSON.stringify({ id: 42, name: "sensor-A", active: true });

  const packed   = jsonToMsgPack(original);        // Uint8Array
  const restored = msgPackToJson(packed);           // JSON string

  console.log("original  →", original);
  console.log("packed    →", packed);               // binary Uint8Array
  console.log("restored  →", restored);

  console.assert(
    JSON.stringify(JSON.parse(original)) === JSON.stringify(JSON.parse(restored)),
    "MsgPack round-trip mismatch"
  );
}

/**
 * writeJsonToBinaryFile / readBinaryFileToJson
 * Persist MessagePack-encoded data to WebDB, read it back as JSON.
 */
async function section3_msgPackWebDB() {
  await ensureDB();

  const path    = `${DB}/bin/snapshot.bin`;
  const payload = JSON.stringify({ readings: [1.1, 2.2, 3.3], ts: Date.now() });

  // Encode as MsgPack and store in WebDB (base64-encoded string internally)
  await writeJsonToBinaryFile(path, payload);
  console.log("writeJsonToBinaryFile → stored at:", path);

  // Read back and decode to JSON
  const recovered = await readBinaryFileToJson(path);
  console.log("readBinaryFileToJson →", recovered);
  // → {"readings":[1.1,2.2,3.3],"ts":...}
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 4 — STANDARD READ / WRITE
// ════════════════════════════════════════════════════════════════════════════

/**
 * jsonRead
 * Extract a single top-level value from a JSON string fetched from WebDB.
 */
async function section4_jsonRead() {
  await ensureDB();

  const profile = { username: "bob", score: 9500, active: true };
  await webdb.upsert(`${DB}/users/bob.json`, profile);

  const file = await webdb.read(`${DB}/users/bob.json`);
  const json = JSON.stringify(file.content);

  const username = jsonRead(json, "username");   // "bob"
  const score    = jsonRead(json, "score");       // "9500"
  const missing  = jsonRead(json, "email");       // ""

  console.log("username →", username);
  console.log("score    →", score);
  console.log("email    →", missing);
}

/**
 * jsonWrite
 * Add or update a top-level key and save the modified document back to WebDB.
 */
async function section4_jsonWrite() {
  await ensureDB();

  const file = await webdb.read(`${DB}/users/bob.json`);
  let json = JSON.stringify(file.content);

  // Update score and add new field
  json = jsonWrite(json, "score", 10000);
  json = jsonWrite(json, "email", "bob@example.com");

  console.log("after jsonWrite →", json);
  // → {"username":"bob","score":10000,"active":true,"email":"bob@example.com"}

  // Save back
  await webdb.upsert(`${DB}/users/bob.json`, JSON.parse(json));
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 5 — GENERIC QUEUE SYSTEM
// ════════════════════════════════════════════════════════════════════════════

/**
 * addGenericQue
 * Enqueue multiple tasks into a WebDB-backed JSON array.
 */
async function section5_addGenericQue() {
  await ensureDB();

  const path = `${DB}/queues/tasks.json`;

  await addGenericQue(path, "tasks", { id: 1, action: "send_email",   to: "a@x.com" });
  await addGenericQue(path, "tasks", { id: 2, action: "resize_image", file: "photo.png" });
  await addGenericQue(path, "tasks", { id: 3, action: "send_sms",     to: "+1234567890" });

  const file = await webdb.read(path);
  console.log("queue after 3 enqueues →", file.content);
  // → { tasks: [ {id:1,...}, {id:2,...}, {id:3,...} ] }
}

/**
 * popGenericQue
 * Dequeue tasks one at a time (FIFO) from the WebDB-backed queue.
 */
async function section5_popGenericQue() {
  await ensureDB();

  const path = `${DB}/queues/tasks.json`;

  const task1 = await popGenericQue(path, "tasks");
  console.log("popped →", task1);
  // → '{"id":1,"action":"send_email","to":"a@x.com"}'

  const task2 = await popGenericQue(path, "tasks");
  console.log("popped →", task2);
  // → '{"id":2,"action":"resize_image","file":"photo.png"}'

  const file = await webdb.read(path);
  console.log("queue after 2 pops →", file.content);
  // → { tasks: [ {id:3,...} ] }
}

// ════════════════════════════════════════════════════════════════════════════
// SECTION 6 — WRAPPERS & DEBUG
// ════════════════════════════════════════════════════════════════════════════

/**
 * jwobject
 * Embed a sub-document JSON string under a key inside another JSON string,
 * then save the assembled document to WebDB.
 */
async function section6_jwobject() {
  await ensureDB();

  const outer  = JSON.stringify({ deviceId: "dev-001", firmware: "v2" });
  const inner  = JSON.stringify({ lat: 19.076, lng: 72.877, alt: 14 });

  const result = jwobject(outer, inner, "gps");
  console.log("jwobject →", result);
  // → {"deviceId":"dev-001","firmware":"v2","gps":{"lat":19.076,"lng":72.877,"alt":14}}

  await webdb.upsert(`${DB}/device/status.json`, JSON.parse(result));
  console.log("saved to WebDB ✓");
}

/**
 * jsontype
 * Walk and log the type structure of a document loaded from WebDB.
 */
async function section6_jsontype() {
  await ensureDB();

  const file = await webdb.read(`${DB}/device/status.json`);
  console.log("--- jsontype output ---");
  jsontype(file.content);
  // {Object}
  //   [K]: deviceId ->
  //     dev-001
  //   [K]: firmware ->
  //     v2
  //   [K]: gps ->
  //     {Object}
  //       [K]: lat ->  19.076
  //       [K]: lng ->  72.877
  //       [K]: alt ->  14
}

/**
 * jsonDebug
 * Pretty-print a JSON string from WebDB to the console for quick inspection.
 */
async function section6_jsonDebug() {
  await ensureDB();

  const file = await webdb.read(`${DB}/device/status.json`);
  const json = JSON.stringify(file.content);

  console.log("--- jsonDebug output ---");
  jsonDebug(json);
  // {
  //   "deviceId": "dev-001",
  //   "firmware": "v2",
  //   "gps": {
  //     "lat": 19.076,
  //     "lng": 72.877,
  //     "alt": 14
  //   }
  // }
}

// ════════════════════════════════════════════════════════════════════════════
// FULL END-TO-END DEMO
// Runs every section in order and cleans up the DB at the end.
// ════════════════════════════════════════════════════════════════════════════

async function runAll() {
  console.group("▶  Section 0 — FS Wrappers");
  await section0_fileIO();
  console.groupEnd();

  console.group("▶  Section 1 — mergeObjects");
  await section1_mergeObjects();
  console.groupEnd();

  console.group("▶  Section 1 — deepMerge");
  await section1_deepMerge();
  console.groupEnd();

  console.group("▶  Section 2 — jsonReadPath");
  await section2_jsonReadPath();
  console.groupEnd();

  console.group("▶  Section 2 — jsonWritePath");
  await section2_jsonWritePath();
  console.groupEnd();

  console.group("▶  Section 3 — MsgPack in-memory");
  section3_msgPackInMemory();
  console.groupEnd();

  console.group("▶  Section 3 — MsgPack → WebDB");
  await section3_msgPackWebDB();
  console.groupEnd();

  console.group("▶  Section 4 — jsonRead");
  await section4_jsonRead();
  console.groupEnd();

  console.group("▶  Section 4 — jsonWrite");
  await section4_jsonWrite();
  console.groupEnd();

  console.group("▶  Section 5 — addGenericQue");
  await section5_addGenericQue();
  console.groupEnd();

  console.group("▶  Section 5 — popGenericQue");
  await section5_popGenericQue();
  console.groupEnd();

  console.group("▶  Section 6 — jwobject");
  await section6_jwobject();
  console.groupEnd();

  console.group("▶  Section 6 — jsontype");
  await section6_jsontype();
  console.groupEnd();

  console.group("▶  Section 6 — jsonDebug");
  await section6_jsonDebug();
  console.groupEnd();

  // Clean up — wipe the demo database
  await webdb.deleteDB(DB);
  console.log("✅  All examples passed. Demo DB deleted.");
}

// Export individual examples for interactive use in the console
export const examples = {
  runAll,
  section0_fileIO,
  section1_mergeObjects,
  section1_deepMerge,
  section2_jsonReadPath,
  section2_jsonWritePath,
  section3_msgPackInMemory,
  section3_msgPackWebDB,
  section4_jsonRead,
  section4_jsonWrite,
  section5_addGenericQue,
  section5_popGenericQue,
  section6_jwobject,
  section6_jsontype,
  section6_jsonDebug,
};

// Auto-run when loaded as a module
runAll();
