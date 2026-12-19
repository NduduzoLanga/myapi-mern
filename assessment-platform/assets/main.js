import "./chunks/chunk-ZX4GFXSY.js";

// src/config.js
var ASSESSMENT_API = "https://azania-paragon.vercel.app/api/admissions/assessment-sessions";
var PRIVACY_NOTICE = "Before the assessment starts, you must grant camera, microphone, and screen-sharing access. Camera and screen video are processed locally by on-device AI; no screenshots or continuous audio/video are recorded or uploaded. Detector alert types and timestamps are sent to admissions for human review, and the report's AI-generated summary uses those event descriptions only. Three qualifying alerts end the attempt and require human review; this is not an automatic fail. De-identified written answers may separately be sent to Gemini for advisory scoring, which staff must review.";
var PRIVACY_CONSENT = "I understand that camera, microphone, and screen-sharing access are required; video is analyzed on this device and no screenshots or continuous audio/video are recorded or uploaded. Detector alert types and timestamps are sent to admissions for human review, not proof of misconduct. Three qualifying alerts end the attempt for human review, not automatic failure. I also consent to de-identified written responses being processed by Gemini for suggested scores that staff must review.";

// src/main.js
var app = document.querySelector("#app");
var params = new URLSearchParams(location.search);
var reference = (params.get("ref") || "").trim().toUpperCase();
var candidateApplicationId = "";
var candidateDetails = null;
var exam = null;
var timerHandle = null;
var saveHandle = null;
var answers = {};
var expiredAt = 0;
var saving = false;
var submitting = false;
var attemptToken = "";
var attemptStorageWarning = "";
var navigationVersion = 1;
var currentQuestion = 1;
var sectionIntroPending = false;
var cameraStream = null;
var screenStream = null;
var proctoringStop = null;
var proctoringModelsReady = false;
var proctoringModulePromise = null;
function loadProctoringModule() {
  if (!proctoringModulePromise) {
    proctoringModulePromise = import("./chunks/proctoring-2O2HNEZI.js").catch((error) => {
      proctoringModulePromise = null;
      throw error;
    });
  }
  return proctoringModulePromise;
}
async function prepareProctoring() {
  const proctoring = await loadProctoringModule();
  await proctoring.prepareProctoring();
}
async function startProctoring(options) {
  const proctoring = await loadProctoringModule();
  return proctoring.startProctoring(options);
}
function attemptStorageKey() {
  return `azania-assessment-attempt:${reference}`;
}
function loadAttemptToken() {
  try {
    return sessionStorage.getItem(attemptStorageKey()) || "";
  } catch (error) {
    console.error("Could not read the assessment resume token from this browser session.", error);
    attemptStorageWarning = "This browser cannot store a private resume token. Keep this tab open until you submit, or contact admissions if you lose access.";
    return "";
  }
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}
async function request(action, payload = {}) {
  const response = await fetch(ASSESSMENT_API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action,
      reference,
      ...candidateApplicationId ? { applicationId: candidateApplicationId } : {},
      ...attemptToken ? { attemptToken } : {},
      ...payload
    })
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The assessment service returned an unreadable response. Contact admissions.");
  }
  if (!response.ok) throw new Error(result.error || "The assessment request could not be completed.");
  return result;
}
function renderError(message) {
  app.innerHTML = `
    <section class="card message-card" role="alert">
      <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
      <p class="eyebrow">ASSESSMENT ACCESS</p>
      <h1>We could not open this assessment</h1>
      <p>${escapeHtml(message)}</p>
      <p class="muted">Open the unique access link from your appointment email or contact admissions for help.</p>
    </section>`;
}
function renderApplicationIdEntry(message = "") {
  app.innerHTML = `
    <section class="card message-card">
      <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
      <p class="eyebrow">AZANIA PARAGON INSTITUTE</p>
      <h1>Confirm your application</h1>
      <p class="muted">Enter the Application ID shown in your admissions portal. We will confirm the appointment details before you continue.</p>
      ${message ? `<p class="storage-warning" role="alert">${escapeHtml(message)}</p>` : ""}
      <form id="application-form">
        <label class="reference-entry-label" for="application-input">Application ID</label>
        <input id="application-input" name="applicationId" type="text" inputmode="text" maxlength="128" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Application ID" required />
        <button class="button primary" type="submit">Confirm application</button>
      </form>
    </section>`;
  document.querySelector("#application-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const entered = document.querySelector("#application-input").value.trim();
    if (!entered || entered.length > 128) {
      renderApplicationIdEntry("Enter the Application ID shown in your portal.");
      return;
    }
    const button = document.querySelector("#application-form button");
    button.disabled = true;
    button.textContent = "Verifying securely\u2026";
    try {
      const result = await request("verify", { applicationId: entered });
      candidateApplicationId = entered;
      candidateDetails = result.candidate;
      renderCandidateConfirmation();
    } catch (error) {
      renderApplicationIdEntry(error.message);
    }
  });
}
function renderCandidateConfirmation() {
  app.innerHTML = `
    <section class="card message-card">
      <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
      <p class="eyebrow">AZANIA PARAGON INSTITUTE</p>
      <h1>Confirm your details</h1>
      <p class="muted">Check that these details match you and your appointment before continuing.</p>
      <dl class="ticket-grid">
        <div><dt>Candidate</dt><dd>${escapeHtml(candidateDetails.name)}</dd></div>
        <div><dt>Application ID</dt><dd>${escapeHtml(candidateDetails.applicationId)}</dd></div>
        <div><dt>Programme</dt><dd>${escapeHtml(candidateDetails.programme)}</dd></div>
        <div><dt>Email on application</dt><dd>${escapeHtml(candidateDetails.email || "Not recorded")}</dd></div>
        <div><dt>Date</dt><dd>${escapeHtml(candidateDetails.date)}</dd></div>
        <div><dt>Time</dt><dd>${escapeHtml(candidateDetails.time)}</dd></div>
        <div class="wide"><dt>Venue / session details</dt><dd>${escapeHtml(candidateDetails.venue)}</dd></div>
      </dl>
      <label class="consent"><input id="details-confirmed" type="checkbox" /> <span>These details are mine and match my appointment.</span></label>
      <button class="button primary" id="continue-button" disabled>Continue to setup instructions</button>
    </section>`;
  const checkbox = document.querySelector("#details-confirmed");
  const button = document.querySelector("#continue-button");
  checkbox.addEventListener("change", () => {
    button.disabled = !checkbox.checked;
  });
  button.addEventListener("click", () => renderInstructions());
}
function renderInstructions(isResuming = false) {
  const appointmentTiming = [candidateDetails?.date, candidateDetails?.time].filter(Boolean).join(" at ");
  const timerMessage = isResuming ? "Your original timer continues while you restore the required permissions." : "The 90-minute timer starts only after you select Begin test.";
  app.innerHTML = `
    <section class="card assessment-landing-card">
      <div class="assessment-landing-heading">
        <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
        <div><p class="eyebrow">AZANIA PARAGON INSTITUTE</p><span class="landing-status"><i></i> ${isResuming ? "Assessment in progress" : "Appointment confirmed"}</span></div>
      </div>
      <p class="eyebrow">ASSESSMENT SETUP</p>
      <h1>${isResuming ? "Reconnect to your assessment" : "Prepare your workspace"}</h1>
      <p class="muted">${appointmentTiming ? `Your appointment is confirmed for ${escapeHtml(appointmentTiming)}. ` : ""}${timerMessage}</p>
      <div class="assessment-readiness-cards">
        <article><span>01</span><strong>One question at a time</strong><small>Move forward when you are ready; previous questions lock.</small></article>
        <article><span>02</span><strong>90-minute session</strong><small>${isResuming ? "Your original timer continues while you reconnect." : "Your timer starts when you begin the test."}</small></article>
        <article><span>03</span><strong>On-device proctoring</strong><small>AI checks for multiple people, missing candidate, and phones.</small></article>
      </div>
      <ul class="instructions">
        <li>Use a charged device and a stable internet connection. Keep the assessment tab open.</li>
        <li>Choose a quiet space where you can work without interruption for 90 minutes.</li>
        <li>Read the introduction before each section and review one question and its assets per screen. You cannot return to a previous question after continuing.</li>
        <li>Your responses save automatically. Answer the current question before moving forward.</li>
        <li>Submit when finished. At the deadline, responses are locked and submitted for admissions review.</li>
        <li>Three qualifying AI alerts, or loss of required permissions, ends the attempt for human review; it is not an automatic fail.</li>
        <li>Your result is not displayed here; admissions will communicate the outcome through your portal.</li>
      </ul>
      <div class="privacy"><strong>Privacy and session monitoring</strong><p>${escapeHtml(PRIVACY_NOTICE)}</p></div>
      ${attemptStorageWarning ? `<p class="storage-warning" role="status">${escapeHtml(attemptStorageWarning)}</p>` : ""}
      <label class="consent"><input id="privacy-consent" type="checkbox" /> <span>${escapeHtml(PRIVACY_CONSENT)}</span></label>
      <section class="proctoring-setup" aria-labelledby="proctoring-heading">
        <h2 id="proctoring-heading">Set up required permissions</h2>
        <p id="proctoring-status" class="muted" role="status">Grant camera and microphone access, then share your entire screen. Begin test stays locked until checks are ready.</p>
        <div class="proctoring-preview">
          <video id="camera-preview" autoplay muted playsinline aria-label="Local camera preview"></video>
          <div class="proctoring-access-status">
            <span id="camera-access-status">Camera and microphone: not granted</span>
            <span id="screen-access-status">Screen sharing: not granted</span>
            <span id="model-access-status">On-device AI: not loaded</span>
          </div>
        </div>
        <div class="proctoring-controls">
          <button class="button secondary" id="camera-access-button" type="button">Grant camera and microphone</button>
          <button class="button secondary" id="screen-access-button" type="button">Share entire screen</button>
        </div>
      </section>
      <button class="button primary" id="start-button" disabled>${isResuming ? "Resume assessment" : "Begin test"}</button>
    </section>`;
  const checkbox = document.querySelector("#privacy-consent");
  const button = document.querySelector("#start-button");
  const status = document.querySelector("#proctoring-status");
  const cameraButton = document.querySelector("#camera-access-button");
  const screenButton = document.querySelector("#screen-access-button");
  const readiness = () => {
    const cameraReady = cameraStream?.getTracks().some((track) => track.kind === "video" && track.readyState === "live") && cameraStream?.getTracks().some((track) => track.kind === "audio" && track.readyState === "live");
    const screenReady = screenStream?.getVideoTracks().some((track) => track.readyState === "live");
    cameraButton.textContent = cameraReady ? proctoringModelsReady ? "Camera and microphone ready" : "Retry on-device AI checks" : "Grant camera and microphone";
    cameraButton.disabled = Boolean(cameraReady && proctoringModelsReady);
    button.disabled = !checkbox.checked || !cameraReady || !screenReady || !proctoringModelsReady;
  };
  checkbox.addEventListener("change", readiness);
  cameraButton.addEventListener("click", async () => {
    cameraButton.disabled = true;
    status.textContent = "Waiting for camera and microphone permission\u2026";
    try {
      const cameraReady = cameraStream?.getTracks().some((track) => track.kind === "video" && track.readyState === "live") && cameraStream?.getTracks().some((track) => track.kind === "audio" && track.readyState === "live");
      if (!cameraReady) {
        cameraStream?.getTracks().forEach((track) => track.stop());
        cameraStream = null;
        if (!navigator.mediaDevices?.getUserMedia) {
          document.querySelector("#camera-access-status").textContent = "Camera and microphone: unavailable";
          document.querySelector("#model-access-status").textContent = "On-device AI: waiting for camera and microphone";
          status.textContent = "Camera and microphone access requires HTTPS or a trusted localhost connection.";
          return;
        }
        try {
          cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        } catch (error) {
          const permissionMessage = error.name === "NotAllowedError" ? "Camera or microphone permission was denied. Allow both for this site in your browser and device settings, then retry." : error.name === "NotFoundError" ? "A camera or microphone could not be found. Connect both devices, then retry." : error.name === "NotReadableError" ? "The camera or microphone is busy or unavailable. Close other apps using them, then retry." : error.message || "Camera and microphone access could not be started.";
          document.querySelector("#camera-access-status").textContent = "Camera and microphone: permission not granted";
          document.querySelector("#model-access-status").textContent = "On-device AI: waiting for camera and microphone";
          status.textContent = permissionMessage;
          return;
        }
        document.querySelector("#camera-preview").srcObject = cameraStream;
        cameraStream.getTracks().forEach((track) => track.addEventListener("ended", readiness, { once: true }));
        document.querySelector("#camera-access-status").textContent = "Camera and microphone: ready";
      }
      if (!proctoringModelsReady) {
        document.querySelector("#model-access-status").textContent = "Loading on-device AI checks\u2026";
        status.textContent = "Camera and microphone are ready. Loading on-device AI checks\u2026";
        try {
          await prepareProctoring();
          proctoringModelsReady = true;
        } catch (error) {
          document.querySelector("#model-access-status").textContent = "On-device AI: could not load";
          status.textContent = `${error.message || "On-device AI checks could not load."} Check your connection, then retry.`;
          return;
        }
      }
      document.querySelector("#model-access-status").textContent = "On-device AI: ready";
      status.textContent = "Camera and microphone are active. Grant screen sharing to continue.";
    } finally {
      readiness();
    }
  });
  screenButton.addEventListener("click", async () => {
    screenButton.disabled = true;
    status.textContent = "Choose your entire screen in the browser sharing prompt\u2026";
    try {
      screenStream?.getTracks().forEach((track2) => track2.stop());
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "monitor" }, audio: false });
      const track = screenStream.getVideoTracks()[0];
      if (!track || track.getSettings().displaySurface && track.getSettings().displaySurface !== "monitor") {
        screenStream.getTracks().forEach((item) => item.stop());
        screenStream = null;
        throw new Error("Select Entire Screen in the browser prompt to continue.");
      }
      document.querySelector("#screen-access-status").textContent = "Screen sharing: ready";
      status.textContent = "Screen sharing is active. Keep it enabled throughout your assessment.";
    } catch (error) {
      screenStream?.getTracks().forEach((track) => track.stop());
      screenStream = null;
      document.querySelector("#screen-access-status").textContent = "Screen sharing: permission not granted";
      status.textContent = error.message || "Allow screen sharing, then try again.";
    } finally {
      screenButton.disabled = false;
      readiness();
    }
  });
  button.addEventListener("click", () => startAssessment(isResuming));
  if (!proctoringModelsReady) {
    document.querySelector("#model-access-status").textContent = "On-device AI: preparing in background";
    prepareProctoring().then(() => {
      proctoringModelsReady = true;
      const modelStatus = document.querySelector("#model-access-status");
      if (modelStatus) modelStatus.textContent = "On-device AI: ready";
      if (document.querySelector("#proctoring-status")) {
        status.textContent = cameraStream ? "On-device checks are ready. Share your entire screen to continue." : "On-device checks are ready. Grant camera and microphone access when you are ready.";
      }
      readiness();
    }).catch((error) => {
      const modelStatus = document.querySelector("#model-access-status");
      if (modelStatus) modelStatus.textContent = "On-device AI: could not load";
      if (document.querySelector("#proctoring-status")) {
        status.textContent = `${error.message || "On-device AI checks could not load."} Select Retry on-device AI checks after checking your connection.`;
      }
      readiness();
    });
  }
}
function renderExam() {
  const questions = (exam.questions || []).map((question) => `
    <article class="legacy-question">
      <header><span>Question ${question.number}</span><small>${question.type === "written" ? "Written response" : "Multiple choice"}</small></header>
      <div class="question-content">${questionContentMarkup(question)}</div>
      ${answerControlMarkup(question, answers[question.number] || "")}
    </article>`).join("");
  app.innerHTML = `
    <header class="exam-header">
      <div><p class="eyebrow">AZANIA PARAGON INSTITUTE</p><h1>Entrance assessment</h1></div>
      <div class="timer-wrap"><span>TIME REMAINING</span><strong id="timer">90:00</strong></div>
    </header>
    ${attemptStorageWarning ? `<p class="storage-warning">${escapeHtml(attemptStorageWarning)}</p>` : ""}
    <section class="legacy-question-list">
      <p id="save-status" class="muted" aria-live="polite">Responses save automatically.</p>
      <p id="monitoring-status" class="muted" aria-live="polite">On-device checks are active. Raw camera and screen video are not recorded or uploaded.</p>
      ${questions}
      <button class="button primary" id="submit-button">Submit assessment</button>
    </section>`;
  app.classList.add("exam-active");
  document.querySelectorAll("[data-question]").forEach((input) => {
    const eventName = input.type === "radio" ? "change" : "input";
    input.addEventListener(eventName, () => {
      answers[input.dataset.question] = input.value;
      document.querySelector("#save-status").textContent = "Saving responses\u2026";
      window.clearTimeout(saveHandle);
      saveHandle = window.setTimeout(saveAnswers, 500);
    });
  });
  document.querySelector("#submit-button").addEventListener("click", () => submitAssessment(Date.now() >= expiredAt));
  timerHandle = window.setInterval(updateTimer, 1e3);
  updateTimer();
}
function questionContentMarkup(question) {
  const figure = question.figureContext ? `<aside class="question-figure"><span>Diagram / figure context</span><pre>${escapeHtml(question.figureContext)}</pre></aside>` : "";
  return `<p class="question-prompt">${escapeHtml(question.prompt)}</p>${figure}`;
}
function answerControlMarkup(question, value) {
  if (question.type === "written") {
    return `<label class="single-answer written"><span>Your written response</span><textarea data-question="${question.number}" maxlength="3000" rows="5" placeholder="Write your answer and reasoning\u2026">${escapeHtml(value)}</textarea></label>`;
  }
  return `<fieldset class="single-answer answer-choice-list"><legend>Your answer</legend>${question.choices.map((choice) => `
    <label class="answer-choice">
      <input type="radio" name="question-${question.number}" data-question="${question.number}" value="${choice.label}" ${value === choice.label ? "checked" : ""} />
      <span class="answer-choice-key">${choice.label}</span>
      <span class="answer-choice-text">${escapeHtml(choice.text)}</span>
    </label>`).join("")}</fieldset>`;
}
function currentSection() {
  return exam.sections.find((section) => currentQuestion >= section.start && currentQuestion <= section.end);
}
function examHeader() {
  return `
    <header class="exam-header">
      <div class="assessment-brand">
        <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
        <div><p class="eyebrow">AZANIA PARAGON INSTITUTE</p><h1>Entrance assessment</h1></div>
      </div>
      <div class="timer-wrap"><span>TIME REMAINING</span><strong id="timer">90:00</strong></div>
    </header>`;
}
function renderSequentialAssessment() {
  app.classList.add("exam-active");
  if (sectionIntroPending) {
    renderSectionIntroduction();
  } else {
    renderSequentialQuestion();
  }
  if (!timerHandle) {
    timerHandle = window.setInterval(updateTimer, 1e3);
  }
  updateTimer();
}
function renderSectionIntroduction() {
  const section = currentSection();
  if (!section) {
    renderError("The assessment section could not be loaded. Contact admissions before continuing.");
    return;
  }
  app.innerHTML = `
    <div class="sequential-exam">
      ${examHeader()}
      <main class="sequential-main">
        <div class="section-stepper" aria-label="Assessment section progress">
          ${exam.sections.map((item, index) => `<div class="${item.start === section.start ? "active" : item.end < currentQuestion ? "complete" : ""}"><span>${item.end < currentQuestion ? "\u2713" : index + 1}</span><small>${escapeHtml(item.title)}</small></div>`).join("")}
        </div>
        <section class="section-introduction card">
          <p class="eyebrow">SECTION ${exam.sections.indexOf(section) + 1} OF ${exam.sections.length} \xB7 QUESTIONS ${escapeHtml(section.questions)}</p>
          <h1>${escapeHtml(section.title)}</h1>
          <p class="section-background">${escapeHtml(section.focus)}</p>
          <div class="section-instructions">
            <h2>Before you begin</h2>
            <ul class="instructions">
              <li>Read the question and any included diagram carefully before responding.</li>
              <li>Choose one option for multiple-choice questions or write your reasoning for written questions.</li>
              <li>After continuing, you cannot return to an earlier question.</li>
            </ul>
          </div>
          <p class="muted">Your assessment timer continues while you read these instructions.</p>
          <button class="button primary" id="begin-section-button">Begin this section</button>
        </section>
      </main>
    </div>`;
  app.querySelector("#begin-section-button").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = "Opening section\u2026";
    try {
      const progress = await request("progress", {
        intent: "begin-section",
        currentQuestion
      });
      currentQuestion = progress.currentQuestion;
      sectionIntroPending = progress.sectionIntroPending;
      exam = {
        ...exam,
        sections: progress.sections,
        questions: progress.questions
      };
      renderSequentialAssessment();
    } catch (error) {
      button.disabled = false;
      button.textContent = "Begin this section";
      const status = app.querySelector("#section-status");
      if (status) status.textContent = error.message;
      else button.insertAdjacentHTML("beforebegin", `<p class="storage-warning" id="section-status" role="alert">${escapeHtml(error.message)}</p>`);
    }
  });
}
function renderSequentialQuestion() {
  const section = currentSection();
  const question = exam.questions?.find((item) => item.number === currentQuestion);
  if (!section || !question) {
    renderError("This question could not be loaded. Contact admissions before continuing.");
    return;
  }
  const value = String(answers[currentQuestion] || "");
  const canContinue = Boolean(value.trim());
  const answerControl = answerControlMarkup(question, value);
  const isFinalQuestion = currentQuestion === exam.questionCount;
  app.innerHTML = `
    <div class="sequential-exam">
      ${examHeader()}
      <main class="sequential-main">
        <div class="question-progress">
          <div><span>SECTION ${exam.sections.indexOf(section) + 1}</span><strong>${escapeHtml(section.title)}</strong></div>
          <span class="question-count">QUESTION ${currentQuestion} OF ${exam.questionCount}</span>
          <progress value="${currentQuestion}" max="${exam.questionCount}" aria-label="Assessment question progress"></progress>
        </div>
        ${attemptStorageWarning ? `<p class="storage-warning">${escapeHtml(attemptStorageWarning)}</p>` : ""}
        <section class="question-booklet" aria-label="Assessment question and response">
          <article class="question-booklet-paper">
            <div class="question-heading"><span class="question-number">Q${currentQuestion}</span><div><p class="eyebrow">${question.type === "written" ? "WRITTEN RESPONSE" : "MULTIPLE CHOICE"}</p><h2>Question ${currentQuestion}</h2></div></div>
            <div class="question-content">${questionContentMarkup(question)}</div>
          </article>
          <aside class="question-booklet-response">
            ${answerControl}
            <p class="forward-only-note">Once you continue, this response is locked and you cannot return to this question.</p>
            <p id="save-status" class="muted" aria-live="polite">Responses save automatically.</p>
            <p id="monitoring-status" class="muted" aria-live="polite">On-device checks are active. Raw camera and screen video are not recorded or uploaded.</p>
            <div class="question-actions">
              ${isFinalQuestion ? `<button class="button primary" id="submit-button" ${canContinue ? "" : "disabled"}>Submit assessment</button>` : `<button class="button primary" id="next-question-button" ${canContinue ? "" : "disabled"}>Continue to next question</button>`}
            </div>
          </aside>
        </section>
      </main>
    </div>`;
  const inputs = [...app.querySelectorAll("[data-question]")];
  const nextButton = app.querySelector("#next-question-button");
  const submitButton = app.querySelector("#submit-button");
  const updateAnswer = () => {
    const value2 = question.type === "written" ? inputs[0]?.value || "" : app.querySelector(`[name="question-${currentQuestion}"]:checked`)?.value || "";
    answers[currentQuestion] = value2;
    if (nextButton) nextButton.disabled = !value2.trim();
    if (submitButton) submitButton.disabled = !value2.trim();
    const status = app.querySelector("#save-status");
    if (status) status.textContent = "Saving response\u2026";
    window.clearTimeout(saveHandle);
    saveHandle = window.setTimeout(saveAnswers, 500);
  };
  inputs.forEach((input) => {
    input.addEventListener(input.type === "radio" ? "change" : "input", updateAnswer);
  });
  if (nextButton) {
    nextButton.addEventListener("click", async () => {
      nextButton.disabled = true;
      nextButton.textContent = "Saving response\u2026";
      window.clearTimeout(saveHandle);
      if (!await saveAnswers()) {
        nextButton.disabled = false;
        nextButton.textContent = "Continue to next question";
        return;
      }
      try {
        const progress = await request("progress", {
          intent: "advance",
          currentQuestion
        });
        currentQuestion = progress.currentQuestion;
        sectionIntroPending = progress.sectionIntroPending;
        exam = {
          ...exam,
          sections: progress.sections,
          questions: progress.questions
        };
        renderSequentialAssessment();
      } catch (error) {
        const status = app.querySelector("#save-status");
        if (status) status.textContent = error.message;
        nextButton.disabled = false;
        nextButton.textContent = "Continue to next question";
      }
    });
  }
  if (submitButton) {
    submitButton.addEventListener("click", async () => {
      window.clearTimeout(saveHandle);
      if (!await saveAnswers()) return;
      submitAssessment(Date.now() >= expiredAt);
    });
  }
}
async function startAssessment(isResuming = false) {
  const button = document.querySelector("#start-button");
  if (!cameraStream || !screenStream || !proctoringModelsReady) return;
  button.disabled = true;
  button.textContent = isResuming ? "Reconnecting securely\u2026" : "Starting securely\u2026";
  try {
    if (!isResuming) {
      const result = await request("start");
      exam = result.exam;
      answers = result.answers || {};
      expiredAt = new Date(result.expiresAt).getTime();
      navigationVersion = Number(result.navigationVersion) || 2;
      currentQuestion = Number(result.currentQuestion) || 1;
      sectionIntroPending = Boolean(result.sectionIntroPending);
      attemptToken = result.attemptToken || "";
      if (attemptToken) {
        try {
          sessionStorage.setItem(attemptStorageKey(), attemptToken);
        } catch (error) {
          console.error("Could not persist the assessment resume token in this browser session.", error);
          attemptStorageWarning = "This browser cannot save the private resume token. Keep this tab open until you submit, or contact admissions if you lose access.";
        }
      }
    }
    window.addEventListener("visibilitychange", recordVisibilityChange);
    proctoringStop = await startProctoring({
      cameraStream,
      screenStream,
      onAlert: async ({ signal }) => {
        const signalId = crypto.randomUUID();
        const result = await request("proctor-signal", { signal, signalId });
        const status = document.querySelector("#monitoring-status");
        if (status) {
          status.textContent = result.terminated ? "The attempt has ended after repeated proctoring alerts and is awaiting human review." : `Proctoring signal recorded (${result.alertCount}/3). This is not an automatic finding.`;
        }
        if (result.terminated) {
          window.clearInterval(timerHandle);
          await submitAssessment(true);
        }
        return result;
      },
      onFailure: (message) => {
        endForProctoringFailure(message);
      },
      onStatus: (message) => {
        const status = document.querySelector("#monitoring-status");
        if (status) status.textContent = message;
      }
    });
    if (navigationVersion >= 2) renderSequentialAssessment();
    else renderExam();
  } catch (error) {
    await endForProctoringFailure(error.message);
  }
}
async function endForProctoringFailure(message) {
  window.clearInterval(timerHandle);
  window.clearTimeout(saveHandle);
  document.querySelectorAll("[data-question], #next-question-button, #submit-button, #begin-section-button").forEach((control) => {
    control.disabled = true;
  });
  try {
    await request("proctor-signal", {
      signal: "required-permission-ended",
      signalId: crypto.randomUUID()
    });
  } catch (error) {
    console.error("Could not save the required-permission interruption.", error);
  }
  stopProctoringResources();
  renderError(`${message} Your responses remain locked for admissions review. Contact admissions before attempting to continue.`);
}
function stopProctoringResources() {
  if (proctoringStop) {
    proctoringStop();
    proctoringStop = null;
  }
  cameraStream?.getTracks().forEach((track) => track.stop());
  screenStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  screenStream = null;
}
async function saveAnswers() {
  if (saving || !expiredAt || Date.now() >= expiredAt) return false;
  saving = true;
  try {
    await request("save", { answers });
    const status = document.querySelector("#save-status");
    if (status) status.textContent = "All responses saved.";
    return true;
  } catch (error) {
    const status = document.querySelector("#save-status");
    if (status) status.textContent = `Save failed: ${error.message}`;
    return false;
  } finally {
    saving = false;
  }
}
function recordVisibilityChange() {
  if (document.visibilityState === "hidden") {
    request("event", { eventType: "tab-hidden" }).then((result) => {
      if (!result.recorded) {
        document.querySelector("#monitoring-status").textContent = "The advisory event limit was reached; your assessment responses are unaffected.";
      }
    }).catch((error) => {
      console.error("Could not record an advisory assessment event.", error);
      const status = document.querySelector("#monitoring-status");
      if (status) status.textContent = "An advisory event could not be recorded. Your assessment responses are unaffected.";
    });
  }
}
function updateTimer() {
  const remaining = Math.max(0, Math.ceil((expiredAt - Date.now()) / 1e3));
  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0");
  const seconds = String(remaining % 60).padStart(2, "0");
  const timer = document.querySelector("#timer");
  if (timer) timer.textContent = `${minutes}:${seconds}`;
  if (remaining === 0) {
    window.clearInterval(timerHandle);
    document.querySelectorAll("[data-question]").forEach((input) => {
      input.disabled = true;
    });
    submitAssessment(true);
  }
}
async function submitAssessment(expired) {
  const button = document.querySelector("#submit-button");
  if (submitting || !expired && button?.disabled) return;
  if (!expired && !window.confirm("Submit your responses? You cannot edit them after submission.")) return;
  submitting = true;
  if (button) {
    button.disabled = true;
    button.textContent = expired ? "Time is up \u2014 submitting\u2026" : "Submitting\u2026";
  }
  window.clearTimeout(saveHandle);
  if (expired) window.clearInterval(timerHandle);
  try {
    const completion = await request("submit", { answers });
    window.clearInterval(timerHandle);
    window.removeEventListener("visibilitychange", recordVisibilityChange);
    stopProctoringResources();
    try {
      sessionStorage.removeItem(attemptStorageKey());
    } catch (error) {
      console.error("Could not clear the assessment resume token after submission.", error);
    }
    app.innerHTML = `
      <section class="card message-card success">
        <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
        <p class="eyebrow">SUBMISSION RECEIVED</p>
        <h1>Thank you for completing your assessment.</h1>
        <p>Your responses have been securely submitted. ${completion.emailSent ? "A confirmation email has been sent." : "Your submission is saved; admissions will resend the confirmation email."} ${completion.inAppNotified ? "A notification is available in your admissions portal." : "Your in-app notification is being reconciled by admissions."} Admissions staff will review your responses before finalizing results. No score or outcome is displayed on this page.</p>
      </section>`;
  } catch (error) {
    if (button) {
      button.disabled = false;
      button.textContent = expired ? "Retry submission" : "Submit assessment";
    }
    const status = document.querySelector("#save-status");
    if (status) status.textContent = `Submission failed: ${error.message} Please retry; your saved answers remain on this page.`;
  } finally {
    submitting = false;
  }
}
async function init() {
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(reference)) {
    app.innerHTML = `
      <section class="card message-card" role="alert">
        <span class="mark"><img class="brand-icon" src="/favicon.png" alt="" /></span>
        <p class="eyebrow">ASSESSMENT ACCESS</p>
        <h1>Open your appointment link</h1>
        <p class="muted">Use the unique assessment link sent to your email. If you cannot find it, contact admissions.</p>
      </section>`;
    return;
  }
  attemptToken = loadAttemptToken();
  try {
    const session = await request("ticket");
    if (session.sessionStatus === "submitted") {
      try {
        sessionStorage.removeItem(attemptStorageKey());
      } catch (error) {
        console.error("Could not clear the completed assessment resume token.", error);
      }
      app.innerHTML = `<section class="card message-card success"><h1>Submission received</h1><p>Your assessment has already been submitted. Please await communication from admissions.</p></section>`;
      return;
    }
    if (session.sessionStatus === "in-progress") {
      exam = session.exam;
      answers = session.answers || {};
      candidateDetails = session.appointment || {};
      candidateApplicationId = candidateDetails.applicationId || "";
      expiredAt = new Date(session.expiresAt).getTime();
      navigationVersion = Number(session.navigationVersion) || 1;
      currentQuestion = Number(session.currentQuestion) || 1;
      sectionIntroPending = Boolean(session.sectionIntroPending);
      renderInstructions(true);
      return;
    }
    renderApplicationIdEntry();
  } catch (error) {
    renderError(error.message);
  }
}
init();
