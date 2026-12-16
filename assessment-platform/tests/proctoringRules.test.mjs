import test from "node:test";
import assert from "node:assert/strict";
import {
  createDetectionState,
  MAX_SESSION_SNAPSHOTS,
  observeProctorFrame,
  PROCTOR_ALERT_THRESHOLD,
} from "../src/proctoringRules.js";

test("requires sustained detection before raising an alert and rearms after it clears", () => {
  let state = createDetectionState();
  assert.deepEqual(observeProctorFrame(state, { faceCount: 2, phoneDetected: false }).alerts, []);
  for (let frame = 0; frame < 2; frame += 1) {
    const result = observeProctorFrame(state, { faceCount: 2, phoneDetected: false });
    state = result.state;
    assert.deepEqual(result.alerts, []);
  }
  let result = observeProctorFrame(state, { faceCount: 2, phoneDetected: false });
  state = result.state;
  assert.deepEqual(result.alerts, ["multiple-people"]);
  result = observeProctorFrame(state, { faceCount: 2, phoneDetected: false });
  state = result.state;
  assert.deepEqual(result.alerts, []);
  state = observeProctorFrame(state, { faceCount: 1, phoneDetected: false }).state;
  assert.deepEqual(observeProctorFrame(state, { faceCount: 2, phoneDetected: false }).alerts, []);
});

test("requires sustained phone/no-person signals and emits only one alert per occurrence", () => {
  let state = createDetectionState();
  for (let frame = 0; frame < 2; frame += 1) {
    const result = observeProctorFrame(state, { faceCount: 0, phoneDetected: true });
    state = result.state;
    assert.deepEqual(result.alerts, []);
  }
  let result = observeProctorFrame(state, { faceCount: 0, phoneDetected: true });
  state = result.state;
  assert.deepEqual(result.alerts, ["phone-detected"]);
  for (let frame = 0; frame < 2; frame += 1) {
    result = observeProctorFrame(state, { faceCount: 0, phoneDetected: true });
    state = result.state;
    assert.deepEqual(result.alerts, []);
  }
  result = observeProctorFrame(state, { faceCount: 0, phoneDetected: true });
  state = result.state;
  assert.deepEqual(result.alerts, ["candidate-not-visible"]);
  result = observeProctorFrame(state, { faceCount: 0, phoneDetected: true });
  assert.deepEqual(result.alerts, []);
});

test("keeps the session threshold and screenshot cap bounded", () => {
  assert.equal(PROCTOR_ALERT_THRESHOLD, 3);
  assert.equal(MAX_SESSION_SNAPSHOTS, 10);
});
