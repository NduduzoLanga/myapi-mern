import assert from "node:assert/strict";
import test from "node:test";
import { getProgramDurationMonths } from "./programDuration.js";

test("adds one final month after the tuition instalments", () => {
  assert.equal(getProgramDurationMonths({ programCost: 10000, monthlyInstallment: 2000 }), 6);
});

test("rounds partial instalments up before adding the final month", () => {
  assert.equal(getProgramDurationMonths({ programCost: 10500, monthlyInstallment: 2000 }), 7);
});

test("leaves duration unconfirmed when tuition or instalment is missing", () => {
  assert.equal(getProgramDurationMonths({ programCost: 10000, monthlyInstallment: 0 }), null);
});
