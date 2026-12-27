import test from "node:test";
import assert from "node:assert/strict";
import { hasRegistrationFeatureAccess, isRegistrationPathwayReady } from "./registrationReadiness.mjs";

const readyPathway = {
  foundation: { status: "confirmed" },
  mainSpecialization: { status: "confirmed" },
  specializationFoundation: { status: "not-required" },
};

test("registration stays blocked until every pathway component is confirmed or explicitly not required", () => {
  assert.equal(isRegistrationPathwayReady(readyPathway), true);
  assert.equal(isRegistrationPathwayReady({
    ...readyPathway,
    specializationFoundation: { status: "pending" },
  }), false);
  assert.equal(isRegistrationPathwayReady(null), false);
});

test("registration feature access requires enrollment, pathway readiness, and an admin unlock", () => {
  assert.equal(hasRegistrationFeatureAccess({
    workflowStage: "enrolled",
    registrationPathway: readyPathway,
    lmsAccessEnabled: true,
  }, "lms"), true);
  assert.equal(hasRegistrationFeatureAccess({
    workflowStage: "offer",
    registrationPathway: readyPathway,
    lmsAccessEnabled: true,
  }, "lms"), false);
  assert.equal(hasRegistrationFeatureAccess({
    workflowStage: "enrolled",
    registrationPathway: readyPathway,
    rewardsCenterEnabled: false,
  }, "rewards"), false);
});
