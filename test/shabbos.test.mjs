import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULTS, hebcalUrl, horizon, buildEvents, toIcs, foldLine, escapeText } from "../shabbos.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/hebcal-manchester-2026-12-01-to-2027-12-31.json", import.meta.url), "utf8"));
const base = { ...DEFAULTS, start: "2026-12-01", end: "2027-12-31", place: { geonameid: 2643123 } };
const weekday = (d) => new Date(d + "T00:00:00Z").getUTCDay();

test("DEFAULTS match the design", () => {
  assert.deepEqual(DEFAULTS, { offsetMin: 18, leaveMin: 90, finish: "17:30", reminderMin: 15, isPrivate: true, subject: "Leave early" });
});

test("hebcalUrl for a geoname place carries every required parameter", () => {
  const u = hebcalUrl(base);
  for (const p of ["v=1", "cfg=json", "maj=on", "c=on", "i=off", "M=on", "b=18", "start=2026-12-01", "end=2027-12-31", "geo=geonameid", "geonameid=2643123"]) {
    assert.ok(u.includes(p), `missing ${p} in ${u}`);
  }
  assert.ok(u.startsWith("https://www.hebcal.com/hebcal?"));
});

test("hebcalUrl for coordinates uses geo=pos with an encoded time zone", () => {
  const u = hebcalUrl({ ...base, offsetMin: 40, place: { latitude: 53.48, longitude: -2.24, tzid: "Europe/London" } });
  for (const p of ["geo=pos", "latitude=53.48", "longitude=-2.24", "tzid=Europe%2FLondon", "b=40"]) assert.ok(u.includes(p), `missing ${p} in ${u}`);
});

test("horizon is twelve months from today", () => {
  assert.deepEqual(horizon(new Date("2026-12-03T12:00:00")), { start: "2026-12-03", end: "2027-12-03" });
});

test("first Manchester event is the first December Friday with leave = candle minus 90 min", () => {
  const ev = buildEvents(fixture, base);
  assert.deepEqual(ev[0], { date: "2026-12-04", occasion: null, candle: "15:33", leave: "14:03", finish: "17:30" });
});

test("festival eve on a weekday is included; Yom Tov days themselves are not", () => {
  const ev = buildEvents(fixture, { ...base, finish: "19:00" });
  const byDate = Object.fromEntries(ev.map((e) => [e.date, e]));
  assert.equal(byDate["2027-04-21"].occasion, "Erev Pesach");
  assert.equal(byDate["2027-04-21"].leave, "18:32");
  assert.equal(byDate["2027-04-22"], undefined, "Pesach I is Yom Tov");
  assert.equal(byDate["2027-04-23"], undefined, "Pesach II is Yom Tov");
});

test("Friday that is also Erev Rosh Hashana carries the festival name", () => {
  const ev = buildEvents(fixture, base);
  const e = ev.find((x) => x.date === "2027-10-01");
  assert.deepEqual(e, { date: "2027-10-01", occasion: "Erev Rosh Hashana", candle: "18:28", leave: "16:58", finish: "17:30" });
});

test("no weekend eves, every leave before finish, sorted, no summer Fridays", () => {
  const ev = buildEvents(fixture, base);
  assert.ok(ev.length > 20);
  for (const e of ev) {
    assert.ok(weekday(e.date) >= 1 && weekday(e.date) <= 5, `${e.date} is a weekend`);
    assert.ok(e.leave < e.finish, `${e.date} leave ${e.leave} not before ${e.finish}`);
  }
  assert.deepEqual(ev.map((e) => e.date), [...ev.map((e) => e.date)].sort());
  assert.equal(ev.find((e) => e.date === "2027-06-18"), undefined);
});

test("leave time equal to finish time is not an early finish", () => {
  const json = { location: { title: "X" }, items: [{ category: "candles", date: "2027-10-15T19:00:00+01:00", memo: "Erev Sukkot" }] };
  assert.deepEqual(buildEvents(json, base), []);
});

test("a date that is Friday and a festival eve yields exactly one event, named for the festival", () => {
  const json = { location: { title: "X" }, items: [{ category: "candles", date: "2027-10-15T17:55:00+01:00", memo: "Erev Sukkot" }] };
  const ev = buildEvents(json, base);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].occasion, "Erev Sukkot");
  assert.equal(ev[0].leave, "16:25");
});

test("an impossible finish time yields no events", () => {
  assert.deepEqual(buildEvents(fixture, { ...base, finish: "12:00" }), []);
});

test("escapeText escapes backslash, comma, semicolon and newline", () => {
  assert.equal(escapeText("a,b;c\\d\nnew"), "a\\,b\\;c\\\\d\\nnew");
});

test("foldLine keeps every line within 75 octets and round-trips", () => {
  const s = "SUMMARY:" + "א".repeat(60);
  const out = foldLine(s);
  const lines = out.split("\r\n").filter((l) => l.length);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(Buffer.byteLength(l, "utf8") <= 75, `line too long: ${Buffer.byteLength(l, "utf8")}`);
  for (const l of lines.slice(1)) assert.ok(l.startsWith(" "));
  assert.equal(lines.map((l, i) => (i ? l.slice(1) : l)).join(""), s);
});

const twoEvents = [
  { date: "2026-12-04", occasion: null, candle: "15:33", leave: "14:03", finish: "17:30" },
  { date: "2027-10-01", occasion: "Erev Rosh Hashana", candle: "18:28", leave: "16:58", finish: "17:30" },
];
const meta = { placeTitle: "Manchester, England, UK", now: new Date(Date.UTC(2026, 11, 3, 10, 0, 0)) };

test("toIcs writes a CRLF-only calendar with the agreed properties", () => {
  const ics = toIcs(twoEvents, base, meta);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.equal(ics.replace(/\r\n/g, "").includes("\n"), false, "bare LF present");
  for (const line of [
    "PRODID:-//Michael Douek//Shabbos leave-early calendar//EN", "METHOD:PUBLISH",
    "DTSTAMP:20261203T100000Z", "DTSTART:20261204T140300", "DTEND:20261204T173000",
    "UID:shabbos-20261204@shabbos-leave-early", "SUMMARY:Leave early 15:33",
    "SUMMARY:Leave early (Erev Rosh Hashana) 18:28", "CLASS:PRIVATE", "TRIGGER:-PT15M",
    "X-MICROSOFT-CDO-BUSYSTATUS:OOF", "CATEGORIES:Shabbos", "TRANSP:OPAQUE",
    "LOCATION:Manchester\\, England\\, UK", "ACTION:DISPLAY", "DESCRIPTION:Time to leave",
  ]) assert.ok(ics.includes(line + "\r\n"), `missing line ${line}`);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
});

test("toIcs omits CLASS when not private", () => {
  const ics = toIcs(twoEvents, { ...base, isPrivate: false }, meta);
  assert.equal(ics.includes("CLASS:"), false);
});

// ---- Task 3: generate() orchestration ----
import { generate } from "../shabbos.js";

test("generate returns events, the place title and an .ics when Hebcal answers", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => fixture });
  const r = await generate(base, fetchImpl);
  assert.ok(r.events.length > 20);
  assert.equal(r.placeTitle, "Manchester, England, UK");
  assert.ok(r.ics.startsWith("BEGIN:VCALENDAR\r\n"));
});

test("generate reports an HTTP failure with the status code", async () => {
  const fetchImpl = async () => ({ ok: false, status: 429, json: async () => ({}) });
  await assert.rejects(() => generate(base, fetchImpl), (e) => e.message.includes("Could not reach Hebcal") && e.message.includes("429"));
});

test("generate reports a network failure with the underlying message", async () => {
  const fetchImpl = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(() => generate(base, fetchImpl), (e) => e.message.includes("Could not reach Hebcal") && e.message.includes("Failed to fetch"));
});

test("generate yields no ics when there are no events", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => fixture });
  const r = await generate({ ...base, finish: "12:00" }, fetchImpl);
  assert.deepEqual(r.events, []);
  assert.equal(r.ics, null);
});

// ---- Task 4: platform detection for import instructions ----
import { detectPlatform } from "../shabbos.js";

test("detectPlatform picks mac for Macintosh user agents and windows otherwise", () => {
  assert.equal(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605 Safari/605"), "mac");
  assert.equal(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130"), "windows");
  assert.equal(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)"), "windows");
});

test("generate surfaces Hebcal's own error message for a bad place id", async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ error: "Sorry, can't find geonameid: NaN" }) });
  await assert.rejects(() => generate({ ...base, place: { geonameid: NaN } }, fetchImpl), (e) => e.message === "Hebcal says: Sorry, can't find geonameid: NaN" && e.kind === "hebcal");
});

test("generate marks network failures as such", async () => {
  const fetchImpl = async () => { throw new TypeError("Failed to fetch"); };
  await assert.rejects(() => generate(base, fetchImpl), (e) => e.kind === "network");
});

// ---- Review minors ----
test("hebcalUrl ignores any global override (no test hook in production)", () => {
  globalThis.__hebcalBase = "http://127.0.0.1:9/";
  try { assert.ok(hebcalUrl(base).startsWith("https://www.hebcal.com/hebcal?")); } finally { delete globalThis.__hebcalBase; }
});

test("generate passes an abort signal so a hung Hebcal cannot stall the page", async () => {
  let seen;
  const fetchImpl = async (url, opts) => { seen = opts; return { ok: true, status: 200, json: async () => fixture }; };
  await generate(base, fetchImpl);
  assert.ok(seen && seen.signal instanceof AbortSignal);
});

test("generate reports a timeout in plain words", async () => {
  const fetchImpl = async () => { const e = new Error("aborted"); e.name = "TimeoutError"; throw e; };
  await assert.rejects(() => generate(base, fetchImpl), (e) => e.kind === "network" && /took too long/.test(e.message));
});

test("current-location place is named plainly rather than as Hebcal's coordinate string", async () => {
  const json = { ...fixture, location: { title: "53°28′N 2°14′W Europe/London" } };
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => json });
  const r = await generate({ ...base, place: { latitude: 53.48, longitude: -2.24, tzid: "Europe/London" } }, fetchImpl);
  assert.equal(r.placeTitle, "Your location (53.48, -2.24)");
});

test("a reminder of zero writes no alarm", () => {
  const ics = toIcs(twoEvents, { ...base, reminderMin: 0 }, meta);
  assert.equal(ics.includes("BEGIN:VALARM"), false);
});

test("Chol Hamoed eves are named for the festival that starts that evening", () => {
  const ev = buildEvents(fixture, { ...base, finish: "21:00" });
  const byDate = Object.fromEntries(ev.map((e) => [e.date, e.occasion]));
  assert.equal(byDate["2027-10-22"], "Erev Shmini Atzeret");   // Friday, Hoshana Raba
  assert.equal(byDate["2027-04-27"], "Erev Pesach VII");        // Tuesday, Chol Hamoed
  assert.equal(byDate["2027-10-01"], "Erev Rosh Hashana");      // Hebcal's own Erev label kept
  assert.equal(byDate["2026-12-04"], null);                     // ordinary Friday
});

test("real fixture: Friday 15 Oct 2027 is both Shabbat and Erev Sukkot and yields one festival event", () => {
  const ev = buildEvents(fixture, base).filter((e) => e.date === "2027-10-15");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].occasion, "Erev Sukkot");
});

test("each event carries a link back to the page in its notes and URL", () => {
  const ics = toIcs(twoEvents, base, { ...meta, pageUrl: "https://example.org/shabbos-calendar/" });
  assert.ok(ics.includes("URL:https://example.org/shabbos-calendar/\r\n"));
  assert.ok(ics.replace(/\r\n /g, "").includes("\\nCreated with https://example.org/shabbos-calendar/"));
  const without = toIcs(twoEvents, base, meta);
  assert.equal(without.includes("URL:"), false);
});

// ---- Graph summary ----
import { summarize } from "../shabbos.js";

test("summarize totals the time away from work and finds the longest day", () => {
  const s = summarize(twoEvents);
  assert.deepEqual(s, { days: 2, totalMin: 239, maxMin: 207, maxDate: "2026-12-04", perDay: [
    { date: "2026-12-04", minutes: 207 }, { date: "2027-10-01", minutes: 32 } ] });
});

test("summarize of nothing is zero, not an error", () => {
  assert.deepEqual(summarize([]), { days: 0, totalMin: 0, maxMin: 0, maxDate: null, perDay: [] });
});
