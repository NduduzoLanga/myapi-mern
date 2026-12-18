export function getPrimaryChoiceApplicationId(
  application,
  linkedApplications = [],
  assessmentOwnerApplicationId = "",
  fallbackApplicationId = "",
) {
  const group = [application, ...linkedApplications].filter(Boolean);
  const applicantUid = application?.applicantUid;
  const canUseMember = (member) => !applicantUid || member.applicantUid === applicantUid;
  const owner = group.find((member) => member.id === assessmentOwnerApplicationId && canUseMember(member));
  if (owner) return owner.id;

  const fallback = group.find((member) => member.id === fallbackApplicationId && canUseMember(member));
  return fallback?.id || application?.id || "";
}
