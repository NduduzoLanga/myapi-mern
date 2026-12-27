import assert from "node:assert/strict";
import test from "node:test";
import {
  bundleApplicationCases,
  countApplicationQueueStages,
  filterApplicationQueue,
  getClosedOutcomeExportRows,
  getClosedOutcomeLabel,
  getProgrammeForApplication,
  getProgrammeAvailability,
  getApplicantNameParts,
  getWebsiteProgrammeRecord,
  isProgrammeAcceptingApplications,
  isUnassignedApplication,
  sortApplicationQueue,
} from "./adminApplicationQueue.mjs";

const programs = [
  { id: "api-core", name: "API Core", acceptingApplications: true },
  { id: "tech-labs", name: "Technology Labs", acceptingApplications: false },
];

const applications = [
  { id: "one", programId: "api-core", programName: "API Core", workflowStage: "screening" },
  { id: "two", programId: "api-core", programName: "API Core", workflowStage: "assessment" },
  { id: "three", programId: "tech-labs", programName: "Technology Labs", workflowStage: "unsuccessful" },
  { id: "four", programName: "API Core" },
  { id: "five", programId: "api-core", programName: "API Core", workflowStage: "offer", status: "Offer declined" },
];

test("filters a programme queue by configured record and stage, including legacy names", () => {
  assert.deepEqual(
    filterApplicationQueue(applications, programs, "api-core", "screening").map((item) => item.id),
    ["one", "four"],
  );
  assert.deepEqual(
    filterApplicationQueue(applications, programs, "api-core", "assessment").map((item) => item.id),
    ["two"],
  );
  assert.deepEqual(
    filterApplicationQueue(applications, programs, "all", "closed").map((item) => item.id),
    ["three", "five"],
  );
});

test("counts closed outcomes and treats an omitted workflow stage as screening", () => {
  assert.deepEqual(countApplicationQueueStages(applications), {
    all: 5,
    closed: 2,
    screening: 2,
    affordability: 0,
    assessment: 1,
    review: 0,
    offer: 0,
    enrolled: 0,
  });
});

test("exports only minimal fields from closed outcomes and labels each disposition", () => {
  const rows = getClosedOutcomeExportRows([
    {
      id: "case-declined",
      workflowStage: "offer",
      status: "Offer declined",
      applicantName: "Private Applicant",
      applicantEmail: "private@example.test",
      updatedAt: "2026-03-15T12:00:00.000Z",
      programId: "api-core",
      cohort: "2026",
    },
    { id: "case-forfeited", workflowStage: "forfeited" },
    { id: "case-unsuccessful", workflowStage: "unsuccessful" },
    { id: "case-open", workflowStage: "assessment" },
  ], programs);

  assert.deepEqual(rows.map((row) => row.outcome), ["Offer declined", "Forfeited", "Unsuccessful"]);
  assert.deepEqual(Object.keys(rows[0]), ["caseId", "programme", "cohort", "outcome", "lastUpdated"]);
  assert.equal(rows[0].programme, "API Core");
  assert.equal(rows[0].lastUpdated, "2026-03-15T12:00:00.000Z");
  assert.equal(JSON.stringify(rows).includes("Private Applicant"), false);
  assert.equal(JSON.stringify(rows).includes("private@example.test"), false);
  assert.equal(getClosedOutcomeLabel({ workflowStage: "other" }), "Closed");
});

test("detects unassigned applications and uses the catalogue's boolean availability", () => {
  assert.equal(isUnassignedApplication({ id: "orphan", programName: "Unknown" }, programs), true);
  assert.equal(isUnassignedApplication(applications[3], programs), false);
  assert.equal(isProgrammeAcceptingApplications(programs[0]), true);
  assert.equal(isProgrammeAcceptingApplications({ acceptingApplications: "true" }), false);
});

test("resolves legacy programme links by normalized name and faculty", () => {
  const configuredPrograms = [
    { id: "tech-group-a", name: "Group A - Foundations", faculty: "Tech Integrated Labs", programCost: 12500 },
    { id: "other-group-a", name: "Group A: Foundations", faculty: "API Core" },
  ];
  const application = {
    programName: "Group A · Foundations",
    faculty: "Integrated Technology Labs",
  };

  assert.equal(getProgrammeForApplication(application, configuredPrograms)?.id, "tech-group-a");
  assert.equal(isUnassignedApplication(application, configuredPrograms), false);
  assert.deepEqual(filterApplicationQueue(
    [{ ...application, id: "legacy", workflowStage: "affordability" }],
    configuredPrograms,
    "tech-group-a",
    "affordability",
  ).map((item) => item.id), ["legacy"]);
  assert.equal(getProgrammeForApplication(
    { programName: "Group A · Foundations" },
    configuredPrograms,
  ), null);
});

test("sorts the queue by application ID and derives names from source fields or full name", () => {
  const queue = [
    { id: "app-12", applicantName: "Ada Lovelace" },
    { id: "app-2", sourceFields: { "First Name": "Grace", Surname: "Hopper" } },
    { id: "app-1", applicantName: "Hopper, Grace" },
  ];

  assert.deepEqual(sortApplicationQueue(queue).map((item) => item.id), ["app-1", "app-2", "app-12"]);
  assert.deepEqual(getApplicantNameParts(queue[0]), { firstName: "Ada", surname: "Lovelace" });
  assert.deepEqual(getApplicantNameParts(queue[1]), { firstName: "Grace", surname: "Hopper" });
  assert.deepEqual(getApplicantNameParts(queue[2]), { firstName: "Grace", surname: "Hopper" });
});

test("bundles linked programme choices before offers and splits them at offer stage", () => {
  const linkedChoices = [
    {
      id: "choice-api",
      applicationGroupId: "group-1",
      relatedApplicationIds: ["choice-labs", "choice-api"],
      applicantEmail: "learner@example.test",
      programName: "API Core",
      programChoices: ["API Core", "Technology Labs"],
      workflowStage: "review",
    },
    {
      id: "choice-labs",
      applicationGroupId: "group-1",
      relatedApplicationIds: ["choice-labs", "choice-api"],
      applicantEmail: "learner@example.test",
      programName: "Technology Labs",
      programChoices: ["API Core", "Technology Labs"],
      workflowStage: "review",
    },
  ];

  const bundled = bundleApplicationCases(linkedChoices, linkedChoices, "choice-labs");
  assert.equal(bundled.length, 1);
  assert.equal(bundled[0].id, "choice-labs");
  assert.deepEqual(bundled[0].bundleApplicationIds, ["choice-api", "choice-labs"]);
  assert.deepEqual(bundled[0].bundleProgrammeNames, ["API Core", "Technology Labs"]);
  assert.deepEqual(
    bundled[0].bundleProgrammeChoices.map(({ preferenceOrder, programName }) => [preferenceOrder, programName]),
    [[1, "API Core"], [2, "Technology Labs"]],
  );
  const stageFiltered = bundleApplicationCases([linkedChoices[0]], linkedChoices);
  assert.equal(stageFiltered.length, 1);
  assert.deepEqual(stageFiltered[0].bundleProgrammeNames, ["API Core", "Technology Labs"]);
  const outOfStep = bundleApplicationCases(
    linkedChoices.map((choice) => ({
      ...choice,
      workflowStage: choice.id === "choice-api" ? "screening" : "review",
    })),
    linkedChoices.map((choice) => ({
      ...choice,
      workflowStage: choice.id === "choice-api" ? "screening" : "review",
    })),
  );
  assert.equal(outOfStep[0].id, "choice-labs");
  assert.equal(outOfStep[0].workflowStage, "review");

  const offers = linkedChoices.map((choice) => ({ ...choice, workflowStage: "offer" }));
  assert.deepEqual(bundleApplicationCases(offers, offers).map((choice) => choice.id), ["choice-api", "choice-labs"]);
});

test("uses website status and deadlines for matching programmes unless an admin override exists", () => {
  const websiteCatalogue = {
    faculties: [
      { id: "api-core", label: "API Core Programs", shortLabel: "API Core" },
      { id: "tech-labs", label: "Integrated Technology Labs", shortLabel: "Tech Labs" },
    ],
    programs: [
      { name: "Computer Basics & Navigation", facultyId: "api-core", status: "open", closesAt: "2027-01-10T23:59:59+02:00" },
      { name: "Group A · Foundations", facultyId: "tech-labs", status: "waitlist", closesAt: "2027-01-10T23:59:59+02:00" },
    ],
  };
  const apiCore = { name: "Computer Basics & Navigation", faculty: "API Core Faculty", acceptingApplications: false };
  const techLabs = { name: "Group A - Foundations", faculty: "Tech Integrated Labs", acceptingApplications: true };

  assert.equal(getWebsiteProgrammeRecord(apiCore, websiteCatalogue).status, "open");
  assert.equal(getProgrammeAvailability(apiCore, websiteCatalogue).source, "website");
  assert.equal(isProgrammeAcceptingApplications(techLabs, websiteCatalogue), false);
  assert.equal(isProgrammeAcceptingApplications({ ...apiCore, availabilityOverride: "closed" }, websiteCatalogue), false);
  assert.equal(isProgrammeAcceptingApplications({ ...apiCore, availabilityOverride: "open" }, websiteCatalogue), true);
});

test("resolves a website cohort requirement through the applicant's submitted programme name", () => {
  const websiteCatalogue = {
    faculties: [
      { id: "tech-labs", label: "Integrated Technology Labs", shortLabel: "Tech Labs", minimumGrade: 5 },
    ],
    programs: [
      { name: "Group A · Foundations", facultyId: "tech-labs", grade: 5, maxGrade: 11 },
    ],
  };
  const portalProgram = { name: "Group A", faculty: "Tech Integrated Labs" };

  assert.equal(getWebsiteProgrammeRecord(
    portalProgram,
    websiteCatalogue,
    ["Group A · Foundations"],
  ).grade, 5);
  assert.equal(getWebsiteProgrammeRecord(
    portalProgram,
    websiteCatalogue,
    ["Group A · Foundations"],
  ).maxGrade, 11);
});
