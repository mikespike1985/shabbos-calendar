// Shabbos leave-early calendar — core logic (no dependencies, runs in browser and Node).
// Times come from Hebcal; this module decides which eves need an early finish and writes the .ics.

export const DEFAULTS = {
  offsetMin: 18,        // candle lighting this many minutes before sunset
  leaveMin: 90,         // leave this many minutes before candle lighting
  finish: "17:30",      // end of the working day
  reminderMin: 15,
  isPrivate: true,
  subject: "Leave early",
  roundLeaveTo: 0,      // when > 0, round the leave time to this many minutes (15 = nearest quarter hour)
};

const HEBCAL_BASE = "https://www.hebcal.com/hebcal";

export function hebcalUrl(settings) {
  const p = new URLSearchParams({
    v: "1", cfg: "json", maj: "on", c: "on", i: "off", M: "on",
    b: String(settings.offsetMin),
    start: settings.start, end: settings.end,
  });
  const place = settings.place || {};
  if (place.geonameid) {
    p.set("geo", "geonameid");
    p.set("geonameid", String(place.geonameid));
  } else {
    p.set("geo", "pos");
    p.set("latitude", String(place.latitude));
    p.set("longitude", String(place.longitude));
    p.set("tzid", place.tzid);
  }
  return `${HEBCAL_BASE}?${p.toString()}`;
}

const pad = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function horizon(today) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const end = new Date(start.getFullYear() + 1, start.getMonth(), start.getDate());
  return { start: isoDate(start), end: isoDate(end) };
}

// "HH:MM" <-> minutes since midnight
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const toHHMM = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const utcDate = (ymd) => { const [y, m, d] = ymd.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const weekdayOf = (ymd) => utcDate(ymd).getUTCDay();
const nextDay = (ymd) => { const d = utcDate(ymd); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

// What the person is leaving early for: Hebcal's own "Erev …" label, otherwise the Yom Tov that
// starts that evening (so a Chol Hamoed eve reads "Erev Pesach VII", not "Pesach VI (CH''M)"),
// otherwise an ordinary Shabbat (null).
function occasionFor(item, date, yomTovTitle) {
  if (item.memo && /^Erev\b/.test(item.memo)) return item.memo;
  const next = yomTovTitle.get(nextDay(date));
  return next ? `Erev ${next}` : null;
}

export function buildEvents(hebcalJson, settings) {
  const items = hebcalJson.items || [];
  const yomTovTitle = new Map(items.filter((i) => i.category === "holiday" && i.yomtov === true).map((i) => [i.date.slice(0, 10), i.title]));
  const yomTov = new Set(yomTovTitle.keys());
  const finishMin = toMin(settings.finish);
  const events = [];
  for (const item of items) {
    if (item.category !== "candles") continue;
    const date = item.date.slice(0, 10);          // the town's local date, as Hebcal wrote it
    const wd = weekdayOf(date);
    if (wd === 0 || wd === 6) continue;           // no work on Saturday or Sunday
    if (yomTov.has(date)) continue;               // the eve is itself Yom Tov
    const candleMin = toMin(item.date.slice(11, 16));
    const leaveMin = candleMin - settings.leaveMin;
    if (leaveMin >= finishMin) continue;          // no need to leave early (decided on the exact time)
    let blockStart = leaveMin;
    const step = settings.roundLeaveTo || 0;
    if (step > 0) {
      blockStart = Math.round(leaveMin / step) * step;
      if (blockStart >= finishMin) blockStart = Math.floor(leaveMin / step) * step;   // keep the block before the finish
    }
    events.push({ date, occasion: occasionFor(item, date, yomTovTitle), candle: toHHMM(candleMin), leave: toHHMM(blockStart), finish: settings.finish });
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return events;
}

export function escapeText(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
}

// HTML-escape data placed inside the X-ALT-DESC HTML body (Outlook renders this version).
function htmlEscape(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// RFC 5545 3.1: lines of at most 75 octets, continuation lines start with a space.
export function foldLine(s) {
  const enc = new TextEncoder();
  const lines = [];
  let cur = "", octets = 0;
  for (const ch of s) {
    const n = enc.encode(ch).length;
    const limit = lines.length ? 74 : 75;   // continuation lines carry a leading space
    if (octets + n > limit) { lines.push(cur); cur = ""; octets = 0; }
    cur += ch; octets += n;
  }
  lines.push(cur);
  return lines.map((l, i) => (i ? " " + l : l)).join("\r\n") + "\r\n";
}

const stampUtc = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
const local = (ymd, hhmm) => `${ymd.replace(/-/g, "")}T${hhmm.replace(":", "")}00`;

export function toIcs(events, settings, meta) {
  const CRLF = "\r\n";
  const stamp = stampUtc(meta.now || new Date());
  const seq = Math.floor(((meta.now || new Date()).getTime() - Date.UTC(2020, 0, 1)) / 60000);
  let out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Michael Douek//Shabbos leave-early calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"].join(CRLF) + CRLF;
  for (const e of events) {
    const title = e.occasion ? `${settings.subject} (${e.occasion}) ${e.candle}` : `${settings.subject} ${e.candle}`;
    const lines = [`Times for ${meta.placeTitle}`, e.occasion || "Shabbos", `Candle lighting ${e.candle}`, `Leave by ${e.leave}`];
    if (meta.pageUrl) { lines.push("", `Created with ${meta.pageUrl}`); }
    const description = lines.join("\n");
    const htmlLine = (l) => l === "" ? "" : (meta.pageUrl && l.startsWith("Created with ")) ? `Created with <a href="${htmlEscape(meta.pageUrl)}">${htmlEscape(meta.pageUrl)}</a>` : htmlEscape(l);
    const html = `<html><body>${lines.map(htmlLine).join("<br>")}</body></html>`;
    out += "BEGIN:VEVENT" + CRLF;
    out += foldLine(`UID:shabbos-${e.date.replace(/-/g, "")}@shabbos-leave-early`);
    out += `DTSTAMP:${stamp}` + CRLF;
    out += `SEQUENCE:${seq}` + CRLF;
    out += `DTSTART:${local(e.date, e.leave)}` + CRLF;
    out += `DTEND:${local(e.date, e.finish)}` + CRLF;
    out += foldLine(`SUMMARY:${escapeText(title)}`);
    out += foldLine(`DESCRIPTION:${escapeText(description)}`);
    out += foldLine(`X-ALT-DESC;FMTTYPE=text/html:${escapeText(html)}`);
    out += foldLine(`LOCATION:${escapeText(meta.placeTitle)}`);
    if (meta.pageUrl) out += foldLine(`URL:${meta.pageUrl}`);
    out += "CATEGORIES:Shabbos" + CRLF;
    out += "TRANSP:OPAQUE" + CRLF;
    out += "X-MICROSOFT-CDO-BUSYSTATUS:OOF" + CRLF;
    if (settings.isPrivate) out += "CLASS:PRIVATE" + CRLF;
    if (settings.reminderMin > 0) out += ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Time to leave", `TRIGGER:-PT${settings.reminderMin}M`, "END:VALARM"].join(CRLF) + CRLF;
    out += "END:VEVENT" + CRLF;
  }
  out += "END:VCALENDAR" + CRLF;
  return out;
}

const fail = (kind, message) => Object.assign(new Error(message), { kind });
const TIMEOUT_MS = 20000;

// Fetch a year of Hebcal data for the settings and turn it into events and an .ics (null when none).
export async function generate(settings, fetchImpl = globalThis.fetch) {
  let json, res;
  try {
    res = await fetchImpl(hebcalUrl(settings), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    if (err && (err.name === "TimeoutError" || err.name === "AbortError")) throw fail("network", "Hebcal took too long to answer");
    throw fail("network", `Could not reach Hebcal (${err && err.message ? err.message : err})`);
  }
  if (!res.ok) {
    let detail = null;
    try { detail = (await res.json()).error; } catch (_) { /* no JSON body */ }
    if (detail) throw fail("hebcal", `Hebcal says: ${detail}`);
    throw fail("network", `Could not reach Hebcal (HTTP ${res.status})`);
  }
  try { json = await res.json(); } catch (err) { throw fail("network", "Could not reach Hebcal (unreadable reply)"); }
  const place = settings.place || {};
  const placeTitle = place.latitude !== undefined
    ? `Your location (${place.latitude}, ${place.longitude})`
    : (json.location && json.location.title) || "your location";
  const events = buildEvents(json, settings);
  const ics = events.length ? toIcs(events, settings, { placeTitle, now: new Date(), pageUrl: settings.pageUrl }) : null;
  return { events, placeTitle, ics };
}

// Which import instructions to show first.
export function detectPlatform(userAgent) {
  return /Macintosh|Mac OS X/.test(userAgent || "") ? "mac" : "windows";
}

// Minutes away from work per early day, for the graph and its headline.
export function summarize(events) {
  const perDay = events.map((e) => ({ date: e.date, minutes: toMin(e.finish) - toMin(e.leave) }));
  const totalMin = perDay.reduce((a, d) => a + d.minutes, 0);
  const longest = perDay.reduce((best, d) => (d.minutes > (best ? best.minutes : -1) ? d : best), null);
  return { days: perDay.length, totalMin, maxMin: longest ? longest.minutes : 0, maxDate: longest ? longest.date : null, perDay };
}
