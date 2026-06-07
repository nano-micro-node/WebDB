/**
 * jsonHelper.js  — WebDB edition
 * JavaScript port of json_helper.h, with WebDB (IndexedDB) as the storage backend.
 *
 * Dependencies:
 *   - WebDB  (webdb.js + webdbapi.js from github.com/nano-micro-node/WebDB)
 *   - @msgpack/msgpack  (optional — only needed for Section 3)
 *     npm install @msgpack/msgpack
 *
 * Usage (browser):
 *   <script src="webdb.js"></script>
 *   <script src="webdbapi.js"></script>
 *   <script type="module" src="jsonHelper.js"></script>
 *
 * All public functions are exported.  Async functions are marked with "async".
 * WebDB paths follow the pattern:  "<db>/<folder>/<file>.json"
 */

// ---------------------------------------------------------------------------
// 0.  EXTERNAL FS WRAPPERS  — backed by WebDB instead of Node fs
// ---------------------------------------------------------------------------

/**
 * Read a JSON file from WebDB and return its content as a JSON string.
 * Returns "" if the file does not exist or on any error.
 *
 * @param {string} path  - WebDB path, e.g. "mydb/data/config.json"
 * @returns {Promise<string>}
 */
export async function readFile(path) {
  try {
    const file = await webdb.read(path);
    const content = file.content;
    return typeof content === "string" ? content : JSON.stringify(content);
  } catch {
    return "";
  }
}

/**
 * Write a JSON string to a WebDB file (creates or overwrites).
 *
 * @param {string} path  - WebDB path, e.g. "mydb/data/config.json"
 * @param {string} data  - JSON string to store
 * @returns {Promise<void>}
 */
export async function writeFile(path, data) {
  await webdb.upsert(path, data);
}

// ---------------------------------------------------------------------------
// 1.  CORE MERGE UTILITIES  (pure JS — no I/O)
// ---------------------------------------------------------------------------

/**
 * Shallow-merge all own keys from `source` into `destination` (mutates dest).
 * Mirrors: mergeObjects(JsonObject destination, JsonObject source)
 *
 * @param {object} destination
 * @param {object} source
 * @returns {object} destination
 */
export function mergeObjects(destination, source) {
  for (const [key, value] of Object.entries(source)) {
    destination[key] = value;
  }
  return destination;
}

/**
 * Recursively merge `src` into `dest` (mutates dest).
 * Nested objects are merged; scalars / arrays in src overwrite dest.
 * Mirrors: deepMerge(JsonObject dest, JsonObject src)
 *
 * @param {object} dest
 * @param {object} src
 * @returns {object} dest
 */
export function deepMerge(dest, src) {
  for (const [key, value] of Object.entries(src)) {
    if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      dest[key] !== null &&
      typeof dest[key] === "object" &&
      !Array.isArray(dest[key])
    ) {
      deepMerge(dest[key], value);
    } else {
      dest[key] = value;
    }
  }
  return dest;
}

// ---------------------------------------------------------------------------
// 2.  ADVANCED PATH-BASED ACCESS  (pure JS — no I/O)
// ---------------------------------------------------------------------------

/**
 * Read a value from a JSON string using a dot-separated path.
 * Returns "" when the path is missing or JSON is invalid.
 * Mirrors: jsonReadPath(const String& json, String path)
 *
 * @param {string} json  - Serialised JSON string
 * @param {string} path  - Dot-separated key path, e.g. "a.b.c"
 * @returns {string}
 *
 * @example
 * jsonReadPath('{"a":{"b":{"c":42}}}', "a.b.c")  // "42"
 */
export function jsonReadPath(json, path) {
  try {
    let obj = JSON.parse(json);
    for (const part of path.split(".")) {
      if (obj == null || typeof obj !== "object") return "";
      obj = obj[part];
    }
    return obj == null ? "" : String(obj);
  } catch {
    return "";
  }
}

/**
 * Write a value to a dot-separated path inside a JSON string.
 * Intermediate objects are created automatically if missing.
 * Returns the updated JSON string — does NOT mutate the input.
 * Mirrors: jsonWritePath(String& json, String path, T value)
 *
 * @param {string} json   - Serialised JSON string
 * @param {string} path   - Dot-separated key path, e.g. "a.b.c"
 * @param {*}      value
 * @returns {string}      - Updated JSON string
 *
 * @example
 * jsonWritePath('{}', "a.b.c", 42)  // '{"a":{"b":{"c":42}}}'
 */
export function jsonWritePath(json, path, value) {
  let doc = {};
  try { doc = JSON.parse(json); } catch { /* start fresh */ }

  const parts = path.split(".");
  let cursor = doc;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (cursor[key] == null || typeof cursor[key] !== "object") {
      cursor[key] = {};
    }
    cursor = cursor[key];
  }
  cursor[parts[parts.length - 1]] = value;
  return JSON.stringify(doc);
}

// ---------------------------------------------------------------------------
// 3.  MESSAGEPACK — stored as base64 strings inside WebDB
// ---------------------------------------------------------------------------
//
// WebDB stores text, so binary MsgPack bytes are base64-encoded before writing
// and decoded on read.  The external @msgpack/msgpack library handles encoding.

function getMsgPack() {
  if (typeof window !== "undefined" && window.MessagePack) return window.MessagePack;
  try {
    return require("@msgpack/msgpack");
  } catch {
    throw new Error(
      'MessagePack functions require "@msgpack/msgpack".\n' +
      'Run:  npm install @msgpack/msgpack'
    );
  }
}

/** Uint8Array → base64 string */
function toBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

/** base64 string → Uint8Array */
function fromBase64(b64) {
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

/**
 * Encode a JSON string to a MessagePack Uint8Array.
 * Mirrors: jsonToMsgPack(const String& json)
 *
 * @param {string} json
 * @returns {Uint8Array}
 */
export function jsonToMsgPack(json) {
  const { encode } = getMsgPack();
  return encode(JSON.parse(json));
}

/**
 * Decode a MessagePack Uint8Array back to a JSON string.
 * Mirrors: msgPackToJson(const String& packed)
 *
 * @param {Uint8Array} packed
 * @returns {string}
 */
export function msgPackToJson(packed) {
  const { decode } = getMsgPack();
  return JSON.stringify(decode(packed));
}

/**
 * Read a MsgPack file from WebDB and return its content as a JSON string.
 * The file was written with writeJsonToBinaryFile().
 * Mirrors: readBinaryFileToJson(const String& path)
 *
 * @param {string} path  - WebDB path, e.g. "mydb/bin/data.bin"
 * @returns {Promise<string>}  JSON string, or "" on error
 */
export async function readBinaryFileToJson(path) {
  try {
    const { decode } = getMsgPack();
    const file = await webdb.read(path);
    const b64 = typeof file.content === "string" ? file.content : file.content.data;
    return JSON.stringify(decode(fromBase64(b64)));
  } catch {
    return "";
  }
}

/**
 * Encode a JSON string as MessagePack and write it to a WebDB file (base64).
 * Mirrors: writeJsonToBinaryFile(const String& path, const String& jsonText)
 *
 * @param {string} path      - WebDB path, e.g. "mydb/bin/data.bin"
 * @param {string} jsonText  - JSON string to encode and store
 * @returns {Promise<void>}
 */
export async function writeJsonToBinaryFile(path, jsonText) {
  const { encode } = getMsgPack();
  const packed = encode(JSON.parse(jsonText));
  await webdb.upsert(path, toBase64(packed));
}

// ---------------------------------------------------------------------------
// 4.  STANDARD READ / WRITE  (flat key access on a JSON string — pure JS)
// ---------------------------------------------------------------------------

/**
 * Read a top-level key from a JSON string.
 * Returns "" when the key is missing or JSON is invalid.
 * Mirrors: jsonRead(const String& json, const String& name)
 *
 * @param {string} json
 * @param {string} name
 * @returns {string}
 */
export function jsonRead(json, name) {
  try {
    const doc = JSON.parse(json);
    return doc[name] == null ? "" : String(doc[name]);
  } catch {
    return "";
  }
}

/**
 * Write (or overwrite) a top-level key in a JSON string.
 * Returns the updated JSON string — does NOT mutate the input.
 * Mirrors: jsonWrite(String& json, const String& name, T value)
 *
 * @param {string} json
 * @param {string} name
 * @param {*}      value
 * @returns {string}
 */
export function jsonWrite(json, name, value) {
  let doc = {};
  try { doc = JSON.parse(json); } catch { /* start fresh */ }
  doc[name] = value;
  return JSON.stringify(doc);
}

// ---------------------------------------------------------------------------
// 5.  GENERIC QUEUE SYSTEM  — file-backed JSON arrays via WebDB
// ---------------------------------------------------------------------------

/**
 * Append `data` to the named array inside a WebDB JSON file.
 * The file is created automatically if it does not exist.
 * Mirrors: addGenericQue(...)
 *
 * @param {string} path      - WebDB path, e.g. "mydb/queues/tasks.json"
 * @param {string} arrayKey  - Key of the array inside the JSON document
 * @param {*}      data      - Item to append
 * @returns {Promise<void>}
 */
export async function addGenericQue(path, arrayKey, data) {
  const raw = await readFile(path);
  let doc = {};
  try { doc = JSON.parse(raw); } catch { /* fresh */ }
  if (!Array.isArray(doc[arrayKey])) doc[arrayKey] = [];
  doc[arrayKey].push(data);
  await writeFile(path, JSON.stringify(doc));
}

/**
 * Remove and return the first element of the named array from a WebDB JSON file.
 * Returns "" when the queue is empty or the file is missing.
 * Mirrors: popGenericQue(...)
 *
 * @param {string} path      - WebDB path
 * @param {string} arrayKey  - Key of the array inside the JSON document
 * @returns {Promise<string>}
 */
export async function popGenericQue(path, arrayKey) {
  const raw = await readFile(path);
  let doc = {};
  try { doc = JSON.parse(raw); } catch { return ""; }
  if (!Array.isArray(doc[arrayKey]) || doc[arrayKey].length === 0) return "";
  const item = doc[arrayKey].shift();
  await writeFile(path, JSON.stringify(doc));
  return String(item);
}

// ---------------------------------------------------------------------------
// 6.  WRAPPERS & DEBUG
// ---------------------------------------------------------------------------

/**
 * Embed a parsed JSON object under a named key inside another JSON string.
 * Returns the updated JSON string — does NOT mutate the input.
 * Mirrors: jwobject(String& sourceJson, const String& objectData, const String& objName)
 *
 * @param {string} sourceJson  - The outer JSON string
 * @param {string} objectData  - The inner JSON string to embed
 * @param {string} objName     - Key to assign inside the outer document
 * @returns {string}
 */
export function jwobject(sourceJson, objectData, objName) {
  let doc = {};
  try { doc = JSON.parse(sourceJson); } catch { /* fresh */ }
  try { doc[objName] = JSON.parse(objectData); } catch { doc[objName] = {}; }
  return JSON.stringify(doc);
}

/**
 * Recursively log a JSON value's structure to the console.
 * Mirrors: jsontype(JsonVariant value)
 *
 * @param {*}      value
 * @param {number} [indent=0]
 */
export function jsontype(value, indent = 0) {
  const pad = "  ".repeat(indent);
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    console.log(`${pad}{Object}`);
    for (const [k, v] of Object.entries(value)) {
      console.log(`${pad}  [K]: ${k} ->`);
      jsontype(v, indent + 1);
    }
  } else if (Array.isArray(value)) {
    console.log(`${pad}[Array]`);
    for (const v of value) jsontype(v, indent + 1);
  } else {
    console.log(`${pad}${value}`);
  }
}

/**
 * Pretty-print a JSON string to the console.
 * Mirrors: jsonDebug(const String& json)
 *
 * @param {string} json
 */
export function jsonDebug(json) {
  try {
    console.log(JSON.stringify(JSON.parse(json), null, 2));
  } catch (e) {
    console.error("jsonDebug: invalid JSON –", e.message);
  }
}
