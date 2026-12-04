/*
 * nori-sample.js: a small nori that runs inside the page.
 *
 * The demo apps (clinic, factory, cafe) run on it by default, so every
 * visitor gets their own copy of the sample data, kept in this browser's
 * localStorage: nobody else sees the changes and nothing resets them but
 * the "Reset sample data" button. The landing page's live stage uses its
 * normalize() so the values it accepts and rejects match the server.
 *
 * It answers the part of the nori API the apps use, with the same rules:
 *   POST /api/login, POST /api/logout, GET /api/me, GET /api/tables
 *   GET    /api/tables/{t}/rows      limit, offset, q, sort, order, and
 *                                    column filters: plain contains-match
 *                                    or eq/ne/lt/lte/gt/gte/contains:,
 *                                    with col:<name> operands
 *   GET    /api/tables/{t}/rows/{id}
 *   POST   /api/tables/{t}/rows
 *   PATCH  /api/tables/{t}/rows/{id} values, or {"col": {"inc": n}}
 *   DELETE /api/tables/{t}/rows/{id}
 * Statuses and error messages are the server's. The rules mirror
 *   internal/store/types.go   NormalizeColumn (number, date, datetime)
 *   internal/store/rows.go    GetRows, sortEntries, UpdateRowOps, addNumber
 *   internal/store/filter.go  compileConds, matchCond
 *   internal/api/rows.go      listRows, rowValues, rowUpdate
 * and demo/sample_parity.test.js runs the same requests against a real
 * nori and this file and compares the answers. When those Go files
 * change, change this one and run that test.
 *
 * Not covered: sign-in and roles (sample mode is one admin), import,
 * export, tables and columns admin, users, keys, the audit log.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NoriSample = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------- values

  // Go's %q, close enough for cell values: JSON quoting with Go's escapes
  // for control characters.
  function q(s) {
    return JSON.stringify(String(s)).replace(/\\u00([0-9a-f]{2})/g, function (m, h) {
      var c = parseInt(h, 16);
      var named = {7: "\\a", 11: "\\v"};
      return named[c] || "\\x" + h;
    }).replace(/\x7f/g, "\\x7f");
  }

  // strconv.ParseFloat for decimal input: {ok, f}. "inf", "infinity" and
  // "nan" parse (callers reject them); out-of-range values do not.
  var DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  function parseFloatGo(s) {
    if (DECIMAL.test(s)) {
      var f = Number(s);
      return isFinite(f) ? {ok: true, f: f} : {ok: false};
    }
    if (/^[+-]?inf(inity)?$/i.test(s)) return {ok: true, f: s[0] === "-" ? -Infinity : Infinity};
    if (/^nan$/i.test(s)) return {ok: true, f: NaN};
    return {ok: false};
  }

  // strconv.FormatFloat(f, 'f', -1, 64): shortest digits, never an exponent.
  function formatFloat(f) {
    if (f === 0) return Object.is(f, -0) ? "-0" : "0";
    var s = String(f);
    var m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
    if (!m) return s;
    var digits = m[2] + (m[3] || ""), exp = Number(m[4]);
    if (exp < 0) return m[1] + "0." + "0".repeat(-exp - 1) + digits;
    return m[1] + digits + "0".repeat(Math.max(0, exp - digits.length + 1));
  }

  // fmt.Sprint of a JSON value, the way the server turns a request body
  // value into the string it stores.
  function sprint(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "string") return v;
    if (typeof v === "boolean") return String(v);
    if (typeof v === "number") { // %v is %g with shortest digits: an exponent below 1e-4 and from 1e6
      if (v === 0) return Object.is(v, -0) ? "-0" : "0";
      var m = /^(-?[\d.]+)e([+-])(\d+)$/.exec(v.toExponential()), exp = Number(m[2] + m[3]);
      if (exp < -4 || exp >= 6) return m[1] + "e" + m[2] + (m[3].length < 2 ? "0" : "") + m[3];
      return String(v);
    }
    if (Array.isArray(v)) return "[" + v.map(sprint).join(" ") + "]";
    return "map[" + Object.keys(v).sort().map(function (k) { return k + ":" + sprint(v[k]); }).join(" ") + "]";
  }

  function pad(n, w) { var s = String(n); while (s.length < w) s = "0" + s; return s; }
  function leap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysIn(y, m) { return [31, leap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }

  // A wall-clock time as the parsed fields; null when out of range, like
  // time.Parse's "month/day/hour out of range".
  function wall(y, mo, d, h, mi, s, off) {
    y = +y; mo = +mo; d = +d; h = +(h || 0); mi = +(mi || 0); s = +(s || 0);
    if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h > 23 || mi > 59 || s > 59) return null;
    return {y: y, mo: mo, d: d, h: h, mi: mi, s: s, off: off || 0};
  }
  // time.Time.AddDate(-543, 0, 0) for a Buddhist Era year, then the
  // fields again (Feb 29 of a year that is not leap in CE rolls over).
  function buddhist(t, on) {
    if (!on || t.y < 2400) return t;
    var dt = new Date(0);
    dt.setUTCFullYear(t.y - 543, t.mo - 1, t.d);
    return {y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate(), h: t.h, mi: t.mi, s: t.s, off: t.off};
  }
  function fmtDate(t) { return pad(t.y, 4) + "-" + pad(t.mo, 2) + "-" + pad(t.d, 2); }
  function fmtUTC(t) {
    var dt = new Date(0);
    dt.setUTCFullYear(t.y, t.mo - 1, t.d);
    dt.setUTCHours(t.h, t.mi, t.s, 0);
    dt = new Date(dt.getTime() - t.off * 60000);
    return pad(dt.getUTCFullYear(), 4) + "-" + pad(dt.getUTCMonth() + 1, 2) + "-" + pad(dt.getUTCDate(), 2) +
      "T" + pad(dt.getUTCHours(), 2) + ":" + pad(dt.getUTCMinutes(), 2) + ":" + pad(dt.getUTCSeconds(), 2) + "Z";
  }

  var FRAC = "(?:[.,]\\d+)?";
  var RE = {
    date: /^(\d{4})-(\d{2})-(\d{2})$/,
    rfc3339: new RegExp("^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{2}):(\\d{2}):(\\d{2})" + FRAC + "(Z|([+-])(\\d{2}):(\\d{2}))$"),
    spaceSec: new RegExp("^(\\d{4})-(\\d{2})-(\\d{2}) (\\d{1,2}):(\\d{2}):(\\d{2})" + FRAC + "$"),
    spaceMin: /^(\d{4})-(\d{2})-(\d{2}) (\d{1,2}):(\d{2})$/,
    tMin: /^(\d{4})-(\d{2})-(\d{2})T(\d{1,2}):(\d{2})$/,
    tSec: new RegExp("^(\\d{4})-(\\d{2})-(\\d{2})T(\\d{1,2}):(\\d{2}):(\\d{2})" + FRAC + "$"),
    slash: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
    slashTime: /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2})$/
  };
  function rfc3339(v) {
    var m = RE.rfc3339.exec(v);
    if (!m) return null;
    var off = 0;
    if (m[7] !== "Z") {
      if (+m[9] > 23 || +m[10] > 59) return null;
      off = (m[8] === "-" ? -1 : 1) * (+m[9] * 60 + +m[10]);
    }
    return wall(m[1], m[2], m[3], m[4], m[5], m[6], off);
  }
  function ymd(re, v) { var m = re.exec(v); return m && wall(m[1], m[2], m[3], m[4], m[5], m[6]); }
  function slash(re, v, order) {
    var m = re.exec(v);
    if (!m) return null;
    var day = order === "mdy" ? m[2] : m[1], month = order === "mdy" ? m[1] : m[2];
    return wall(m[3], month, day, m[4], m[5]);
  }

  // NormalizeColumn: {ok: true, v} with the canonical string, or
  // {ok: false, err} with the server's message (without its
  // `column "x": ` prefix). opts: {dateOrder: "dmy"|"mdy", buddhist: bool},
  // the server's defaults when left out.
  function normalize(type, raw, opts) {
    opts = opts || {};
    var order = opts.dateOrder || "dmy", be = opts.buddhist !== false;
    raw = raw === undefined || raw === null ? "" : String(raw);
    var v = raw.trim();
    if (v === "") return {ok: true, v: ""};
    var t;
    switch (type) {
      case "number":
        var cleaned = v.replace(/,/g, ""), digits = cleaned.replace(/^[+-]+/, "");
        if (digits.length > 1 && digits[0] === "0" && digits[1] >= "0" && digits[1] <= "9")
          return {ok: false, err: q(raw) + " looks like a code (leading zero), not a number"};
        var p = parseFloatGo(cleaned);
        if (!p.ok) return {ok: false, err: q(raw) + " is not a number"};
        if (!isFinite(p.f)) return {ok: false, err: q(raw) + " is not a finite number"};
        if (p.f === Math.trunc(p.f) && Math.abs(p.f) >= 1e15)
          return {ok: false, err: q(raw) + " has too many digits to be a number"};
        return {ok: true, v: formatFloat(p.f)};
      case "date":
        t = ymd(RE.date, v) || rfc3339(v) || ymd(RE.spaceSec, v) || slash(RE.slash, v, order);
        if (t) return {ok: true, v: fmtDate(buddhist(t, be))};
        return {ok: false, err: q(raw) + " is not a date (use YYYY-MM-DD)"};
      case "datetime":
        t = rfc3339(v) || ymd(RE.spaceMin, v) || ymd(RE.spaceSec, v) || ymd(RE.tMin, v) || ymd(RE.tSec, v) ||
          slash(RE.slashTime, v, order);
        if (t) return {ok: true, v: fmtUTC(buddhist(t, be))};
        return {ok: false, err: q(raw) + " is not a datetime (use YYYY-MM-DD HH:MM, stored as UTC)"};
      default:
        return {ok: true, v: raw};
    }
  }

  // Exact decimal addition for {"inc": n}, as addNumber does it with
  // big.Rat: 0.1 + 0.2 is 0.3, the result rounded to 12 decimals.
  function toRat(s) {
    var m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s);
    if (!m || (m[2] === "" && !m[3])) return null;
    var frac = m[3] || "", scale = frac.length - Number(m[4] || 0);
    var n = BigInt((m[2] || "0") + frac) * (m[1] === "-" ? -1n : 1n);
    if (scale < 0) { n *= 10n ** BigInt(-scale); scale = 0; }
    return {n: n, scale: scale};
  }
  function addNumber(cur, delta) {
    var a = cur === "" ? {n: 0n, scale: 0} : toRat(cur);
    if (!a) return {err: "stored value " + q(cur) + " is not a number"};
    var b = toRat(delta), scale = Math.max(a.scale, b.scale);
    var sum = a.n * 10n ** BigInt(scale - a.scale) + b.n * 10n ** BigInt(scale - b.scale);
    var neg = sum < 0n, abs = neg ? -sum : sum, isInt = abs % 10n ** BigInt(scale) === 0n;
    if (scale > 12) { // FloatString(12): round half away from zero
      var div = 10n ** BigInt(scale - 12);
      abs = (abs + div / 2n) / div;
      scale = 12;
    }
    var digits = abs.toString().padStart(scale + 1, "0");
    var int = digits.slice(0, digits.length - scale), fr = digits.slice(digits.length - scale).replace(/0+$/, "");
    var out = (neg ? "-" : "") + int + (fr ? "." + fr : "");
    if (Math.abs(Number(out)) >= 1e15 && isInt) return {err: "result has too many digits to be a number"};
    return {v: out};
  }

  // ---------------------------------------------------------------- server

  function sorted(row) { // Go encodes maps with sorted keys
    var out = {};
    Object.keys(row).sort().forEach(function (k) { out[k] = row[k]; });
    return out;
  }
  function uuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0;
      return (c === "x" ? r : (r & 3 | 8)).toString(16);
    });
  }
  function ApiError(status, msg) { this.status = status; this.msg = msg; }
  function bad(msg) { return new ApiError(400, msg); }
  var OPS = ["eq", "ne", "lt", "lte", "gt", "gte", "contains"];

  // A nori over plain data: {tables: [{name, columns, types, rows}]}.
  // handle() answers one request; onChange runs after every write.
  function Server(data, opts) {
    this.data = data;
    this.opts = opts || {};
  }
  Server.prototype.table = function (name, notFoundMsg) {
    var t = this.data.tables.filter(function (x) { return x.name === name; })[0];
    if (!t) throw new ApiError(404, notFoundMsg === undefined ? "table " + q(name) + " not found" : notFoundMsg);
    return t;
  };
  Server.prototype.norm = function (type, raw) { return normalize(type, raw, this.opts); };
  Server.prototype.withAll = function (t, row) {
    var out = {};
    for (var k in row) out[k] = row[k];
    t.columns.forEach(function (c) { if (!(c in out)) out[c] = ""; });
    return sorted(out);
  };

  Server.prototype.handle = function (method, url, body) {
    try {
      var u = new URL(url, "http://nori.sample");
      var parts = u.pathname.replace(/^\/api\/?/, "").split("/").map(decodeURIComponent);
      var res = this.route(method, parts, u.searchParams, body);
      return {status: res[0], body: res[1]};
    } catch (e) {
      if (e instanceof ApiError) return {status: e.status, body: {error: e.msg}};
      throw e;
    }
  };

  Server.prototype.route = function (method, p, qs, body) {
    var me = {role: "admin", username: this.opts.username || "sample"};
    if (p[0] === "login" && method === "POST") {
      var b = parseBody(body);
      return [200, {role: "admin", token: "sample", username: (b && b.username) || me.username}];
    }
    if (p[0] === "logout" && method === "POST") return [200, {status: "ok"}];
    if (p[0] === "me" && method === "GET" && p.length === 1) return [200, me];
    if (p[0] === "tables" && p.length === 1 && method === "GET") {
      return [200, this.data.tables.slice().sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; })
        .map(function (t) { return {columns: t.columns.slice(), name: t.name, types: t.types.slice()}; })];
    }
    if (p[0] === "tables" && p[2] === "rows" && p.length <= 4) {
      var name = p[1], id = p[3];
      if (id === undefined && method === "GET") return this.list(name, qs);
      if (id === undefined && method === "POST") return this.create(name, body);
      if (id !== undefined && method === "GET") return this.get(name, id);
      if (id !== undefined && method === "PATCH") return this.update(name, id, body);
      if (id !== undefined && method === "DELETE") return this.remove(name, id);
    }
    if (p[0] === "import") throw bad("import is not available on sample data: connect your own nori to import a workbook");
    throw new ApiError(404, "not found");
  };

  function parseBody(body) {
    if (body === undefined || body === null || body === "") return undefined;
    if (typeof body !== "string") return body;
    try { return JSON.parse(body); } catch (e) { return undefined; }
  }
  function atoi(v, what) {
    if (!/^[+-]?\d+$/.test(v) || Number(v) < 0) throw bad(what + " must be a non-negative integer");
    return Number(v);
  }

  Server.prototype.list = function (name, qs) {
    var t = this.table(name), self = this;
    var Q = qs.get("q") || "", sort = qs.get("sort") || "", order = qs.get("order") || "";
    var limit = qs.has("limit") && qs.get("limit") !== "" ? atoi(qs.get("limit"), "limit") : 0;
    var offset = qs.has("offset") && qs.get("offset") !== "" ? atoi(qs.get("offset"), "offset") : 0;
    var filters = {}, conds = [];
    var keys = [];
    qs.forEach(function (v, k) { if (keys.indexOf(k) < 0) keys.push(k); });
    keys.forEach(function (col) {
      if (["limit", "offset", "q", "sort", "order"].indexOf(col) >= 0) return;
      if (t.columns.indexOf(col) < 0) throw bad("unknown filter column " + q(col));
      qs.getAll(col).forEach(function (v) {
        var i = v.indexOf(":"), op = i >= 0 ? v.slice(0, i) : "";
        if (i >= 0 && OPS.indexOf(op) >= 0) conds.push({col: col, op: op, val: v.slice(i + 1)});
        else if (!(col in filters)) filters[col] = v;
        else conds.push({col: col, op: "contains", val: v});
      });
    });
    if (sort && t.columns.indexOf(sort) < 0) throw bad("unknown sort column " + q(sort));
    var types = {};
    t.columns.forEach(function (c, i) { types[c] = t.types[i]; });
    var compiled = conds.map(function (c) { return self.compile(c, t.columns, types); });

    var work = t.rows.map(function (row, seq) {
      var l = {};
      for (var k in row) l[k] = String(row[k]).toLowerCase();
      return {row: row, l: l, seq: seq};
    });
    var ql = Q.toLowerCase(), fl = {};
    for (var fc in filters) fl[fc] = filters[fc].toLowerCase();
    if (Q || Object.keys(filters).length || compiled.length) {
      work = work.filter(function (e) {
        if (ql && !t.columns.some(function (c) { return (e.l[c] || "").indexOf(ql) >= 0; })) return false;
        for (var c in fl) if ((e.l[c] || "").indexOf(fl[c]) < 0) return false;
        return compiled.every(function (cc) { return matchCond(e, cc); });
      });
    }
    if (sort) work = sortEntries(work, sort, types[sort], order);
    var total = work.length, lim = limit <= 0 ? 50 : Math.min(limit, 1000);
    var page = offset >= total ? [] : work.slice(offset, offset + lim);
    return [200, {
      columns: t.columns.slice(), limit: limit <= 0 ? 50 : limit, offset: offset,
      rows: page.map(function (e) { return self.withAll(t, e.row); }), total: total, types: t.types.slice()
    }];
  };

  Server.prototype.compile = function (c, columns, types) {
    var cc = {col: c.col, op: c.op, want: c.val.toLowerCase(), num: 0, kind: "", ref: ""};
    var ordered = ["lt", "lte", "gt", "gte"].indexOf(c.op) >= 0;
    var colType = types[c.col], typed = colType === "number" || colType === "date" || colType === "datetime";
    var label = q(c.op + ":" + c.val);
    if (c.val.indexOf("col:") === 0 && c.op !== "contains") {
      var ref = c.val.slice(4);
      if (columns.indexOf(ref) < 0) throw bad("filter " + label + " on column " + q(c.col) + ": unknown column " + q(ref));
      var left = colType || "text", right = types[ref] || "text";
      if (left !== right) throw bad("filter " + label + ": cannot compare " + q(c.col) + " (" + left + ") with " + q(ref) + " (" + right + ")");
      if (ordered && left === "text") throw bad("operator " + q(c.op) + " needs a number, date or datetime column; " + q(c.col) + " is " + left);
      cc.ref = ref;
      if (typed) cc.kind = colType;
      return cc;
    }
    if (c.op === "contains" || (c.val === "" && !ordered)) return cc;
    if (typed) {
      var n = this.norm(colType, c.val);
      if (!n.ok) throw bad("filter " + label + " on column " + q(c.col) + ": " + n.err);
      if (n.v === "") throw bad("filter " + q(c.op + ":") + " on column " + q(c.col) + " needs a value");
      cc.kind = colType;
      cc.want = n.v;
      if (colType === "number") cc.num = Number(n.v);
      return cc;
    }
    if (ordered) throw bad("operator " + q(c.op) + " needs a number, date or datetime column; " + q(c.col) + " is " + colType);
    return cc;
  };

  function cellFloat(s) { var p = parseFloatGo(s === undefined ? "" : s); return p.ok ? p.f : null; }
  function compareCell(e, c) {
    if (c.kind === "number") {
      var f = cellFloat(e.row[c.col]);
      if (f === null) return null;
      var want = c.num;
      if (c.ref) { want = cellFloat(e.row[c.ref]); if (want === null) return null; }
      return f < want ? -1 : f > want ? 1 : 0;
    }
    if (c.kind === "date" || c.kind === "datetime") {
      var v = e.row[c.col] || "", w = c.ref ? (e.row[c.ref] || "") : c.want;
      if (v === "" || w === "") return null;
      return v < w ? -1 : v > w ? 1 : 0;
    }
    var want2 = c.ref ? (e.l[c.ref] || "") : c.want;
    return (e.l[c.col] || "") !== want2 ? 1 : 0;
  }
  function matchCond(e, c) {
    if (c.op === "contains") return (e.l[c.col] || "").indexOf(c.want) >= 0;
    var cmp = compareCell(e, c);
    if (cmp === null) return c.op === "ne";
    switch (c.op) {
      case "eq": return cmp === 0;
      case "ne": return cmp !== 0;
      case "lt": return cmp < 0;
      case "lte": return cmp <= 0;
      case "gt": return cmp > 0;
      case "gte": return cmp >= 0;
    }
    return false;
  }

  function sortEntries(work, col, type, order) {
    var items = work.map(function (e) {
      var s = e.row[col] === undefined ? "" : e.row[col], it = {e: e, s: s, has: false, num: 0};
      if (type === "number") {
        var p = parseFloatGo(s.replace(/,/g, ""));
        if (p.ok) { it.num = p.f; it.has = true; }
      }
      return it;
    });
    function less(a, b) {
      if (type === "number") {
        if (a.has && b.has) return a.num < b.num;
        if (a.has) return true;
        if (b.has) return false;
      }
      return a.s < b.s;
    }
    items.sort(function (a, b) {
      if (less(a, b)) return -1;
      if (less(b, a)) return 1;
      return a.e.seq - b.e.seq;
    });
    if (order === "desc") items.reverse();
    return items.map(function (it) { return it.e; });
  }

  Server.prototype.findRow = function (t, id) {
    for (var i = 0; i < t.rows.length; i++) if (t.rows[i].id === id) return i;
    return -1;
  };
  Server.prototype.get = function (name, id) {
    var t = this.table(name), i = this.findRow(t, id);
    if (i < 0) throw new ApiError(404, "not found");
    return [200, this.withAll(t, t.rows[i])];
  };

  Server.prototype.values = function (t, body, allowInc) {
    var b = parseBody(body);
    if (b === undefined || (b !== null && (typeof b !== "object" || Array.isArray(b)))) throw bad("invalid JSON body");
    b = b || {};
    var values = {}, incs = {};
    for (var k in b) {
      if (k === "id") continue;
      if (t.columns.indexOf(k) < 0) throw bad("unknown column " + q(k) + "; valid columns: " + t.columns.join(", "));
      var v = b[k];
      if (allowInc && v !== null && typeof v === "object" && !Array.isArray(v)) {
        var keys = Object.keys(v), n = v.inc;
        var ok = keys.length === 1 && keys[0] === "inc" && (typeof n === "number" || (typeof n === "string" && n !== ""));
        if (!ok) throw bad("column " + q(k) + ': the only supported object is {"inc": <number>}');
        incs[k] = typeof n === "number" ? String(n) : n;
        continue;
      }
      values[k] = sprint(v);
    }
    return {values: values, incs: incs};
  };
  Server.prototype.normalizeValues = function (t, values) {
    for (var k in values) {
      var n = this.norm(t.types[t.columns.indexOf(k)], values[k]);
      if (!n.ok) throw bad("column " + q(k) + ": " + n.err);
      values[k] = n.v;
    }
  };

  Server.prototype.create = function (name, body) {
    var t = this.table(name), vals = this.values(t, body, false).values;
    this.normalizeValues(t, vals);
    var row = {id: uuid()};
    for (var k in vals) row[k] = vals[k];
    t.rows.push(row);
    this.changed();
    return [201, this.withAll(t, row)];
  };

  Server.prototype.update = function (name, id, body) {
    var t = this.table(name), parsed = this.values(t, body, true), values = parsed.values, self = this;
    this.normalizeValues(t, values);
    var deltas = {};
    Object.keys(parsed.incs).forEach(function (k) {
      var type = t.types[t.columns.indexOf(k)];
      if (type !== "number") throw bad("column " + q(k) + ": inc needs a number column, not " + type);
      var n = self.norm("number", parsed.incs[k]);
      if (!n.ok || n.v === "") throw bad("column " + q(k) + ": inc must be a number");
      deltas[k] = n.v;
    });
    var i = this.findRow(t, id);
    if (i < 0) throw new ApiError(404, "not found");
    var old = t.rows[i];
    for (var k in deltas) {
      var sum = addNumber(old[k] || "", deltas[k]);
      if (sum.err) throw bad("column " + q(k) + ": " + sum.err);
      values[k] = sum.v;
    }
    var row = {};
    for (var o in old) row[o] = old[o];
    for (var v in values) row[v] = values[v];
    t.rows[i] = row;
    this.changed();
    return [200, this.withAll(t, row)];
  };

  Server.prototype.remove = function (name, id) {
    var t = this.table(name, "not found"), i = this.findRow(t, id);
    if (i < 0) throw new ApiError(404, "not found");
    t.rows.splice(i, 1);
    this.changed();
    return [200, {status: "ok"}];
  };
  Server.prototype.changed = function () { if (this.opts.onChange) this.opts.onChange(this.data); };

  // ---------------------------------------------------------------- browser

  // fetcher(app, seedUrl) gives a fetch() for one app's sample data:
  // call it with "sample:" + path. The data starts as seedUrl's JSON and is
  // kept in localStorage under nori.sample.<app>, so it survives reloads.
  var KEY = "nori.sample.v1.";
  var servers = {};
  function storage() { try { return window.localStorage; } catch (e) { return null; } }
  function load(app, seedUrl) {
    if (servers[app]) return servers[app];
    servers[app] = Promise.resolve().then(function () {
      var ls = storage(), saved = ls && ls.getItem(KEY + app);
      if (saved) { try { return JSON.parse(saved); } catch (e) { /* fall through to the seed */ } }
      return fetch(seedUrl).then(function (r) {
        if (!r.ok) throw new Error("sample data " + seedUrl + ": HTTP " + r.status);
        return r.json();
      });
    }).then(function (data) {
      return new Server(data, {
        username: "you",
        onChange: function (d) { var ls = storage(); try { if (ls) ls.setItem(KEY + app, JSON.stringify(d)); } catch (e) { /* full or blocked: keep it in memory */ } }
      });
    });
    servers[app].catch(function () { delete servers[app]; });
    return servers[app];
  }
  function fetcher(app, seedUrl) {
    return function (url, init) {
      init = init || {};
      var path = String(url).replace(/^sample:/, ""), method = (init.method || "GET").toUpperCase();
      var latency = 60 + Math.random() * 90; // a nearby server, so the request log reads true
      return load(app, seedUrl).then(function (server) {
        var body = typeof init.body === "string" ? init.body : undefined;
        var res = server.handle(method, path, body);
        return new Promise(function (ok) { setTimeout(ok, latency); }).then(function () {
          return new Response(JSON.stringify(res.body) + "\n", {status: res.status, headers: {"Content-Type": "application/json"}});
        });
      });
    };
  }
  function reset(app) {
    var ls = storage();
    if (ls) ls.removeItem(KEY + app);
    delete servers[app];
  }
  function edited(app) { var ls = storage(); return !!(ls && ls.getItem(KEY + app)); }

  return {
    normalize: normalize, sprint: sprint, addNumber: addNumber,
    Server: Server, fetcher: fetcher, reset: reset, edited: edited
  };
});
