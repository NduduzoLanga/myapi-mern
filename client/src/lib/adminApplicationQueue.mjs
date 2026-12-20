const ACTIVE_STAGES = ["screening", "affordability", "assessment", "review", "offer", "enrolled"];
const CLOSED_STAGES = new Set(["unsuccessful", "forfeited", "declined"]);

export function isClosedOutcome(application, stage = application?.workflowStage || "screening") {
  return CLOSED_STAGES.has(stage)
    || (stage === "offer" && String(application.status || "").toLowerCase().includes("declined"));
}

export function getClosedOutcomeLabel(application) {
  const stage = application?.workflowStage || "screening";
  if (stage === "unsuccessful") return "Unsuccessful";
  if (stage === "forfeited") return "Forfeited";
  if (stage === "offer" && String(application?.status || "").toLowerCase().includes("declined")) {
    return "Offer declined";
  }
  return "Closed";
}

function timestampIso(value) {
  const date = typeof value?.toDate === "function"
    ? value.toDate()
    : value instanceof Date
      ? value
      : value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : "";
}

export function getClosedOutcomeExportRows(applications, programs) {
  return sortApplicationQueue(applications.filter((application) => isClosedOutcome(application)))
    .map((application) => {
      const program = getProgrammeForApplication(application, programs);
      return {
        caseId: String(application.id || ""),
        programme: String(program?.name || application.programName || "Unlinked programme"),
        cohort: String(application.cohort || program?.cohort || ""),
        outcome: getClosedOutcomeLabel(application),
        lastUpdated: timestampIso(application.updatedAt),
      };
    });
}

function normalizeCatalogueValue(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[^\w\s]/g, " ")
    .toLowerCase()
    .replace(/\b(programmes?|faculty|pathway)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const FACULTY_ALIASES = {
  "integrated technology labs": "tech labs",
  "tech integrated": "tech labs",
  "tech integrated labs": "tech labs",
  "technology labs": "tech labs",
};

function normalizeFaculty(value) {
  const normalized = normalizeCatalogueValue(value);
  return FACULTY_ALIASES[normalized] || normalized;
}

export function getProgrammeForApplication(application, programs) {
  if (!application) return null;
  const programById = programs.find((program) => program.id === application.programId);
  if (programById) return programById;

  const applicationName = normalizeCatalogueValue(application.programName);
  if (!applicationName) return null;
  let matches = programs.filter((program) => normalizeCatalogueValue(program.name) === applicationName);
  if (application.faculty) {
    const applicantFaculty = normalizeFaculty(application.faculty);
    const facultyMatches = matches.filter((program) => (
      !program.faculty || normalizeFaculty(program.faculty) === applicantFaculty
    ));
    if (facultyMatches.length) matches = facultyMatches;
    else if (matches.some((program) => program.faculty)) return null;
  }
  return matches.length === 1 ? matches[0] : null;
}

function applicationMatchesProgram(application, program, programs) {
  return getProgrammeForApplication(application, programs)?.id === program.id;
}

function websiteFacultyMatches(program, faculty) {
  const portalFaculty = normalizeFaculty(program.faculty);
  return [faculty.id, faculty.label, faculty.shortLabel]
    .some((value) => {
      return normalizeFaculty(value) === portalFaculty;
    });
}

export function getWebsiteProgrammeRecord(program, websiteCatalogue, alternateProgramNames = []) {
  if (!program?.name || !Array.isArray(websiteCatalogue?.programs)) return null;
  const names = [program.name, ...alternateProgramNames]
    .map(normalizeCatalogueValue)
    .filter(Boolean);
  return websiteCatalogue.programs.find((websiteProgram) => (
    names.includes(normalizeCatalogueValue(websiteProgram.name))
      && (!program.faculty || websiteFacultyMatches(
        program,
        websiteCatalogue.faculties?.find((faculty) => faculty.id === websiteProgram.facultyId) || {},
      ))
  )) || null;
}

export function getProgrammeAvailability(program, websiteCatalogue) {
  if (["open", "closed", "waitlist"].includes(program?.availabilityOverride)) {
    return { status: program.availabilityOverride, source: "admin", closesAt: null };
  }
  const websiteProgram = getWebsiteProgrammeRecord(program, websiteCatalogue);
  if (websiteProgram) {
    return {
      status: websiteProgram.status,
      source: "website",
      closesAt: websiteProgram.closesAt || null,
    };
  }
  return {
    status: program?.acceptingApplications === true ? "open" : "closed",
    source: "portal",
    closesAt: null,
  };
}

export function isProgrammeAcceptingApplications(program, websiteCatalogue) {
  return getProgrammeAvailability(program, websiteCatalogue).status === "open";
}

export function isUnassignedApplication(application, programs) {
  return !programs.some((program) => applicationMatchesProgram(application, program, programs));
}

export function filterApplicationQueue(applications, programs, programFilter, stageFilter) {
  return applications.filter((application) => {
    const stage = application.workflowStage || "screening";
    const matchesStage = stageFilter === "all"
      || (stageFilter === "closed" ? isClosedOutcome(application, stage) : stage === stageFilter && !isClosedOutcome(application, stage));
    if (!matchesStage) return false;
    if (programFilter === "all") return true;
    if (programFilter === "unassigned") return isUnassignedApplication(application, programs);
    const program = programs.find((item) => item.id === programFilter);
    return Boolean(program && applicationMatchesProgram(application, program, programs));
  });
}

function nameField(sourceFields, fieldNames) {
  const normalizedNames = new Set(fieldNames);
  const entry = Object.entries(sourceFields || {}).find(([key]) => (
    normalizedNames.has(String(key).toLowerCase().replace(/[^a-z0-9]/g, ""))
  ));
  return String(entry?.[1] || "").trim();
}

export function getApplicantNameParts(application) {
  const sourceFields = application?.sourceFields || {};
  const firstName = String(
    application?.firstName
      || nameField(sourceFields, ["firstname", "givenname", "forename"]),
  ).trim();
  const surname = String(
    application?.surname
      || nameField(sourceFields, ["surname", "lastname", "familyname"]),
  ).trim();
  if (firstName && surname) return { firstName, surname };

  const fullName = String(application?.applicantName || "").trim();
  if (fullName.includes(",")) {
    const [parsedSurname, ...givenNames] = fullName.split(",");
    return {
      firstName: firstName || givenNames.join(",").trim(),
      surname: surname || parsedSurname.trim(),
    };
  }
  const nameParts = fullName.split(/\s+/).filter(Boolean);
  return {
    firstName: firstName || nameParts.slice(0, -1).join(" ") || nameParts[0] || "",
    surname: surname || (nameParts.length > 1 ? nameParts[nameParts.length - 1] : ""),
  };
}

export function sortApplicationQueue(applications) {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return [...applications].sort((left, right) => {
    const idOrder = collator.compare(String(left.id || ""), String(right.id || ""));
    if (idOrder) return idOrder;
    const leftName = getApplicantNameParts(left);
    const rightName = getApplicantNameParts(right);
    return collator.compare(leftName.surname, rightName.surname)
      || collator.compare(leftName.firstName, rightName.firstName);
  });
}

export function countApplicationQueueStages(applications) {
  const counts = { all: applications.length, closed: 0 };
  ACTIVE_STAGES.forEach((stage) => { counts[stage] = 0; });
  applications.forEach((application) => {
    const stage = application.workflowStage || "screening";
    if (isClosedOutcome(application, stage)) counts.closed += 1;
    else if (Object.hasOwn(counts, stage)) counts[stage] += 1;
  });
  return counts;
}
