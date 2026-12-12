import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { checkCapacity, checkHostWindow, checkNames, gameEnd, gameStart, hostingAmount, isPayable, payDeadline, seatsLeft } from "../src/server/hostingRules";
import { durationLabel, endTime, fitsOpeningHours, gamePricePerPerson, hostingStatusLabel, label12, MAX_SEATS_PER_JOIN, splitPrice, startTimes } from "../src/lib/hosting";
import { esc, mail } from "../src/server/hostingMail";

const limits = { minAdvanceHours: 4, maxAdvanceDays: 30 };
// 2026-12-10 10:00 IST = 04:30 UTC
const now = new Date("2026-12-10T04:30:00.000Z");
const req = (o: Partial<{ date: string; startTime: string }> = {}) => ({ date: "2026-12-10", startTime: "14:30", ...o });
const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

test("a game must be created at least 4 hours before its slot starts (IST)", () => {
  assert.equal(checkHostWindow(req({ startTime: "14:00" }), limits, now), null, "exactly 4h ahead is allowed");
  assert.equal(checkHostWindow(req({ startTime: "14:30" }), limits, now), null, "4.5h ahead is allowed");
  assert.equal(checkHostWindow(req({ startTime: "13:30" }), limits, now)?.field, "startTime", "3.5h ahead is rejected");
  assert.match(checkHostWindow(req({ startTime: "12:00" }), limits, now)!.message, /at least 4 hours/);
  assert.equal(checkHostWindow(req({ date: "2026-12-09", startTime: "18:00" }), limits, now)?.field, "startTime", "past is rejected");
  assert.equal(checkHostWindow(req({ date: "2026-12-11", startTime: "06:00" }), limits, now), null, "tomorrow morning is fine");
});

test("the minimum notice and max days come from the admin's settings", () => {
  const strict = { ...limits, minAdvanceHours: 12 };
  assert.equal(checkHostWindow(req({ startTime: "20:00" }), strict, now)?.field, "startTime");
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
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  // Only Hosting files: venues keep their own, unrelated pricePerHour field.
  for (const f of walk(root).filter((x) => /hosting/i.test(x))) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /price_per_hour|duration_hours|hosted_game_players|hosting_prices|pricePerHour|durationHours/, `${f} still uses the old hourly model`);
  }
});

test("hosting routes are authorised: user routes require a user, admin routes require an admin", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const f = `${dir}/${n}`; return statSync(f).isDirectory() ? walk(f) : f.endsWith("route.ts") ? [f] : []; });
  const root = fileURLToPath(new URL("../src/app/api/v1/", import.meta.url));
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

test("price per person = venue price per hour / players, rounded UP to a whole rupee", () => {
  assert.equal(splitPrice(2400, 4), 600);
  assert.equal(splitPrice(3600, 10), 360);
  assert.equal(splitPrice(3600, 7), 515, "514.28 rounds up");
  assert.equal(splitPrice(2300, 10), 230);
  // everyone together always covers the venue price
  for (const total of [1400, 1600, 2300, 2400, 2600, 2700, 3000, 3600]) for (let n = 2; n <= 20; n++) assert.ok(splitPrice(total, n) * n >= total);
});

test("a longer game costs the one-hour price x hours, exact to the paise", () => {
  assert.equal(gamePricePerPerson(360, 1), 360);
  assert.equal(gamePricePerPerson(360, 3), 1080);
  assert.equal(gamePricePerPerson(149.99, 3), 449.97);
});

test("start times stay inside the venue's opening hours", () => {
  assert.deepEqual(startTimes("18:00", "22:00", 2), ["18:00", "18:30", "19:00", "19:30", "20:00"]);
  assert.deepEqual(startTimes("18:00", "22:00", 5), [], "longer than the opening window");
  assert.equal(startTimes("00:00", "23:59", 1).at(-1), "23:00", "a 24/7 venue can run until midnight");
  assert.ok(fitsOpeningHours("06:00", "23:00", "22:00", 1));
  assert.ok(!fitsOpeningHours("06:00", "23:00", "22:30", 1));
  assert.ok(!fitsOpeningHours("18:00", "22:00", "17:30", 1));
  assert.ok(fitsOpeningHours("00:00", "23:59", "23:00", 1));
});

test("the server takes time and hours from the host but price and opening hours only from the database", () => {
  const server = read("src/server/hosting.ts");
  const create = server.slice(server.indexOf("export const createHostedSchema"), server.indexOf("const REF_ALPHABET"));
  assert.match(create, /startTime: z\.string/);
  assert.match(create, /hours: z\.number/);
  assert.doesNotMatch(create, /pricePerPerson|amount|durationMinutes/, "the request cannot carry a price");
  assert.match(server, /hosting_player_prices pp where/, "the price is looked up from the admin's table");
});

test("migration 012 replaces slots with a players -> price table and seeds every venue", () => {
  const sql = read("db/migrations/012_hosting_player_prices.sql");
  assert.match(sql, /DROP TABLE IF EXISTS hosting_slots/);
  assert.match(sql, /CREATE TABLE hosting_player_prices/);
  for (const [venue, sport, total] of [["Dace Athletic Club | RK Puram", "Football", 3600], ["Dace Athletic Club | RK Puram", "Box Cricket", 3600], ["Dace Athletic Club | RK Puram", "Pickleball", 2400], ["Dace Athletic Club | RK Puram", "Padel", 3000],
    ["REPPP | Vasant Kunj", "Pickleball", 1600], ["REPPP | Vasant Kunj", "Padel", 2600], ["REPPP | Vasant Kunj", "Box Cricket", 3600],
    ["REPPP | Mehrauli", "Pickleball", 1400], ["REPPP | Mehrauli", "Padel", 2700], ["REPPP | Mehrauli", "Box Cricket", 2300], ["REPPP | Mehrauli", "Football", 2300]] as const) {
    assert.ok(sql.includes(`('${venue}'`) && new RegExp(`'${venue.replace(/[|]/g, "\\|")}',\\s+'${sport}',\\s+${total},`).test(sql), `${venue} ${sport} ${total}`);
  }
});
