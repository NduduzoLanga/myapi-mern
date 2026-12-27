export const REGISTRATION_PATHWAY_STEPS = Object.freeze([
  { id: "foundation", label: "Foundation / gateway programme" },
  { id: "mainSpecialization", label: "Main specialization" },
  { id: "specializationFoundation", label: "Foundations in specialization" },
]);

export function isRegistrationPathwayReady(pathway) {
  return REGISTRATION_PATHWAY_STEPS.every(({ id }) => (
    ["confirmed", "not-required"].includes(pathway?.[id]?.status)
  ));
}

export function hasRegistrationFeatureAccess(application, feature) {
  const field = feature === "lms" ? "lmsAccessEnabled" : "rewardsCenterEnabled";
  return application?.workflowStage === "enrolled"
    && isRegistrationPathwayReady(application.registrationPathway)
    && application[field] === true;
}
