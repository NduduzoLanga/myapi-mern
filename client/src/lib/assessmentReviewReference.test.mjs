import test from "node:test";
import assert from "node:assert/strict";
import { resolveAssessmentReviewApplicationId } from "./assessmentReviewReference.mjs";

test("uses the server-resolved application ID for the currently selected assessment", () => {
  assert.equal(resolveAssessmentReviewApplicationId({
    selectedSessionId: "assessment-session",
    sessionDetail: {
      id: "assessment-session",
      applicationId: "firestore-application-id",
    },
    selectedApplication: null,
  }), "firestore-application-id");
});

test("ignores stale assessment details and falls back to the selected application", () => {
  assert.equal(resolveAssessmentReviewApplicationId({
    selectedSessionId: "current-session",
    sessionDetail: {
      id: "previous-session",
      applicationId: "previous-application",
    },
    selectedApplication: { id: "current-application" },
  }), "current-application");
});
