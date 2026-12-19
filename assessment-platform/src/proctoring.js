import * as cocoSsd from "@tensorflow-models/coco-ssd";
import * as tf from "@tensorflow/tfjs";
import {
  createDetectionState,
  observeProctorFrame,
} from "./proctoringRules.js";

let modelsPromise;

async function loadModels() {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      await tf.ready();
      const objectModel = await cocoSsd.load({ base: "lite_mobilenet_v2" });
      return { objectModel };
    })().catch((error) => {
      modelsPromise = null;
      throw new Error(`The on-device proctoring models could not load: ${error.message}`);
    });
  }
  return modelsPromise;
}

export async function prepareProctoring() {
  await loadModels();
}

export async function startProctoring({ cameraStream, screenStream, onAlert, onFailure, onStatus }) {
  const { faceModel, objectModel } = await loadModels();
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = cameraStream;
  await video.play();

  let stopped = false;
  let analyzing = false;
  let state = createDetectionState();
  const stop = () => {
    stopped = true;
    video.pause();
    video.srcObject = null;
  };
  const stopOnTrackEnd = () => {
    if (!stopped) onFailure("A required camera, microphone, or screen-sharing permission ended. The assessment is paused; contact admissions.");
  };
  const tracks = [...cameraStream.getTracks(), ...screenStream.getTracks()];
  tracks.forEach((track) => track.addEventListener("ended", stopOnTrackEnd, { once: true }));

  const inspectFrame = async () => {
    if (stopped || analyzing || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    analyzing = true;
    try {
      const objects = await objectModel.detect(video);
      const personCount = objects.filter((object) => (
        object.class === "person" && object.score >= 0.5
      )).length;
      const phoneDetected = objects.some((object) => (
        object.class === "cell phone" && object.score >= 0.7
      ));
      const result = observeProctorFrame(state, {
        personCount,
        phoneDetected,
      });
      state = result.state;
      for (const signal of result.alerts) {
        onStatus(`On-device proctoring recorded a ${signal.replaceAll("-", " ")} signal. Admissions will review the context; this is not an automatic finding.`);
        const response = await onAlert({ signal });
        if (response?.terminated) {
          stop();
          return;
        }
      }
    } catch (error) {
      if (!stopped) onFailure(error.message || "On-device proctoring could not analyze the current camera frame.");
    } finally {
      analyzing = false;
    }
  };

  const intervalId = window.setInterval(inspectFrame, 2000);
  return () => {
    window.clearInterval(intervalId);
    stop();
    tracks.forEach((track) => track.removeEventListener("ended", stopOnTrackEnd));
  };
}
