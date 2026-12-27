import assert from "node:assert/strict";
import test from "node:test";
import { getApplicationJourneyStage, groupOfferStageChoices } from "./applicationJourney.mjs";

const stages = ["screening", "affordability", "assessment", "review", "offer", "enrolled"];

test("keeps a rejected offer choice on the offer stage in its journey", () => {
  assert.equal(getApplicationJourneyStage({
    workflowStage: "unsuccessful",
    offerDecision: "rejected",
  }, stages), "offer");
});

test("uses the recorded last active stage for other closed outcomes", () => {
  assert.equal(getApplicationJourneyStage({
    workflowStage: "unsuccessful",
    lastActiveStage: "assessment",
  }, stages), "assessment");
});

test("keeps rejected choices at offer even when their saved last stage is stale", () => {
  assert.equal(getApplicationJourneyStage({
    workflowStage: "unsuccessful",
    lastActiveStage: "screening",
    status: "Offer Rejected",
  }, stages), "offer");
});

test("preserves active stages and infers offer stage for forfeited choices", () => {
  assert.equal(getApplicationJourneyStage({ workflowStage: "review" }, stages), "review");
  assert.equal(getApplicationJourneyStage({ workflowStage: "forfeited" }, stages), "offer");
});

test("shows linked offer outcomes under one journey while keeping pre-offer choices separate", () => {
  const choices = [
    {
      id: "choice-offer",
      applicantEmail: "learner@example.test",
      applicationGroupId: "group-1",
      relatedApplicationIds: ["choice-offer", "choice-rejected"],
      workflowStage: "offer",
    },
    {
      id: "choice-rejected",
      applicantEmail: "learner@example.test",
      applicationGroupId: "group-1",
      relatedApplicationIds: ["choice-offer", "choice-rejected"],
      workflowStage: "unsuccessful",
      offerDecision: "rejected",
    },
  ];

  const [journey] = groupOfferStageChoices(choices, stages);
  assert.equal(journey.application.id, "choice-offer");
  assert.deepEqual(journey.additionalChoices.map(({ id }) => id), ["choice-rejected"]);

  const preOfferChoices = choices.map((choice) => ({
    ...choice,
    workflowStage: choice.id === "choice-offer" ? "review" : "unsuccessful",
    offerDecision: undefined,
  }));
  assert.equal(groupOfferStageChoices(preOfferChoices, stages).length, 2);
});
