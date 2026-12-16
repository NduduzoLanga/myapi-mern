import * as blazeface from "@tensorflow-models/blazeface";
import * as cocoSsd from "@tensorflow-models/coco-ssd";
import * as tf from "@tensorflow/tfjs";
import {
  createDetectionState,
  MAX_SESSION_SNAPSHOTS,
  observeProctorFrame,
} from "./proctoringRules.js";

let modelsPromise;

async function loadModels() {
  if (!modelsPromise) {
    modelsPromise = (async () => {
      await tf.ready();
      const [faceModel, objectModel] = await Promise.all([
        blazeface.load({ maxFaces: 5 }),
        cocoSsd.load({ base: "mobilenet_v2" }),
      ]);
      return { faceModel, objectModel };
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

function currentFrame(video) {
  if (!video.videoWidth || !video.videoHeight) return "";
  const scale = Math.min(1, 480 / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("The assessment could not prepare a proctoring evidence image.");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.55);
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
  let snapshotCount = 0;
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
      const [faces, objects] = await Promise.all([
        faceModel.estimateFaces(video, false),
        objectModel.detect(video),
      ]);
      const phoneDetected = objects.some((object) => (
        object.class === "cell phone" && object.score >= 0.7
      ));
      const result = observeProctorFrame(state, {
        faceCount: faces.length,
        phoneDetected,
      });
      state = result.state;
      for (const signal of result.alerts) {
        onStatus(`On-device proctoring recorded a ${signal.replaceAll("-", " ")} signal. Admissions will review the context; this is not an automatic finding.`);
        const screenshot = snapshotCount < MAX_SESSION_SNAPSHOTS ? currentFrame(video) : "";
        if (screenshot) snapshotCount += 1;
        const response = await onAlert({ signal, screenshot });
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
