import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateOfferFinancials,
  getApprovedSupportAmount,
  getApplicationOutstandingBalance,
  getOfferTotalPayable,
  getUpfrontPaymentOptions,
  prepareOfferAidDecisions,
} from "./financialCalculations.mjs";

test("caps approved support at each request and at programme tuition", () => {
  assert.equal(getApprovedSupportAmount([
    { status: "partially-approved", requestedAmount: 4000, approvedAmount: 2500 },
    { status: "approved", requestedAmount: 3000 },
    { status: "declined", requestedAmount: 5000, approvedAmount: 5000 },
  ], 4500), 4500);
});

test("snapshots partial support into net tuition, registration, and monthly amounts", () => {
  const result = calculateOfferFinancials({
    programCost: 12000,
    registrationFee: 500,
    monthlyInstallment: 2000,
  }, [{ status: "partially-approved", requestedAmount: 5000, approvedAmount: 3000 }]);

  assert.deepEqual(result, {
    totalProgramCost: 12000,
    grossRegistrationFee: 500,
    registrationFee: 500,
    registrationWaiverAmount: 0,
    oneTimeTuitionSupportAmount: 3000,
    monthlySupportAmount: 0,
    monthlySupportMonths: 0,
    approvedSupportAmount: 3000,
    netTuition: 9000,
    totalPayable: 9500,
    monthlyInstallment: 2000,
    durationMonths: 5,
    finalInstallment: 1000,
    paymentSchedule: [
      { month: 1, grossAmount: 2000, supportAmount: 0, amount: 2000 },
      { month: 2, grossAmount: 2000, supportAmount: 0, amount: 2000 },
      { month: 3, grossAmount: 2000, supportAmount: 0, amount: 2000 },
      { month: 4, grossAmount: 2000, supportAmount: 0, amount: 2000 },
      { month: 5, grossAmount: 1000, supportAmount: 0, amount: 1000 },
    ],
  });
});

test("applies monthly tuition support to the scheduled payments and keeps registration aid separate", () => {
  const result = calculateOfferFinancials({
    programCost: 12000,
    registrationFee: 500,
    monthlyInstallment: 2000,
  }, [
    { status: "approved", requestedAmount: 2000, approvedAmount: 1800, awardType: "monthly-tuition-support", approvedMonths: 3 },
    { status: "partially-approved", requestedAmount: 1000, approvedAmount: 250, awardType: "registration-waiver" },
  ]);

  assert.equal(result.oneTimeTuitionSupportAmount, 0);
  assert.equal(result.monthlySupportAmount, 1800);
  assert.equal(result.monthlySupportMonths, 3);
  assert.equal(result.approvedSupportAmount, 1800);
  assert.equal(result.netTuition, 10200);
  assert.equal(result.grossRegistrationFee, 500);
  assert.equal(result.registrationWaiverAmount, 250);
  assert.equal(result.registrationFee, 250);
  assert.equal(result.totalPayable, 10450);
  assert.deepEqual(result.paymentSchedule.slice(0, 3).map((item) => item.amount), [1400, 1400, 1400]);
  assert.equal(result.paymentSchedule.reduce((sum, item) => sum + item.amount, 0), result.netTuition);
});

test("requires an explicit offer-stage decision and prepares the approved aid snapshot", () => {
  const request = { id: "aid-1", status: "pending", requestedAmount: 500 };
  const undecided = prepareOfferAidDecisions([request], {}, {
    programCost: 1000,
    registrationFee: 100,
    monthlyInstallment: 250,
  });
  assert.match(undecided.errors[0], /Choose approve or decline/);

  const decided = prepareOfferAidDecisions([request], {
    "aid-1": { decision: "approve", amount: "250", type: "tuition-once-off", months: "1" },
  }, {
    programCost: 1000,
    registrationFee: 100,
    monthlyInstallment: 250,
  });
  assert.deepEqual(decided.errors, []);
  assert.equal(decided.requests[0].status, "partially-approved");
  assert.equal(decided.requests[0].approvedAmount, 250);

  const declined = prepareOfferAidDecisions([request], {
    "aid-1": { decision: "decline", amount: "0", type: "tuition-once-off", months: "1" },
  }, { programCost: 1000, registrationFee: 100, monthlyInstallment: 250 });
  assert.equal(declined.requests[0].status, "declined");
  assert.equal(declined.requests[0].approvedAmount, 0);
});

test("rejects offer aid decisions that exceed catalogue caps or have invalid monthly terms", () => {
  const result = prepareOfferAidDecisions([
    { id: "aid-1", status: "pending", requestedAmount: 800 },
    { id: "aid-2", status: "pending", requestedAmount: 500 },
    { id: "aid-3", status: "pending", requestedAmount: 200 },
  ], {
    "aid-1": { decision: "approve", amount: "800", type: "tuition-once-off" },
    "aid-2": { decision: "approve", amount: "500", type: "monthly-tuition-support", months: "0" },
    "aid-3": { decision: "approve", amount: "200", type: "registration-waiver" },
  }, {
    programCost: 1000,
    registrationFee: 100,
    monthlyInstallment: 500,
  });

  assert.ok(result.errors.some((error) => /1 to 36 months/.test(error)));
  assert.ok(result.errors.some((error) => /Combined tuition support/.test(error)));
  assert.ok(result.errors.some((error) => /Combined registration support/.test(error)));
});

test("caps tuition and registration support independently", () => {
  const result = calculateOfferFinancials({
    programCost: 1000,
    registrationFee: 100,
    monthlyInstallment: 500,
  }, [
    { status: "approved", requestedAmount: 800, approvedAmount: 800, awardType: "tuition-once-off" },
    { status: "approved", requestedAmount: 500, approvedAmount: 500, awardType: "monthly-tuition-support", approvedMonths: 1 },
    { status: "approved", requestedAmount: 200, approvedAmount: 200, awardType: "registration-waiver" },
  ]);

  assert.equal(result.oneTimeTuitionSupportAmount, 800);
  assert.equal(result.monthlySupportAmount, 200);
  assert.equal(result.approvedSupportAmount, 1000);
  assert.equal(result.registrationWaiverAmount, 100);
  assert.equal(result.registrationFee, 0);
  assert.equal(result.totalPayable, 0);
  assert.equal(result.netTuition, 0);
});

test("caps monthly support at each scheduled tuition amount and reconciles the full schedule", () => {
  const result = calculateOfferFinancials({
    programCost: 1000,
    registrationFee: 0,
    monthlyInstallment: 500,
  }, [{
    status: "approved",
    requestedAmount: 700,
    approvedAmount: 700,
    awardType: "monthly-tuition-support",
    approvedMonths: 1,
  }]);

  assert.equal(result.monthlySupportAmount, 500);
  assert.equal(result.netTuition, 500);
  assert.deepEqual(result.paymentSchedule, [
    { month: 1, grossAmount: 500, supportAmount: 500, amount: 0 },
    { month: 2, grossAmount: 500, supportAmount: 0, amount: 500 },
  ]);
  assert.equal(result.paymentSchedule.reduce((sum, item) => sum + item.amount, 0), result.netTuition);
});

test("distributes fractional-cent rounding consistently across monthly support periods", () => {
  const result = calculateOfferFinancials({
    programCost: 2000,
    registrationFee: 0,
    monthlyInstallment: 500,
  }, [{
    status: "approved",
    requestedAmount: 0.05,
    approvedAmount: 0.05,
    awardType: "monthly-tuition-support",
    approvedMonths: 3,
  }]);

  assert.deepEqual(result.paymentSchedule.slice(0, 3).map((item) => item.supportAmount), [0.02, 0.02, 0.01]);
  assert.equal(result.paymentSchedule.reduce((sum, item) => sum + item.amount, 0), result.netTuition);
});

test("keeps legacy offers payable while honoring a stored partial award", () => {
  assert.equal(getOfferTotalPayable({ totalProgramCost: 10000, registrationFee: 250 }), 10250);
  assert.equal(getOfferTotalPayable({
    totalProgramCost: 10000,
    registrationFee: 250,
    approvedSupportAmount: 3000,
    netTuition: 7000,
  }), 7250);
});

test("combines registration with the first aid-adjusted tuition instalment or exposes registration alone", () => {
  assert.deepEqual(getUpfrontPaymentOptions({
    registrationFee: 450,
    paymentSchedule: [
      { month: 1, grossAmount: 2000, supportAmount: 300, amount: 1700 },
      { month: 2, grossAmount: 2000, supportAmount: 0, amount: 2000 },
    ],
  }), {
    registrationDue: 450,
    firstTuitionDue: 1700,
    combinedDue: 2150,
  });
  assert.deepEqual(getUpfrontPaymentOptions({
    registrationFee: 250,
    monthlyInstallment: 1200,
  }), {
    registrationDue: 250,
    firstTuitionDue: 1200,
    combinedDue: 1450,
  });
});

test("calculates an application's balance from only its own verified payments", () => {
  assert.equal(getApplicationOutstandingBalance("application-a", 1000, [
    { applicationId: "application-a", status: "verified", amount: 125 },
    { applicationId: "application-a", status: "submitted", amount: 300 },
    { applicationId: "application-b", status: "verified", amount: 500 },
  ]), 875);
});
