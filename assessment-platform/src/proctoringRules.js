export const PROCTOR_ALERT_THRESHOLD = 3;
export const MAX_SESSION_SNAPSHOTS = 10;

export function createDetectionState() {
  return {
    missingPersonFrames: 0,
    multiplePersonFrames: 0,
    phoneFrames: 0,
    missingPersonActive: false,
    multiplePersonActive: false,
    phoneActive: false,
  };
}

export function observeProctorFrame(state, { faceCount, phoneDetected }) {
  const next = { ...state };
  const alerts = [];

  if (faceCount === 0) {
    next.missingPersonFrames += 1;
    if (next.missingPersonFrames >= 6 && !next.missingPersonActive) {
      next.missingPersonActive = true;
      alerts.push("candidate-not-visible");
    }
  } else {
    next.missingPersonFrames = 0;
    next.missingPersonActive = false;
  }

  if (faceCount > 1) {
    next.multiplePersonFrames += 1;
    if (next.multiplePersonFrames >= 3 && !next.multiplePersonActive) {
      next.multiplePersonActive = true;
      alerts.push("multiple-people");
    }
  } else {
    next.multiplePersonFrames = 0;
    next.multiplePersonActive = false;
  }

  if (phoneDetected) {
    next.phoneFrames += 1;
    if (next.phoneFrames >= 3 && !next.phoneActive) {
      next.phoneActive = true;
      alerts.push("phone-detected");
    }
  } else {
    next.phoneFrames = 0;
    next.phoneActive = false;
  }

  return { state: next, alerts };
}
