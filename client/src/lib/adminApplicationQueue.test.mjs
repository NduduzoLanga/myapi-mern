import assert from "node:assert/strict";
import test from "node:test";
import {
  countApplicationQueueStages,
  filterApplicationQueue,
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
