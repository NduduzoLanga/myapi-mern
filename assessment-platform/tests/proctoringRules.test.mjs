import test from "node:test";
import assert from "node:assert/strict";
import {
  createDetectionState,
  observeProctorFrame,
  PROCTOR_ALERT_THRESHOLD,
} from "../src/proctoringRules.js";

test("requires sustained detection before raising an alert and rearms after it clears", () => {
  let state = createDetectionState();
  assert.deepEqual(observeProctorFrame(state, { personCount: 2, phoneDetected: false }).alerts, []);
  for (let frame = 0; frame < 2; frame += 1) {
    const result = observeProctorFrame(state, { personCount: 2, phoneDetected: false });
    state = result.state;
    assert.deepEqual(result.alerts, []);
  }
  let result = observeProctorFrame(state, { personCount: 2, phoneDetected: false });
  state = result.state;
  assert.deepEqual(result.alerts, ["multiple-people"]);
  result = observeProctorFrame(state, { personCount: 2, phoneDetected: false });
  state = result.state;
  assert.deepEqual(result.alerts, []);
  state = observeProctorFrame(state, { personCount: 1, phoneDetected: false }).state;
  assert.deepEqual(observeProctorFrame(state, { personCount: 2, phoneDetected: false }).alerts, []);
});

test("requires sustained phone/no-person signals and emits only one alert per occurrence", () => {
  let state = createDetectionState();
  for (let frame = 0; frame < 2; frame += 1) {
    const result = observeProctorFrame(state, { personCount: 0, phoneDetected: true });
    state = result.state;
    assert.deepEqual(result.alerts, []);
  }
  let result = observeProctorFrame(state, { personCount: 0, phoneDetected: true });
  state = result.state;
  assert.deepEqual(result.alerts, ["phone-detected"]);
  for (let frame = 0; frame < 2; frame += 1) {
    result = observeProctorFrame(state, { personCount: 0, phoneDetected: true });
    state = result.state;
    assert.deepEqual(result.alerts, []);
  }
  result = observeProctorFrame(state, { personCount: 0, phoneDetected: true });
  state = result.state;
  assert.deepEqual(result.alerts, ["candidate-not-visible"]);
  result = observeProctorFrame(state, { personCount: 0, phoneDetected: true });
  assert.deepEqual(result.alerts, []);
});

test("keeps the human-review threshold bounded", () => {
  assert.equal(PROCTOR_ALERT_THRESHOLD, 3);
});
