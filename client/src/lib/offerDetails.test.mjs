import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOfferEligibilitySummary,
  parseSchoolRecords,
  summarizeAppliedAid,
} from "./offerDetails.mjs";

test("scores school learning records against the fixed five-subject denominator", () => {
  const school = parseSchoolRecords({
    "Learning Records": "Maths: 80 (Level 6) | English: 70 (Level 5) | Science: 90 (Level 7) | History: 60 (Level 4) | Design: 80 (Level 6)",
  });
  assert.equal(school.average, 76);
  assert.equal(school.records.length, 5);
  assert.equal(parseSchoolRecords({
    "Learning Records": "Maths: 80 (Level 6) | English: 70 (Level 5) | Science: 90 (Level 7)",
  }).average, null);
});

test("calculates programme eligibility and the composite only with three section scores", () => {
  const result = buildOfferEligibilitySummary({
    "Highest Qualification": "grade-10",
    "Learning Records": "Maths: 80 (Level 6) | English: 70 (Level 5) | Science: 90 (Level 7) | History: 60 (Level 4) | Design: 75 (Level 5)",
  }, [
    { title: "Systems", percentage: 60 },
    { title: "Quantitative", percentage: 70 },
    { title: "Logic", percentage: 80 },
  ], { requiredGrade: 9, maximumGrade: 12 });

  assert.equal(result.requirementAvailable, true);
  assert.equal(result.requirementMet, true);
  assert.equal(result.schoolScore, 75);
  assert.equal(result.assessmentScore, 70);
  assert.equal(result.compositeScore, 72.5);
  assert.equal(buildOfferEligibilitySummary({}, [], {}).compositeScore, null);
  assert.equal(buildOfferEligibilitySummary({
    "Learning Records": "Maths: 80 (Level 6) | English: 70 (Level 5)",
  }, [
    { title: "Systems", percentage: 60 },
    { title: "Quantitative", percentage: 70 },
    { title: "Logic", percentage: 80 },
  ], {}).compositeScore, null);
  assert.equal(buildOfferEligibilitySummary({}, [{ percentage: 70 }], {}).assessmentScore, null);
});

test("summarizes only financial aid amounts actually applied to the offer", () => {
  assert.deepEqual(summarizeAppliedAid({
    oneTimeTuitionSupportAmount: 100,
    monthlySupportAmount: 200,
    monthlySupportMonths: 2,
    registrationWaiverAmount: 50,
  }), [
    { amount: 100, terms: "Once-off tuition support", awardType: "tuition-once-off" },
    { amount: 200, terms: "Monthly tuition support", awardType: "monthly-tuition-support", months: 2 },
    { amount: 50, terms: "Registration fee waiver", awardType: "registration-waiver" },
  ]);
  assert.deepEqual(summarizeAppliedAid({}), []);
});
