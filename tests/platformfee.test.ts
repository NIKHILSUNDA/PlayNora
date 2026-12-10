import test from "node:test";
import assert from "node:assert/strict";
import { chargedPlatformFee, type PlatformDto } from "../src/server/settings";
import { HOLD_MINUTES } from "../src/server/env";

const base: PlatformDto = { platformName: "x", supportEmail: "a@b.co", platformFee: 50, platformFeeEnabled: true, cancellationWindowHours: 0, maxAdvanceBookingDays: 30, maintenanceMode: false };

test("platform fee is charged only when the admin switch is on", () => {
  assert.equal(chargedPlatformFee(base), 50);
  assert.equal(chargedPlatformFee({ ...base, platformFeeEnabled: false }), 0);
});
test("slot hold is 5 minutes", () => assert.equal(HOLD_MINUTES, 5));
