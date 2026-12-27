const money = (value) => Math.round((Number(value) || 0) * 100) / 100;
const cents = (value) => Math.round((Number(value) || 0) * 100);
const AID_TYPES = new Set(["tuition-once-off", "monthly-tuition-support", "registration-waiver"]);

export function prepareOfferAidDecisions(requests = [], drafts = {}, program = {}) {
  const errors = [];
  const preparedRequests = requests.map((request) => {
    const draft = drafts[request.id] || {};
    const previousDecision = ["approved", "partially-approved"].includes(request.status)
      ? "approve"
      : request.status === "declined"
        ? "decline"
        : "";
    const decision = draft.decision || previousDecision;
    const awardType = draft.type || request.awardType || "tuition-once-off";
    const requestedCents = cents(request.requestedAmount);
    const amountCents = cents(draft.amount ?? request.approvedAmount ?? (
      request.status === "approved" ? request.requestedAmount : 0
    ));
    const approvedMonths = Number(draft.months ?? request.approvedMonths);

    if (!decision) {
      errors.push(`Choose approve or decline for aid request ${request.id}.`);
      return { ...request };
    }
    if (!["approve", "decline"].includes(decision)) {
      errors.push(`Choose a valid decision for aid request ${request.id}.`);
      return { ...request };
    }
    if (!AID_TYPES.has(awardType)) {
      errors.push(`Choose a valid award type for aid request ${request.id}.`);
      return { ...request };
    }
    if (!Number.isFinite(requestedCents) || requestedCents <= 0) {
      errors.push(`Aid request ${request.id} has an invalid requested amount.`);
      return { ...request };
    }
    if (decision === "decline") {
      return {
        ...request,
        decision,
        status: "declined",
        approvedAmount: 0,
        awardType,
        approvedMonths: null,
      };
    }
    if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents > requestedCents) {
      errors.push(`The award for aid request ${request.id} must be greater than zero and no more than the amount requested.`);
      return { ...request };
    }
    if (awardType === "monthly-tuition-support"
      && (!Number.isInteger(approvedMonths) || approvedMonths < 1 || approvedMonths > 36)) {
      errors.push(`Monthly support for aid request ${request.id} must cover 1 to 36 months.`);
    }
    if (awardType === "monthly-tuition-support" && Number(program.monthlyInstallment) <= 0) {
      errors.push("Monthly tuition support requires a positive catalogue monthly instalment.");
    }
    return {
      ...request,
      decision,
      status: amountCents === requestedCents ? "approved" : "partially-approved",
      approvedAmount: money(amountCents / 100),
      awardType,
      approvedMonths: awardType === "monthly-tuition-support" ? approvedMonths : null,
    };
  });

  const tuitionSupportCents = preparedRequests.reduce((sum, request) => (
    request.status === "approved" || request.status === "partially-approved"
      ? request.awardType === "registration-waiver"
        ? sum
        : sum + cents(request.approvedAmount)
      : sum
  ), 0);
  const registrationSupportCents = preparedRequests.reduce((sum, request) => (
    request.status === "approved" || request.status === "partially-approved"
      ? request.awardType === "registration-waiver"
        ? sum + cents(request.approvedAmount)
        : sum
      : sum
  ), 0);

  if (tuitionSupportCents > cents(program.programCost)) {
    errors.push("Combined tuition support cannot exceed catalogue tuition.");
  }
  if (registrationSupportCents > cents(program.registrationFee)) {
    errors.push("Combined registration support cannot exceed the catalogue registration fee.");
  }

  return { requests: preparedRequests, errors };
}

function getApprovedRequestAmount(request) {
  if (!["approved", "partially-approved"].includes(request.status)) return 0;
  const amount = request.status === "approved" && request.approvedAmount == null
    ? Number(request.requestedAmount)
    : Number(request.approvedAmount);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.min(cents(amount), Math.max(0, cents(request.requestedAmount)));
}

function splitCents(amount, periods) {
  const count = Math.max(1, Math.min(120, Math.floor(Number(periods) || 1)));
  const baseAmount = Math.floor(amount / count);
  const remainder = amount % count;
  return Array.from({ length: count }, (_, index) => baseAmount + (index < remainder ? 1 : 0));
}

export function getApprovedSupportAmount(requests = [], tuition = 0) {
  const eligible = requests.reduce((sum, request) => {
    const type = AID_TYPES.has(request.awardType) ? request.awardType : "tuition-once-off";
    return type === "registration-waiver" ? sum : sum + getApprovedRequestAmount(request);
  }, 0);
  return money(Math.min(Math.max(0, cents(tuition)), eligible) / 100);
}

export function calculateOfferFinancials(program, aidRequests = []) {
  const tuitionCents = Math.max(0, cents(program?.programCost));
  const grossRegistrationCents = Math.max(0, cents(program?.registrationFee));
  const monthlyInstallmentCents = Math.max(0, cents(program?.monthlyInstallment));
  let onceOffTuitionCents = 0;
  let registrationWaiverCents = 0;
  const monthlyAwards = [];

  aidRequests.forEach((request) => {
    const approvedCents = getApprovedRequestAmount(request);
    if (!approvedCents) return;
    const type = AID_TYPES.has(request.awardType) ? request.awardType : "tuition-once-off";
    if (type === "registration-waiver") {
      registrationWaiverCents += approvedCents;
      return;
    }
    if (type === "monthly-tuition-support") {
      const months = Math.max(1, Math.min(120, Math.floor(Number(request.approvedMonths) || 1)));
      monthlyAwards.push({ amount: approvedCents, months });
      return;
    }
    onceOffTuitionCents += approvedCents;
  });

  onceOffTuitionCents = Math.min(tuitionCents, onceOffTuitionCents);
  registrationWaiverCents = Math.min(grossRegistrationCents, registrationWaiverCents);
  const tuitionBeforeMonthlySupportCents = tuitionCents - onceOffTuitionCents;
  let remainingScheduledTuitionCents = tuitionBeforeMonthlySupportCents;
  const plannedMonths = monthlyInstallmentCents > 0 && remainingScheduledTuitionCents > 0
    ? Math.max(1, Math.ceil(remainingScheduledTuitionCents / monthlyInstallmentCents))
    : 1;
  const monthlySupportByPeriod = [];
  monthlyAwards.forEach(({ amount, months }) => {
    splitCents(amount, Math.min(months, plannedMonths)).forEach((periodAmount, index) => {
      monthlySupportByPeriod[index] = (monthlySupportByPeriod[index] || 0) + periodAmount;
    });
  });
  const paymentSchedule = [];
  let appliedMonthlySupportCents = 0;

  if (monthlyInstallmentCents > 0) {
    while (remainingScheduledTuitionCents > 0 && paymentSchedule.length < 120) {
      const month = paymentSchedule.length + 1;
      const grossAmount = paymentSchedule.length === 119
        ? remainingScheduledTuitionCents
        : Math.min(monthlyInstallmentCents, remainingScheduledTuitionCents);
      const supportAmount = Math.min(monthlySupportByPeriod[month - 1] || 0, grossAmount);
      const amount = Math.max(0, grossAmount - supportAmount);
      paymentSchedule.push({
        month,
        grossAmount: money(grossAmount / 100),
        supportAmount: money(supportAmount / 100),
        amount: money(amount / 100),
      });
      appliedMonthlySupportCents += supportAmount;
      remainingScheduledTuitionCents = Math.max(0, remainingScheduledTuitionCents - grossAmount);
    }
  }

  const netTuitionCents = Math.max(0, tuitionBeforeMonthlySupportCents - appliedMonthlySupportCents);
  const registrationFeeCents = Math.max(0, grossRegistrationCents - registrationWaiverCents);
  const scheduledMonthlyAmounts = paymentSchedule.map((installment) => cents(installment.amount));
  const monthlyInstallmentCentsFinal = Math.max(0, ...scheduledMonthlyAmounts);
  const finalInstallmentCents = scheduledMonthlyAmounts[scheduledMonthlyAmounts.length - 1] || 0;
  const totalTuitionSupportCents = onceOffTuitionCents + appliedMonthlySupportCents;

  return {
    totalProgramCost: money(tuitionCents / 100),
    grossRegistrationFee: money(grossRegistrationCents / 100),
    registrationFee: money(registrationFeeCents / 100),
    registrationWaiverAmount: money(registrationWaiverCents / 100),
    oneTimeTuitionSupportAmount: money(onceOffTuitionCents / 100),
    monthlySupportAmount: money(appliedMonthlySupportCents / 100),
    monthlySupportMonths: paymentSchedule.filter((installment) => installment.supportAmount > 0).length,
    approvedSupportAmount: money(totalTuitionSupportCents / 100),
    netTuition: money(netTuitionCents / 100),
    totalPayable: money((netTuitionCents + registrationFeeCents) / 100),
    monthlyInstallment: money(monthlyInstallmentCentsFinal / 100),
    durationMonths: paymentSchedule.length || null,
    finalInstallment: money(finalInstallmentCents / 100),
    paymentSchedule,
  };
}

export function getOfferTotalPayable(offer) {
  const netTuition = offer?.netTuition != null && Number.isFinite(Number(offer.netTuition))
    ? Math.max(0, Number(offer.netTuition))
    : Math.max(0, (Number(offer?.totalProgramCost) || 0) - (Number(offer?.approvedSupportAmount) || 0));
  return money(netTuition + (Number(offer?.registrationFee) || 0));
}

export function getUpfrontPaymentOptions(offer = {}) {
  const registrationCents = Math.max(0, cents(offer.registrationFee));
  const firstScheduleAmount = Array.isArray(offer.paymentSchedule) && offer.paymentSchedule.length
    ? offer.paymentSchedule[0]?.amount
    : offer.monthlyInstallment;
  const firstTuitionCents = Math.max(0, cents(firstScheduleAmount));
  return {
    registrationDue: money(registrationCents / 100),
    firstTuitionDue: money(firstTuitionCents / 100),
    combinedDue: money((registrationCents + firstTuitionCents) / 100),
  };
}

export function getApplicationOutstandingBalance(applicationId, totalPayable, payments = []) {
  const verifiedPayments = payments.reduce((sum, payment) => {
    if (payment.applicationId !== applicationId || payment.status !== "verified") return sum;
    const amount = Number(payment.amount);
    return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
  }, 0);
  return money(Math.max(0, (Number(totalPayable) || 0) - verifiedPayments));
}
