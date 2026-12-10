import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { checkCapacity, checkHostWindow, checkNames, gameEnd, gameStart, hostingAmount, isPayable, payDeadline, seatsLeft } from "../src/server/hostingRules";
import { buildBlock, durationLabel, endTime, hostingStatusLabel, label12, MAX_SEATS_PER_JOIN } from "../src/lib/hosting";
import { esc, mail } from "../src/server/hostingMail";

const limits = { minAdvanceHours: 4, maxAdvanceDays: 30 };
// 2026-12-10 10:00 IST = 04:30 UTC
const now = new Date("2026-12-10T04:30:00.000Z");
const req = (o: Partial<{ date: string; startTime: string }> = {}) => ({ date: "2026-12-10", startTime: "14:30", ...o });
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("a game must be created at least 4 hours before its slot starts (IST)", () => {
  assert.equal(checkHostWindow(req({ startTime: "14:00" }), limits, now), null, "exactly 4h ahead is allowed");
  assert.equal(checkHostWindow(req({ startTime: "14:30" }), limits, now), null, "4.5h ahead is allowed");
  assert.equal(checkHostWindow(req({ startTime: "13:30" }), limits, now)?.field, "slotIds", "3.5h ahead is rejected");
  assert.match(checkHostWindow(req({ startTime: "12:00" }), limits, now)!.message, /at least 4 hours/);
  assert.equal(checkHostWindow(req({ date: "2026-12-09", startTime: "18:00" }), limits, now)?.field, "slotIds", "past is rejected");
  assert.equal(checkHostWindow(req({ date: "2026-12-11", startTime: "06:00" }), limits, now), null, "tomorrow morning is fine");
});

test("the minimum notice and max days come from the admin's settings", () => {
  const strict = { ...limits, minAdvanceHours: 12 };
  assert.equal(checkHostWindow(req({ startTime: "20:00" }), strict, now)?.field, "slotIds");
  assert.equal(checkHostWindow(req({ date: "2026-12-11", startTime: "06:00" }), strict, now), null);
  assert.equal(checkHostWindow(req({ date: "2027-01-09", startTime: "10:00" }), limits, now), null, "day 30 is allowed");
  assert.equal(checkHostWindow(req({ date: "2027-01-10", startTime: "10:00" }), limits, now)?.field, "date", "day 31 is rejected");
  assert.equal(checkHostWindow(req({ date: "2026-02-30" }), limits, now)?.field, "date");
});

test("price is the fixed per-person price x number of people, exact to the paise", () => {
  assert.equal(hostingAmount(300, 1), 300);
  assert.equal(hostingAmount(300, 4), 1200);
  assert.equal(hostingAmount(149.99, 3), 449.97);
  assert.equal(hostingAmount(99.95, 10), 999.5);
});

test("game size must be inside the admin's min..max for the venue and sport", () => {
  assert.equal(checkCapacity(8, 6, 12), null);
  assert.equal(checkCapacity(6, 6, 12), null);
  assert.equal(checkCapacity(12, 6, 12), null);
  assert.equal(checkCapacity(5, 6, 12)?.field, "totalSpots");
  assert.equal(checkCapacity(13, 6, 12)?.field, "totalSpots");
  assert.match(checkCapacity(5, 6, 12)!.message, /6 and 12/);
  assert.equal(checkCapacity(7.5, 6, 12)?.field, "totalSpots");
});

test("every player needs a name, and the count must match the seats", () => {
  assert.deepEqual(checkNames(["  Asha   Rao ", "Vikram"], 2), { names: ["Asha Rao", "Vikram"], error: null });
  assert.match(checkNames(["Asha"], 2).error!, /each of the 2 players/);
  assert.match(checkNames(["Asha", "V"], 2).error!, /Player 2/);
  assert.match(checkNames(["", "Vikram"], 2).error!, /Player 1/);
  assert.ok(checkNames(["x".repeat(61)], 1).error);
});

test("seats left = capacity - host group - confirmed joins - unexpired holds, never negative", () => {
  assert.equal(seatsLeft(10, 3, 4, 0), 3);
  assert.equal(seatsLeft(10, 3, 4, 2), 1, "a seat held by someone who is paying is not bookable");
  assert.equal(seatsLeft(10, 3, 4, 3), 0);
  assert.equal(seatsLeft(10, 3, 4, 9), 0);
});

test("payment deadline: admin window, never later than 30 min before the game", () => {
  const approved = new Date("2026-12-10T05:00:00.000Z");
  assert.equal(payDeadline(approved, 6, new Date("2026-12-11T05:00:00.000Z")).toISOString(), "2026-12-10T11:00:00.000Z");
  const soon = new Date("2026-12-10T09:00:00.000Z");
  assert.equal(payDeadline(approved, 6, soon).toISOString(), "2026-12-10T08:30:00.000Z");
  assert.ok(isPayable(approved, payDeadline(approved, 6, soon)));
  assert.ok(!isPayable(approved, payDeadline(approved, 6, new Date("2026-12-10T05:30:00.000Z"))));
});

test("slot window in IST and time labels", () => {
  assert.equal(gameStart("2026-12-10", "18:00").toISOString(), "2026-12-10T12:30:00.000Z");
  assert.equal(gameEnd("2026-12-10", "18:30", 90).toISOString(), "2026-12-10T14:30:00.000Z");
  assert.equal(endTime("18:30", 90), "20:00");
  assert.equal(label12("00:30"), "12:30 AM");
  assert.equal(label12("13:00"), "1:00 PM");
  assert.deepEqual([durationLabel(30), durationLabel(60), durationLabel(90), durationLabel(120)], ["30 min", "1 hour", "1 h 30 min", "2 hours"]);
});

test("e-mails escape user-supplied text (HTML injection) and keep a plain-text fallback", () => {
  const m = mail("S", "Hi <b>", "Host <script>alert(1)</script> & co", [["Game", `"><img src=x onerror=1>`]], { label: "Pay", url: "https://playnora.co.in/hosting/pay/1?a=1&b=2" });
  assert.ok(!m.html.includes("<script>") && !m.html.includes("<img src=x"), "raw HTML must not survive");
  assert.ok(m.html.includes("&lt;script&gt;") && m.html.includes("&amp; co"));
  assert.ok(m.html.includes('href="https://playnora.co.in/hosting/pay/1?a=1&amp;b=2"'), "pay button links to the pay page");
  assert.ok(m.text.includes("https://playnora.co.in/hosting/pay/1?a=1&b=2"), "plain text keeps the raw URL");
  assert.equal(esc(`a&b<c>"d'`), "a&amp;b&lt;c&gt;&quot;d&#39;");
});

test("status values in the migration, the TypeScript labels and the types agree", () => {
  const inSql = read("db/migrations/009_hosting.sql").match(/ck_hosted_status CHECK \(status IN \(([^)]*)\)/)![1].split(",").map((x) => x.trim().replace(/'/g, "")).sort();
  assert.deepEqual(inSql, Object.keys(hostingStatusLabel).sort());
  const types = read("src/types/hosting.ts").match(/export type HostedStatus =([^;]*);/)![1];
  for (const st of inSql) assert.ok(types.includes(`"${st}"`), `${st} missing in HostedStatus`);
});

test("migration 010 and the code agree on limits and tables", () => {
  const sql = read("db/migrations/010_hosting_per_person.sql");
  const m = sql.match(/ck_hosted_join_seats CHECK \(seats BETWEEN 1 AND (\d+)\)/)!;
  assert.ok(MAX_SEATS_PER_JOIN <= Number(m[1]), "a join can never exceed the database limit");
  for (const t of ["hosting_sports", "hosting_slots", "hosted_game_joins"]) assert.match(sql, new RegExp(`CREATE TABLE ${t}\\b`));
  assert.match(sql, /price_per_person NUMERIC/);
});

test("no code still uses the removed per-hour model", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = `${dir}/${n}`; return statSync(f).isDirectory() ? walk(f) : /\.(ts|tsx)$/.test(f) ? [f] : []; });
  const root = new URL("../src/", import.meta.url).pathname;
  // Only Hosting files: venues keep their own, unrelated pricePerHour field.
  for (const f of walk(root).filter((x) => /hosting/i.test(x))) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /price_per_hour|duration_hours|hosted_game_players|hosting_prices|pricePerHour|durationHours/, `${f} still uses the old hourly model`);
  }
});

test("hosting routes are authorised: user routes require a user, admin routes require an admin", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = `${dir}/${n}`; return statSync(f).isDirectory() ? walk(f) : f.endsWith("route.ts") ? [f] : []; });
  const root = new URL("../src/app/api/v1/", import.meta.url).pathname;
  for (const f of walk(`${root}admin/hosting`)) assert.match(readFileSync(f, "utf8"), /requireAdmin\(req\)/, `${f} must require an admin`);
  const open = new Set(["hosting/options/route.ts", "hosting/availability/route.ts"]);
  for (const f of walk(`${root}hosting`)) {
    const rel = f.slice(root.length);
    const src = readFileSync(f, "utf8");
    if (open.has(rel)) continue;
    if (rel === "hosting/games/route.ts") { assert.match(src, /authenticate\(req\)/); assert.match(src, /requireUser\(req\)/, "POST must require a user"); continue; }
    assert.match(src, /requireUser\(req\)/, `${rel} must require a signed-in user`);
  }
});

const slot = (id: number, start: string, durationMinutes = 60, pricePerPerson = 300) => ({ id, start, durationMinutes, pricePerPerson });

test("one slot is a game on its own", () => {
  const r = buildBlock([slot(1, "18:00")]);
  assert.deepEqual(r.block, { ids: [1], start: "18:00", end: "19:00", durationMinutes: 60, pricePerPerson: 300 });
  assert.equal(r.error, null);
});

test("several back-to-back slots become one game: first start, total length, summed price per person", () => {
  const r = buildBlock([slot(3, "20:00", 60, 350), slot(1, "18:00", 60, 300), slot(2, "19:00", 60, 300)]);
  assert.deepEqual(r.block, { ids: [1, 2, 3], start: "18:00", end: "21:00", durationMinutes: 180, pricePerPerson: 950 }, "order of selection does not matter");
  const mixed = buildBlock([slot(1, "18:00", 90, 449.99), slot(2, "19:30", 30, 150.01)]);
  assert.equal(mixed.block!.durationMinutes, 120);
  assert.equal(mixed.block!.pricePerPerson, 600, "summed exactly, no floating point drift");
  assert.equal(mixed.block!.end, "20:00");
});

test("slots with a gap, duplicates, nothing, or more than 6 hours are rejected", () => {
  assert.match(buildBlock([slot(1, "18:00"), slot(2, "20:00")]).error!, /back-to-back/, "a gap is not allowed");
  assert.match(buildBlock([slot(1, "18:00", 60), slot(2, "18:30", 60)]).error!, /back-to-back/, "overlapping is not allowed");
  assert.match(buildBlock([slot(1, "18:00"), slot(1, "18:00")]).error!, /twice/);
  assert.match(buildBlock([]).error!, /at least one/);
  const seven = Array.from({ length: 7 }, (_, i) => slot(i + 1, `${String(8 + i).padStart(2, "0")}:00`));
  assert.match(buildBlock(seven).error!, /at most 6 hours/);
  assert.ok(buildBlock(seven.slice(0, 6)).block, "exactly 6 hours is allowed");
});

test("the server accepts several slots and still ignores any time, length or price from the browser", () => {
  const server = readFileSync(new URL("../src/server/hosting.ts", import.meta.url), "utf8");
  assert.match(server, /slotIds: z\.array/);
  assert.match(server, /buildBlock\(/, "the server builds the block itself");
  const create = server.slice(server.indexOf("export const createHostedSchema"), server.indexOf("const REF_ALPHABET"));
  assert.doesNotMatch(create, /startTime|durationMinutes|pricePerPerson|amount/, "the request cannot carry time, length or price");
});

test("the 4-hour rule is applied to the FIRST slot of the block (where the game starts)", () => {
  // now = 10:00 IST. A block 13:00-15:00 starts 3h ahead -> rejected; 14:00-16:00 starts 4h ahead -> allowed.
  assert.equal(checkHostWindow({ date: "2026-12-10", startTime: buildBlock([slot(1, "13:00"), slot(2, "14:00")]).block!.start }, limits, now)?.field, "slotIds");
  assert.equal(checkHostWindow({ date: "2026-12-10", startTime: buildBlock([slot(2, "14:00"), slot(3, "15:00")]).block!.start }, limits, now), null);
});
