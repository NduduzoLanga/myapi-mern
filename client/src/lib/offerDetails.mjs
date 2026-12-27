const roundScore = (value) => Math.round(value * 100) / 100;

function isMathematicsArea(value) {
  return /(?:^|[^a-z])(mathematics|maths?|mathematical\s+literacy|mat\s*lit|matlit|mat)(?:$|[^a-z])/i.test(value);
}

function isMathematicalLiteracy(value) {
  return /mathematical\s+literacy|mat\s*lit|matlit/i.test(value);
}

export function getSchoolSubjectSelection(sourceFields = {}, selectedMajorSubjects = []) {
  const raw = String(sourceFields["Learning Records"] || "");
  const allRecords = raw.split("|").map((entry) => {
    const match = /^(.+?):\s*(\d+(?:\.\d+)?)\s*(?:\(|$)/.exec(entry.trim());
    if (!match) return null;
    const result = Number(match[2]);
    if (!Number.isFinite(result) || result < 0 || result > 100) return null;
    return { learningArea: match[1].trim(), result };
  }).filter(Boolean);
  const english = allRecords.find((record) => /english|^eng(?:\b|$)/i.test(record.learningArea)) || null;
  const mathematics = allRecords
    .filter((record) => isMathematicsArea(record.learningArea))
    .sort((left, right) => Number(isMathematicalLiteracy(left.learningArea)) - Number(isMathematicalLiteracy(right.learningArea)))[0] || null;
  const coreRecords = [english, mathematics].filter(Boolean);
  const coreNames = new Set(coreRecords.map((record) => record.learningArea));
  const majorCandidates = allRecords.filter((record) => !coreNames.has(record.learningArea));
  const requestedNames = Array.isArray(selectedMajorSubjects)
    ? [...new Set(selectedMajorSubjects.filter((name) => typeof name === "string"))]
    : [];
  const selectedNames = requestedNames.length === 0 && majorCandidates.length === 3
    ? majorCandidates.map((record) => record.learningArea)
    : requestedNames.filter((name) => majorCandidates.some((record) => record.learningArea === name)).slice(0, 3);
  const selectedMajorRecords = selectedNames
    .map((name) => majorCandidates.find((record) => record.learningArea === name))
    .filter(Boolean);
  const records = [...coreRecords, ...selectedMajorRecords];
  const average = coreRecords.length === 2
    && selectedMajorRecords.length === 3
    && records.length === 5
    ? roundScore(records.reduce((sum, item) => sum + item.result, 0) / 5)
    : null;
  return {
    records,
    average,
    allRecords,
    coreRecords,
    majorCandidates,
    selectedMajorSubjects: selectedMajorRecords.map((record) => record.learningArea),
    englishRecord: english,
    mathematicsRecord: mathematics,
    hasEnglish: Boolean(english),
    hasMathematics: Boolean(mathematics),
  };
}

export function parseSchoolRecords(sourceFields = {}, selectedMajorSubjects = []) {
  return getSchoolSubjectSelection(sourceFields, selectedMajorSubjects);
}

export function parseLearnerGrade(sourceFields = {}) {
  const highestQualification = String(sourceFields["Highest Qualification"] || "");
  const match = /^(?:grade[-\s]*)?(\d{1,2})$/i.exec(highestQualification.trim());
  const grade = match ? Number(match[1]) : null;
  return grade >= 1 && grade <= 12 ? grade : null;
}

export function buildOfferEligibilitySummary(sourceFields, sectionAggregates, requirement = {}, selectedMajorSubjects = []) {
  const school = getSchoolSubjectSelection(sourceFields, selectedMajorSubjects);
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

export function getOfferPreparationGaps({
  reviewApproved,
  assessmentPassed,
  programAvailable,
  eligibility,
  schoolSubjects,
  aidDecisionErrors = [],
}) {
  const gaps = [];
  if (!reviewApproved) gaps.push("approved application review");
  if (!assessmentPassed) gaps.push("finalized passing entrance assessment");
  if (!programAvailable) gaps.push("configured programme pricing");
  if (!eligibility.requirementAvailable) {
    gaps.push("published programme grade requirement or applicant grade");
  } else if (!eligibility.requirementMet) {
    gaps.push("programme grade eligibility");
  }
  if (!schoolSubjects.hasEnglish) gaps.push("English result");
  if (!schoolSubjects.hasMathematics) gaps.push("Mathematics / Maths Literacy result");
  if (schoolSubjects.selectedMajorSubjects.length !== 3) {
    gaps.push(schoolSubjects.majorCandidates.length < 3
      ? `three additional declared subjects (${schoolSubjects.majorCandidates.length} available)`
      : `three declared major subjects (${schoolSubjects.selectedMajorSubjects.length}/3 selected)`);
  }
  if (eligibility.schoolScore == null
    && schoolSubjects.hasEnglish
    && schoolSubjects.hasMathematics
    && schoolSubjects.selectedMajorSubjects.length === 3) {
    gaps.push("five selected school results");
  }
  if (eligibility.assessmentSections.length !== 3) {
    gaps.push(`three scored entrance-assessment sections (${eligibility.assessmentSections.length}/3 available)`);
  }
  if (eligibility.compositeScore == null
    && schoolSubjects.selectedMajorSubjects.length === 3
    && eligibility.assessmentSections.length === 3
    && eligibility.schoolScore != null
    && eligibility.assessmentScore != null) {
    gaps.push("composite score");
  }
  gaps.push(...aidDecisionErrors.map((error) => `financial aid: ${error}`));
  return gaps;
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
