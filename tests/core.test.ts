import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

process.env.RAZORPAY_KEY_ID = "rzp_test_unit";
process.env.RAZORPAY_KEY_SECRET = "unit-secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "wh-secret";
process.env.JWT_SECRET = "x".repeat(40);

import { addDays, daysBetween, hm, isValidDate, istInstant, label, money, plusMinutes, toPaise } from "../src/server/time";
import { verifyPaymentSignature, verifyWebhookSignature } from "../src/server/payments/razorpay";
import { detectImage, isAllowedImageUrl } from "../src/server/storage";
import { ApiError, errorResponse, intParam, readCookie, uuidParam } from "../src/server/http";
import { body, newPasswordField } from "../src/server/validate";
import { z } from "zod";
import { newReference } from "../src/server/bookings";

test("time helpers", () => {
  assert.equal(label("06:00:00"), "6:00 AM");
  assert.equal(label("12:00:00"), "12:00 PM");
  assert.equal(label("00:30:00"), "12:30 AM");
  assert.equal(label("18:00:00"), "6:00 PM");
  assert.equal(hm("18:00:00"), "18:00");
  assert.equal(plusMinutes("23:00:00", 60), "00:00");
  assert.equal(plusMinutes("18:00:00", 90), "19:30");
  assert.equal(addDays("2026-11-30", 1), "2026-12-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(daysBetween("2026-11-27", "2026-11-30"), 3);
  assert.ok(isValidDate("2026-02-28") && !isValidDate("2026-02-30") && !isValidDate("26-1-1"));
  assert.equal(istInstant("2026-11-27", "18:00:00").toISOString(), "2026-11-27T12:30:00.000Z");
});

test("money is exact", () => {
  assert.equal(toPaise(1500.1), 150010);
  assert.equal(money(150010 + 5000), "1550.10");
  assert.equal(money(Math.round((toPaise(1000) * 90) / 60)), "1500.00");
});

test("razorpay signatures", () => {
  const sig = createHmac("sha256", "unit-secret").update("order_1|pay_1").digest("hex");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", sig), true);
  assert.equal(verifyPaymentSignature("order_1", "pay_2", sig), false);
  assert.equal(verifyPaymentSignature("order_1", "pay_1", ""), false);
  const raw = Buffer.from('{"event":"payment.captured"}');
  const wh = createHmac("sha256", "wh-secret").update(raw).digest("hex");
  assert.equal(verifyWebhookSignature(raw, wh), true);
  assert.equal(verifyWebhookSignature(Buffer.from('{"event":"x"}'), wh), false);
  assert.equal(verifyWebhookSignature(raw, null), false);
});

test("image detection and url allow-list", () => {
  assert.equal(detectImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))?.ext, "jpg");
  assert.equal(detectImage(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext, "png");
  assert.equal(detectImage(new TextEncoder().encode("<svg onload=alert(1)>")), null);
  assert.ok(isAllowedImageUrl("/images/venues/a.jpg"));
  assert.ok(isAllowedImageUrl("https://abc123.public.blob.vercel-storage.com/venues/x.jpg"));
  assert.ok(!isAllowedImageUrl("https://evil.example.com/x.jpg"));
  assert.ok(!isAllowedImageUrl("//evil.example.com/x.jpg"));
  assert.ok(!isAllowedImageUrl("/../etc/passwd"));
});

test("http helpers and error envelope", async () => {
  assert.equal(intParam("42"), 42);
  assert.throws(() => intParam("4x"), ApiError);
  assert.throws(() => uuidParam("nope"), ApiError);
  assert.equal(readCookie(new Request("http://x", { headers: { cookie: "a=1; pn_refresh=tok%2Fen; b=2" } }), "pn_refresh"), "tok/en");
  const res = errorResponse(new ApiError("VALIDATION_FAILED", "Validation failed", { email: "bad" }));
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { data: null, error: "Validation failed", code: "VALIDATION_FAILED", fieldErrors: { email: "bad" } });
  assert.equal(errorResponse(new ApiError("SLOT_UNAVAILABLE", "x")).status, 409);
  assert.equal(errorResponse(new Error("boom")).status, 500);
});

test("validation gives first message per field", async () => {
  const schema = z.object({ pw: newPasswordField });
  const mk = (pw: string) => new Request("http://x", { method: "POST", body: JSON.stringify({ pw }) });
  await assert.rejects(body(mk("short"), schema), (e: any) => e.code === "VALIDATION_FAILED" && /8 to 72/.test(e.fieldErrors.pw));
  await assert.rejects(body(mk("alllettersonly"), schema), (e: any) => /letter and a number/.test(e.fieldErrors.pw));
  assert.deepEqual(await body(mk("Passw0rd123"), schema), { pw: "Passw0rd123" });
  await assert.rejects(body(new Request("http://x", { method: "POST", body: "{not json" }), schema), (e: any) => e.code === "BAD_REQUEST");
});

test("booking references look right", () => {
  for (let i = 0; i < 200; i++) assert.match(newReference(), /^PN[A-HJ-NP-Z2-9]{8}$/);
});

import { isMapsUrl, parseMapsLink } from "../src/lib/maps";
import { AMENITY_NAMES, DEFAULT_AMENITIES } from "../src/lib/amenities";

test("google maps links", () => {
  assert.deepEqual(parseMapsLink("https://www.google.com/maps/place/Foo/@30.9010,75.8573,17z/data=!3m1"), { lat: 30.901, lng: 75.8573 });
  assert.deepEqual(parseMapsLink("https://www.google.com/maps/place/X/data=!3d28.6139!4d77.2090"), { lat: 28.6139, lng: 77.209 });
  assert.deepEqual(parseMapsLink("https://maps.google.com/?q=30.9,75.85"), { lat: 30.9, lng: 75.85 });
  assert.equal(parseMapsLink("https://maps.app.goo.gl/abc123"), null);
  assert.equal(parseMapsLink("@999.1,75.2"), null);
  assert.ok(isMapsUrl("https://www.google.com/maps/place/x") && isMapsUrl("https://maps.app.goo.gl/abc"));
  assert.ok(!isMapsUrl("http://www.google.com/maps") && !isMapsUrl("https://evil.com/maps") && !isMapsUrl("javascript:alert(1)"));
});

test("amenity defaults are valid catalogue entries", () => {
  for (const a of DEFAULT_AMENITIES) assert.ok(AMENITY_NAMES.includes(a));
  assert.equal(new Set(AMENITY_NAMES).size, AMENITY_NAMES.length);
});
