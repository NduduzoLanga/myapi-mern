const roundScore = (value) => Math.round(value * 100) / 100;

export function parseSchoolRecords(sourceFields = {}) {
  const raw = String(sourceFields["Learning Records"] || "");
  const records = raw.split("|").map((entry) => {
    const match = /^(.+?):\s*(\d+(?:\.\d+)?)\s*(?:\(|$)/.exec(entry.trim());
    if (!match) return null;
    const result = Number(match[2]);
    if (!Number.isFinite(result) || result < 0 || result > 100) return null;
    return { learningArea: match[1].trim(), result };
  }).filter(Boolean);
  const average = records.length === 5
    ? roundScore(records.reduce((sum, item) => sum + item.result, 0) / 5)
    : null;
  return { records, average };
}

export function parseLearnerGrade(sourceFields = {}) {
  const highestQualification = String(sourceFields["Highest Qualification"] || "");
  const match = /^(?:grade[-\s]*)?(\d{1,2})$/i.exec(highestQualification.trim());
  const grade = match ? Number(match[1]) : null;
  return grade >= 1 && grade <= 12 ? grade : null;
}

export function buildOfferEligibilitySummary(sourceFields, sectionAggregates, requirement = {}) {
  const school = parseSchoolRecords(sourceFields);
  const currentGrade = parseLearnerGrade(sourceFields);
  const requiredGrade = Number(requirement.requiredGrade) || null;
  const maximumGrade = Number(requirement.maximumGrade) || null;
  const requirementAvailable = currentGrade != null && requiredGrade != null;
  const requirementMet = requirementAvailable
    && currentGrade >= requiredGrade
    && (maximumGrade == null || currentGrade <= maximumGrade);
  const assessmentSections = Array.isArray(sectionAggregates)
    ? sectionAggregates
      .filter((section) => Number.isFinite(Number(section.percentage))
        && Number(section.percentage) >= 0
        && Number(section.percentage) <= 100)
      .map((section) => ({
        title: String(section.title || "Assessment section"),
        percentage: Number(section.percentage),
      }))
    : [];
  const assessmentScore = assessmentSections.length === 3
    ? roundScore(assessmentSections.reduce((sum, section) => sum + section.percentage, 0) / 3)
    : null;
  const compositeScore = school.average != null && assessmentScore != null
    ? roundScore((school.average + assessmentScore) / 2)
    : null;

  return {
    currentGrade,
    requiredGrade,
    maximumGrade,
    requirementAvailable,
    requirementMet,
    schoolRecords: school.records,
    schoolScore: school.average,
    assessmentSections,
    assessmentScore,
    compositeScore,
  };
}

export function summarizeAppliedAid(financials = {}) {
  const summary = [];
  const awards = [
    {
      amount: Number(financials.oneTimeTuitionSupportAmount) || 0,
      terms: "Once-off tuition support",
      awardType: "tuition-once-off",
    },
    {
      amount: Number(financials.monthlySupportAmount) || 0,
      terms: "Monthly tuition support",
      awardType: "monthly-tuition-support",
      months: Number(financials.monthlySupportMonths) || 0,
    },
    {
      amount: Number(financials.registrationWaiverAmount) || 0,
      terms: "Registration fee waiver",
      awardType: "registration-waiver",
    },
  ];
  awards.forEach((award) => {
    if (award.amount > 0) summary.push(award);
  });
  return summary;
}
