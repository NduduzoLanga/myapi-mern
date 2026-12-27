import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOfferEligibilitySummary,
  getOfferPreparationGaps,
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

test("uses English and Mathematics/Maths Literacy plus exactly three reviewer-selected major subjects", () => {
  const sourceFields = {
    "Learning Records": "English HL: 77 (Level 6) | Afrikaans FAL: 68 (Level 5) | Mathematics: 71 (Level 6) | Natural Sciences: 75 (Level 6) | Social Sciences: 72 (Level 5) | Life Skills: 80 (Level 7)",
  };
  const selection = parseSchoolRecords(sourceFields, ["Afrikaans FAL", "Natural Sciences", "Social Sciences"]);
  assert.equal(selection.majorCandidates.length, 4);
  assert.equal(selection.records.length, 5);
  assert.deepEqual(selection.records.map((record) => record.learningArea), [
    "English HL",
    "Mathematics",
    "Afrikaans FAL",
    "Natural Sciences",
    "Social Sciences",
  ]);
  assert.equal(selection.average, 72.6);
  assert.equal(parseSchoolRecords(sourceFields).average, null);
});

test("recognizes Maths Literacy as the fixed quantitative subject", () => {
  const selection = parseSchoolRecords({
    "Learning Records": "English: 70 | Maths Literacy: 80 | History: 60 | Science: 70 | Business Studies: 90",
  });
  assert.equal(selection.hasEnglish, true);
  assert.equal(selection.hasMathematics, true);
  assert.equal(selection.average, 74);
});

test("supports ENG and MAT/MATLIT-style subject labels in the offer composite", () => {
  const sourceFields = {
    "Learning Records": "ENG HL: 80 | MAT: 70 | Accounting: 60 | Biology: 90 | History: 80 | Geography: 70",
  };
  const result = buildOfferEligibilitySummary(sourceFields, [
    { title: "Systems", percentage: 40 },
    { title: "Quantitative", percentage: 60 },
    { title: "Logic", percentage: 80 },
  ], {}, ["Accounting", "Biology", "History"]);
  assert.equal(result.schoolScore, 76);
  assert.equal(result.assessmentScore, 60);
  assert.equal(result.compositeScore, 68);
  assert.deepEqual(result.schoolRecords.map((record) => record.learningArea), [
    "ENG HL",
    "MAT",
    "Accounting",
    "Biology",
    "History",
  ]);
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

test("reports the actual missing offer checks without masking completed school and assessment records", () => {
  const sourceFields = {
    "Learning Records": "English FAL: 68 | Mathematics: 61 | Siswati HL: 78 | Physical Sciences: 54 | Life Sciences: 69 | Geography: 76 | Life Orientation: 74",
  };
  const schoolSubjects = parseSchoolRecords(sourceFields);
  const eligibility = buildOfferEligibilitySummary(sourceFields, [
    { title: "Mathematics & Patterns", percentage: 54 },
    { title: "Language & Comprehension", percentage: 64 },
    { title: "Cognition & Problem-Solving", percentage: 80 },
  ], { requiredGrade: 10 }, schoolSubjects.selectedMajorSubjects);
  const gaps = getOfferPreparationGaps({
    reviewApproved: true,
    assessmentPassed: true,
    programAvailable: true,
    eligibility,
    schoolSubjects,
    aidDecisionErrors: ["Choose approve or decline for aid request aid-1."],
  });

  assert.ok(gaps.includes("three declared major subjects (0/3 selected)"));
  assert.ok(gaps.some((gap) => gap.startsWith("financial aid:")));
  assert.equal(gaps.some((gap) => /English result|Mathematics|assessment sections/.test(gap)), false);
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
