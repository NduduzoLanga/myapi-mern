export function getApplicationJourneyStage(application = {}, stageOrder = []) {
  const workflowStage = application.workflowStage;
  if (stageOrder.includes(workflowStage)) return workflowStage;
  const status = String(application.status || "").toLowerCase();
  if (["selected", "waitlisted", "rejected"].includes(application.offerDecision)
    || workflowStage === "forfeited"
    || (workflowStage === "unsuccessful" && status.includes("offer"))) {
    return stageOrder.includes("offer") ? "offer" : stageOrder[stageOrder.length - 1] || "";
  }
  if (stageOrder.includes(application.lastActiveStage)) return application.lastActiveStage;
  return stageOrder.includes("screening") ? "screening" : stageOrder[0] || "";
}

export function groupOfferStageChoices(applications, stageOrder, preferredId = "") {
  const seen = new Set();
  const journeys = [];
  const offerStageIndex = stageOrder.indexOf("offer");
  const linkedChoicesFor = (application) => applications.filter((candidate) => (
    application.applicationGroupId
    && candidate.id !== application.id
    && candidate.applicationGroupId === application.applicationGroupId
    && String(candidate.applicantEmail || "").trim().toLowerCase()
      === String(application.applicantEmail || "").trim().toLowerCase()
    && Array.isArray(application.relatedApplicationIds)
    && application.relatedApplicationIds.includes(candidate.id)
    && Array.isArray(candidate.relatedApplicationIds)
    && candidate.relatedApplicationIds.includes(application.id)
  ));

  for (const application of applications) {
    if (seen.has(application.id)) continue;
    const choices = [application, ...linkedChoicesFor(application)];
    const choicesAtOffer = choices.length > 1 && choices.every((choice) => (
      stageOrder.indexOf(getApplicationJourneyStage(choice, stageOrder)) >= offerStageIndex
    ));

    if (!choicesAtOffer) {
      seen.add(application.id);
      journeys.push({ application, additionalChoices: [] });
      continue;
    }

    const representative = choices.find((choice) => choice.id === preferredId)
      || [...choices].sort((left, right) => {
        const rankDifference = stageOrder.indexOf(getApplicationJourneyStage(right, stageOrder))
          - stageOrder.indexOf(getApplicationJourneyStage(left, stageOrder));
        if (rankDifference) return rankDifference;
        const leftIsActive = stageOrder.includes(left.workflowStage);
        const rightIsActive = stageOrder.includes(right.workflowStage);
        if (leftIsActive !== rightIsActive) return rightIsActive ? 1 : -1;
        return String(left.id).localeCompare(String(right.id));
      })[0];

    choices.forEach((choice) => seen.add(choice.id));
    journeys.push({
      application: representative,
      additionalChoices: choices.filter((choice) => choice.id !== representative.id),
    });
  }

  return journeys;
}
