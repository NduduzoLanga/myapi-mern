export function resolveAssessmentReviewApplicationId({
  selectedSessionId,
  sessionDetail,
  selectedApplication,
  focusedApplication,
  application,
  navigationTarget,
}) {
  const detailApplicationId = selectedSessionId && sessionDetail?.id === selectedSessionId
    ? sessionDetail.applicationId
    : "";

  return detailApplicationId
    || selectedApplication?.id
    || focusedApplication?.id
    || application?.id
    || navigationTarget?.applicationId
    || "";
}
