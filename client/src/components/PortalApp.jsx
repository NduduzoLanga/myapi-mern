import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc,
  collection,
  collectionGroup,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import {
  Activity,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bell,
  BookOpen,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  CreditCard,
  ExternalLink,
  FileCheck2,
  FileText,
  Gift,
  GraduationCap,
  HandCoins,
  Headphones,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Moon,
  Plus,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sun,
  Star,
  TicketCheck,
  Upload,
  UserRound,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { auth, db, googleProvider } from "../firebase";
import Login from "./Login";
import CreatePassword from "./CreatePassword";
import {
  addTimelineEvent,
  APPLICATION_STAGE_LABELS,
  calculateScreeningScore,
  DEFAULT_SCREENING_CRITERIA,
  downloadStatement,
  FAQS,
  formatDate,
  formatMoney,
  getNextDueDate,
  getTotalProgramCost,
  normalizeEmail,
  stageProgress,
} from "../lib/portal";
import {
  bundleApplicationCases,
  countApplicationQueueStages,
  filterApplicationQueue,
  getClosedOutcomeExportRows,
  getClosedOutcomeLabel,
  getApplicantNameParts,
  getProgrammeForApplication,
  getProgrammeAvailability,
  getWebsiteProgrammeRecord,
  isProgrammeAcceptingApplications,
  isClosedOutcome,
  isUnassignedApplication,
  sortApplicationQueue,
} from "../lib/adminApplicationQueue.mjs";
import { getPrimaryChoiceApplicationId } from "../lib/primaryChoice.js";
import { resolveAssessmentReviewApplicationId } from "../lib/assessmentReviewReference.mjs";
import { getProgramDurationMonths } from "../lib/programDuration";
import {
  calculateOfferFinancials,
  getApplicationOutstandingBalance,
  getUpfrontPaymentOptions,
  prepareOfferAidDecisions,
} from "../lib/financialCalculations.mjs";
import {
  buildOfferEligibilitySummary,
  getOfferPreparationGaps,
  getSchoolSubjectSelection,
  summarizeAppliedAid,
} from "../lib/offerDetails.mjs";
import {
  getApplicationJourneyStage,
  groupOfferStageChoices,
} from "../lib/applicationJourney.mjs";
import {
  hasRegistrationFeatureAccess,
  isRegistrationPathwayReady,
  REGISTRATION_PATHWAY_STEPS,
} from "../lib/registrationReadiness.mjs";
import { readAssessmentApiResponse } from "../lib/assessmentApi.mjs";

const PARTICIPANT_TABS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "applications", label: "My Applications", icon: ClipboardList },
  { id: "payments", label: "Payments", icon: Wallet },
  { id: "aid", label: "Financial Aid", icon: HandCoins },
  { id: "help", label: "Help & support", icon: Headphones },
  { id: "profile", label: "Profile", icon: UserRound },
];

const MASTER_ADMIN_EMAIL = "marketing@azania-paragon.institute";

const ADMIN_TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "applicants", label: "Applicants", icon: Users },
  { id: "programs", label: "Programs & criteria", icon: Settings2 },
  { id: "applications", label: "Application progress", icon: ClipboardList },
  { id: "assessments", label: "Entrance assessments", icon: FileCheck2 },
  { id: "registration", label: "Registration", icon: BadgeCheck },
  { id: "closed", label: "Closed outcomes", icon: FileCheck2 },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "aid", label: "Financial aid", icon: HandCoins },
  { id: "support", label: "Support queue", icon: TicketCheck },
  { id: "master-settings", label: "Master settings", icon: ShieldCheck },
  { id: "profile", label: "Profile", icon: UserRound },
];

const FINANCIAL_AID_TYPES = [
  { id: "tuition-once-off", label: "One-off tuition support" },
  { id: "monthly-tuition-support", label: "Monthly tuition support" },
  { id: "registration-waiver", label: "Registration discount / waiver" },
];

function getAidAwardDraft(request) {
  const amount = request.status === "approved" || request.status === "partially-approved"
    ? request.approvedAmount ?? request.requestedAmount
    : request.approvedAmount ?? 0;
  return {
    amount: String(Number(amount) || 0),
    type: FINANCIAL_AID_TYPES.some((item) => item.id === request.awardType)
      ? request.awardType
      : "tuition-once-off",
    months: String(Number(request.approvedMonths) || 1),
  };
}

function getOfferAidAwardDraft(request) {
  return {
    ...getAidAwardDraft(request),
    decision: ["approved", "partially-approved"].includes(request.status)
      ? "approve"
      : request.status === "declined"
        ? "decline"
        : "",
  };
}

function getLinkedProgrammeChoices(application, applications) {
  if (!application?.applicationGroupId || !Array.isArray(application.relatedApplicationIds)) return [];
  const relatedIds = new Set(application.relatedApplicationIds);
  if (!relatedIds.has(application.id)) return [];
  return applications.filter((candidate) => (
    candidate.id !== application.id
    && relatedIds.has(candidate.id)
    && candidate.applicationGroupId === application.applicationGroupId
    && normalizeEmail(candidate.applicantEmail) === normalizeEmail(application.applicantEmail)
  ));
}

function CopyButton({ value, label = "Copy ID" }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(String(value || ""));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return <button type="button" className="copy-button" onClick={copy} aria-label={`${label}: ${value}`}>{copied ? <Check size={13} /> : <ClipboardList size={13} />}<span>{copied ? "Copied" : label}</span></button>;
}

const STAGE_ORDER = ["screening", "affordability", "assessment", "review", "offer", "enrolled"];
const APPLICATION_QUEUE_STAGES = [
  { id: "all", label: "All stages" },
  ...STAGE_ORDER.map((id) => ({ id, label: APPLICATION_STAGE_LABELS[id] })),
  { id: "closed", label: "Closed outcomes" },
];
const STAGE_REVIEW_METRICS = {
  screening: [
    ["evidence", "Source application evidence complete"],
    ["identity", "Applicant identity and contact verified"],
    ["eligibility", "Eligibility aligns with programme criteria"],
    ["policy", "Assessment band matches learner grade"],
    ["decision", "Pre-review scores and decision rationale recorded"],
  ],
  affordability: [
    ["evidence", "Affordability declaration received"],
    ["identity", "Fee-responsible person identified"],
    ["eligibility", "Programme cost and payment capacity compared"],
    ["policy", "Required proof checked against programme policy"],
    ["decision", "Funding determination and rationale documented"],
  ],
  assessment: [
    ["evidence", "Assessment session record is complete"],
    ["identity", "Candidate identity and booking verified"],
    ["eligibility", "Assigned assessment matches approved grade band"],
    ["policy", "Marks reviewed against assessment policy"],
    ["decision", "Human-reviewed outcome and rationale recorded"],
  ],
  review: [
    ["evidence", "Application record and required documents complete"],
    ["identity", "Applicant and programme choice verified"],
    ["eligibility", "Eligibility criteria and assessment outcome checked"],
    ["policy", "Offer terms and catalogue fees validated"],
    ["decision", "Admission decision and rationale documented"],
  ],
  offer: [
    ["evidence", "Offer record and applicant response verified"],
    ["identity", "Offer belongs to the correct applicant and programme"],
    ["eligibility", "Any award is supported by an approved funding decision"],
    ["policy", "Accepted fees and payment schedule reconcile"],
    ["decision", "Sibling programme choices and next actions reconciled"],
  ],
  enrolled: [
    ["evidence", "Accepted offer and registration record verified"],
    ["identity", "Learner identity and contact details confirmed"],
    ["eligibility", "Registration requirements reviewed"],
    ["policy", "Fee and funding handoff reconciled"],
    ["decision", "Orientation and learner-success handoff recorded"],
  ],
};
const ASSESSMENT_BANDS = [
  { id: "grades-4-6", label: "Junior Innovators · Grades 4–6" },
  { id: "grades-7-9", label: "Intermediate Builders · Grades 7–9" },
  { id: "grades-10-12", label: "Senior Architects · Grades 10–12" },
];
const ASSESSMENT_PASS_MARK = 50;
const DEFAULT_OFFER_TERMS = [
  "1. Offer and validity. This Offer of Study is issued by Azania Paragon Institute to the applicant named in this document for the programme stated above. It remains open for acceptance until the displayed validity date and is not transferable.",
  "2. Admission conditions. Admission is subject to verification of the information and documents supplied, satisfaction of the published programme requirements, completion of registration, and any additional conditions communicated by the Institute. Acceptance does not itself complete registration or activate programme access.",
  "3. Fees and payment. The applicant or disclosed fee-responsible person must pay the amounts shown in the fee statement by the applicable due dates and through the payment channels communicated by the Institute. The payment schedule is a statement of the current programme charges and does not waive any amount unless this offer expressly records that waiver.",
  "4. Financial support. Only awards expressly listed in the approved-aid table are included in this offer. Each award is limited to the amount, category and period stated there. Once-off support is deducted once; monthly support is credited only to the listed instalments; and a registration waiver is deducted only from the registration fee. No unlisted or provisional support may be assumed.",
  "5. Applicant declarations. By accepting, the applicant confirms that the information supplied is accurate and complete, will notify the Institute of material changes, and will comply with reasonable academic, attendance, assessment, conduct and registration requirements applicable to the programme.",
  "6. Privacy and institutional policies. Personal information will be handled in accordance with the Institute's privacy notice and applicable data-protection requirements for admissions, funding, registration and learner support. The applicant agrees to observe the Institute's policies supplied during registration.",
  "7. Changes and withdrawal. The Institute may suspend or withdraw this offer where material information is inaccurate, required documents are not provided, eligibility conditions are not met, or the applicant does not comply with the stated acceptance or registration requirements. Any material change to fees or programme arrangements will be communicated through an official Institute channel.",
  "8. Electronic acceptance. The typed name and recorded acknowledgements constitute the applicant's electronic acceptance in the admissions portal. The Institute will retain the acceptance record with the offer version and timestamp. The applicant may download or print the accepted offer from the portal.",
].join("\n\n");
const ADMISSIONS_API_URL = "https://azania-paragon.vercel.app/api/admissions";
const CATALOG_API_URL = "https://azania-paragon.institute/api/admissions/catalog";
const SUPPORT_API_URL = "https://azania-paragon.vercel.app/api/support/tickets";
const ASSESSMENT_API_URL = "https://azania-paragon.vercel.app/api/admissions/assessment-sessions";
const LMS_PORTAL_URL = "https://e-skolo.azania-paragon.institute";
const DRIVE_FILE_LIMIT = 3 * 1024 * 1024;
const ADMIN_ACKNOWLEDGEMENT_VERSION = "azania-admin-access-v1";

function getOfferEligibilityCatalogueContext(program, websiteCatalogue, application) {
  const websiteRecord = getWebsiteProgrammeRecord(
    program,
    websiteCatalogue,
    [application?.programName, application?.sourceFields?.["Selected Programs"]],
  );
  const normalizeFaculty = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const portalFaculty = normalizeFaculty(program?.faculty);
  const facultyAlias = /api/.test(portalFaculty)
    ? "api-core"
    : /(tech|integrated)/.test(portalFaculty)
      ? "tech-labs"
      : /kwazi/.test(portalFaculty)
        ? "kwazipro"
        : /launch/.test(portalFaculty)
          ? "launchlabs"
          : /(creative|nexus)/.test(portalFaculty)
            ? "creative-nexus"
            : /ubuntu/.test(portalFaculty)
              ? "ubuntu-ventures"
              : "";
  const websiteFaculty = websiteCatalogue?.faculties?.find(
    (faculty) => faculty.id === websiteRecord?.facultyId,
  ) || websiteCatalogue?.faculties?.find((faculty) => {
    const catalogueNames = [faculty.id, faculty.label, faculty.shortLabel].map(normalizeFaculty);
    return catalogueNames.includes(portalFaculty) || faculty.id === facultyAlias;
  });
  return { websiteRecord, websiteFaculty };
}

function getOfferEligibilitySummary(application, assessmentReview, program, websiteCatalogue, selectedMajorSubjects = []) {
  const { websiteRecord, websiteFaculty } = getOfferEligibilityCatalogueContext(program, websiteCatalogue, application);
  return buildOfferEligibilitySummary(
    application?.sourceFields || {},
    assessmentReview?.sectionAggregates,
    {
      requiredGrade: websiteRecord?.grade || websiteFaculty?.minimumGrade,
      maximumGrade: websiteRecord?.maxGrade,
    },
    selectedMajorSubjects,
  );
}

function getOfferEligibilityDisplaySummary(eligibility, program, websiteCatalogue, application) {
  const { websiteRecord, websiteFaculty } = getOfferEligibilityCatalogueContext(program, websiteCatalogue, application);
  return {
    ...eligibility,
    programmeName: websiteRecord?.name || program?.name || "Programme requirement unavailable",
    facultyName: websiteFaculty?.label || program?.faculty || "",
    requirementSource: websiteRecord
      ? "Published programme catalogue"
      : websiteFaculty
        ? "Published faculty catalogue"
        : "No matching published catalogue requirement",
  };
}

function getOfferPaymentDetails(program = {}) {
  return {
    paymentDueDay: Math.max(1, Math.min(31, Math.floor(Number(program.monthlyDueDay) || 1))),
    paymentMethodLabel: String(program.paymentMethodLabel || "").trim().slice(0, 120),
    paymentInstructions: String(program.paymentInstructions || "").trim().slice(0, 1000),
  };
}

function cohortForApplication(application, programs) {
  return programs.find((program) => program.id === application?.programId)?.cohort
    || application?.cohort
    || "";
}

function isTicketOpen(ticket) {
  return ticket?.status !== "closed";
}

async function requestSupport(action, payload, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before sending a support request.");
  const response = await fetch(SUPPORT_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, ...payload }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The support service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "The support request could not be completed.");
  return result;
}

async function requestAssessmentAction(action, payload, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before managing an assessment.");
  const response = await fetch(ASSESSMENT_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, ...payload }),
  });
  return readAssessmentApiResponse(response);
}

async function emailApplicantStageFeedback(applicationId, stageId, decision, feedback, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before sending applicant feedback.");
  const response = await fetch(`${ADMISSIONS_API_URL}/stage-feedback`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ applicationId, stageId, decision, feedback }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The feedback email service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "The applicant feedback email could not be sent.");
  return result;
}

async function requestOfferResponse(applicationId, decision, acceptance = {}, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before responding to an offer.");
  const response = await fetch(`${ADMISSIONS_API_URL}/offer-response`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      applicationId,
      decision,
      ...(decision === "accept"
        ? {
          signature: acceptance.signature,
          acknowledgements: acceptance.acknowledgements,
        }
        : {}),
    }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The offer response service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "Your offer response could not be saved.");
  return result;
}

async function requestOfferEmail(applicationId, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before sending the offer email.");
  const response = await fetch(`${ADMISSIONS_API_URL}/stage-feedback`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "offer-email", applicationId }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The offer email service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "The offer email could not be sent.");
  return result;
}

async function requestOfferRejectionEmail(applicationId, resend = false, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before sending the rejection email.");
  const response = await fetch(`${ADMISSIONS_API_URL}/stage-feedback`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "offer-rejection-email", applicationId, resend }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The rejection email service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "The rejection email could not be sent.");
  return result;
}

async function updateApplicantProfile(payload, currentUser = auth.currentUser) {
  if (!currentUser) throw new Error("Sign in again before updating your profile.");
  const response = await fetch(`${ADMISSIONS_API_URL}/profile`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await currentUser.getIdToken(true)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The profile service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "Your profile could not be updated.");
  return result;
}

const uploadApplicationFile = async (applicationId, category, file) => {
  if (file.size > DRIVE_FILE_LIMIT) throw new Error("Files must be 3 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  const response = await fetch(`${ADMISSIONS_API_URL}/files`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${await auth.currentUser.getIdToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      action: "upload",
      applicationId: category === "profile-photo" ? undefined : applicationId,
      category,
      fileName: file.name,
      mimeType: file.type,
      fileBase64: btoa(binary),
    }),
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("The secure file service returned an unreadable response.");
  }
  if (!response.ok) throw new Error(result.error || "The file could not be uploaded.");
  return result;
};

function PortalApp() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authGeneration, setAuthGeneration] = useState(0);
  const [profile, setProfile] = useState(null);
  const [adminProfile, setAdminProfile] = useState(null);
  const [accessResolved, setAccessResolved] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [applications, setApplications] = useState([]);
  const [linkedApplications, setLinkedApplications] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [websiteCatalogue, setWebsiteCatalogue] = useState({ status: "loading", faculties: [], programs: [], error: "" });
  const [payments, setPayments] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [aidRequests, setAidRequests] = useState([]);
  const [runtimeNotifications, setRuntimeNotifications] = useState([]);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [adminTab, setAdminTab] = useState("overview");
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [adminCommandRequest, setAdminCommandRequest] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem("azania-theme") || "light");
  const [offerTermsTemplate, setOfferTermsTemplate] = useState(DEFAULT_OFFER_TERMS);
  const [offerTermsTemplateStored, setOfferTermsTemplateStored] = useState(false);
  const [offerTermsTemplateLoaded, setOfferTermsTemplateLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [notice, setNotice] = useState(null);
  const [dataError, setDataError] = useState("");
  const notificationSequence = useRef(0);
  const hasPortalAccess = (isAdmin && adminProfile?.setupComplete === true)
    || profile?.portalAccess === true;
  const isMasterAdmin = isAdmin && normalizeEmail(user?.email) === MASTER_ADMIN_EMAIL;
  const registrationApplications = applications.filter((application) => application.workflowStage === "enrolled");
  const lmsRegistrationApplication = registrationApplications.find((application) => (
    hasRegistrationFeatureAccess(application, "lms")
  )) || registrationApplications[0] || null;
  const rewardsRegistrationApplication = registrationApplications.find((application) => (
    hasRegistrationFeatureAccess(application, "rewards")
  )) || registrationApplications[0] || null;
  const hasLmsAccess = registrationApplications.some((application) => (
    hasRegistrationFeatureAccess(application, "lms")
  ));
  const hasRewardsAccess = registrationApplications.some((application) => (
    hasRegistrationFeatureAccess(application, "rewards")
  ));
  const selectedTab = isAdmin
    ? adminTab
    : ((activeTab === "lms" && !hasLmsAccess)
      || (activeTab === "rewards" && !hasRewardsAccess))
      ? "dashboard"
      : activeTab;
  const setSelectedTab = isAdmin ? setAdminTab : (tab) => {
    if ((tab === "lms" && !hasLmsAccess) || (tab === "rewards" && !hasRewardsAccess)) {
      setActiveTab("dashboard");
      return;
    }
    setActiveTab(tab);
  };
  const linkedApplicationTargets = useMemo(() => {
    if (!user || isAdmin) return [];
    const ownedApplications = applications.filter((application) => application.applicantUid === user.uid);
    const ownedIds = new Set(ownedApplications.map((application) => application.id));
    const targets = new Map();
    ownedApplications.forEach((application) => {
      (Array.isArray(application.relatedApplicationIds) ? application.relatedApplicationIds : []).forEach((applicationId) => {
        if (applicationId !== application.id && !ownedIds.has(applicationId)) {
          targets.set(applicationId, {
            id: applicationId,
            groupId: application.applicationGroupId,
            sourceApplicationId: application.id,
          });
        }
      });
    });
    return [...targets.values()];
  }, [applications, isAdmin, user]);
  const commandResults = useMemo(() => {
    if (!isAdmin) return [];
    const query = commandQuery.trim().toLocaleLowerCase();
    const navigationResults = ADMIN_TABS
      .filter((tab) => tab.id !== "master-settings" || isMasterAdmin)
      .filter((tab) => !query || tab.label.toLocaleLowerCase().includes(query))
      .map((tab) => ({ kind: "navigation", tab: tab.id, label: tab.label, detail: "Open workspace" }));
    if (!query) return navigationResults.slice(0, 8);

    const includesQuery = (...values) => values.some((value) => String(value || "").toLocaleLowerCase().includes(query));
    const applicationResults = applications
      .filter((application) => includesQuery(application.applicantName, application.applicantEmail, application.id, application.reference, application.programName, application.programId))
      .slice(0, 4)
      .map((application) => ({
        kind: "application",
        tab: "applications",
        recordId: application.id,
        stageId: STAGE_ORDER.includes(application.workflowStage)
          ? application.workflowStage
          : ["unsuccessful", "forfeited", "declined"].includes(application.workflowStage) ? "closed" : "all",
        label: application.applicantName || application.applicantEmail || "Applicant record",
        detail: `${application.programName || "Programme"} · ${application.id}`,
      }));
    const programmeResults = programs
      .filter((program) => includesQuery(program.name, program.programName, program.id, program.programId, program.cohort, program.faculty))
      .slice(0, 3)
      .map((program) => ({
        kind: "program",
        tab: "programs",
        recordId: program.id || program.programId,
        label: program.name || program.programName || "Programme",
        detail: `${program.faculty || "Programme catalogue"} · ${program.id || program.programId || ""}`,
      }));
    const ticketResults = tickets
      .filter((ticket) => includesQuery(ticket.subject, ticket.message, ticket.applicantName, ticket.applicantEmail, ticket.id, ticket.status))
      .slice(0, 3)
      .map((ticket) => ({
        kind: "ticket",
        tab: "support",
        recordId: ticket.id,
        label: ticket.subject || "Support ticket",
        detail: `${ticket.applicantName || ticket.applicantEmail || "Applicant"} · ${ticket.status || "Open"}`,
      }));
    return [...applicationResults, ...ticketResults, ...programmeResults, ...navigationResults].slice(0, 12);
  }, [applications, commandQuery, isAdmin, isMasterAdmin, programs, tickets]);

  const notify = (message, kind = "success") => {
    setNotice({ message, kind });
    window.setTimeout(() => setNotice(null), 4200);
    setRuntimeNotifications((current) => [{
      id: `action-${Date.now()}-${notificationSequence.current += 1}`,
      kind,
      message,
      timestamp: Date.now(),
      tab: isAdmin ? adminTab : activeTab,
    }, ...current].slice(0, 20));
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("azania-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!isAdmin) {
      setOfferTermsTemplate(DEFAULT_OFFER_TERMS);
      setOfferTermsTemplateStored(false);
      setOfferTermsTemplateLoaded(false);
      return undefined;
    }
    setOfferTermsTemplateLoaded(false);
    return onSnapshot(doc(db, "portalSettings", "offerTemplate"), (snapshot) => {
      if (!snapshot.exists()) {
        setOfferTermsTemplate(DEFAULT_OFFER_TERMS);
        setOfferTermsTemplateStored(false);
        setOfferTermsTemplateLoaded(true);
        return;
      }
      const terms = snapshot.data().terms;
      if (typeof terms !== "string" || terms.trim().length < 30 || terms.length > 4000) {
        setDataError("The saved master offer template is invalid. The built-in template remains in use.");
        setOfferTermsTemplate(DEFAULT_OFFER_TERMS);
        setOfferTermsTemplateStored(false);
        setOfferTermsTemplateLoaded(false);
        return;
      }
      setOfferTermsTemplate(terms);
      setOfferTermsTemplateStored(true);
      setOfferTermsTemplateLoaded(true);
    }, (error) => setDataError(`The master offer template could not be loaded: ${error.message}`));
  }, [isAdmin]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [selectedTab]);

  useEffect(() => {
    let active = true;
    fetch(CATALOG_API_URL)
      .then(async (response) => {
        let payload;
        try {
          payload = await response.json();
        } catch {
          throw new Error("The website admissions catalogue returned an unreadable response.");
        }
        if (!response.ok) throw new Error(payload.error || "The website admissions catalogue could not be loaded.");
        return payload;
      })
      .then((catalogue) => {
        if (active) setWebsiteCatalogue({ status: "ready", faculties: catalogue.faculties || [], programs: catalogue.programs || [], error: "", syncedAt: Date.now() });
      })
      .catch((error) => {
        if (active) setWebsiteCatalogue({ status: "error", faculties: [], programs: [], error: error.message });
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const handleNavigation = (event) => {
      const tab = typeof event.detail === "string" ? event.detail : event.detail?.tab;
      if (!tab) return;
      if (isAdmin) setAdminTab(tab);
      else setActiveTab(tab);
    };
    document.addEventListener("navigate-tab", handleNavigation);
    return () => document.removeEventListener("navigate-tab", handleNavigation);
  }, [isAdmin]);

  useEffect(() => {
    const handleShortcut = (event) => {
      if (event.key === "Escape") {
        setCommandPaletteOpen(false);
        return;
      }
      if (isAdmin && (event.ctrlKey || event.metaKey) && event.key.toLocaleLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [isAdmin]);

  useEffect(() => onAuthStateChanged(auth, (currentUser) => {
    setUser(currentUser);
    setAuthLoading(false);
    setProfile(null);
    setAdminProfile(null);
    setAccessResolved(false);
    setApplications([]);
    setLinkedApplications([]);
    setPrograms([]);
    setPayments([]);
    setTickets([]);
    setAidRequests([]);
    setRuntimeNotifications([]);
    setIsAdmin(false);
    setDataError("");
  }), []);

  useEffect(() => {
    if (!user || !user.emailVerified) return undefined;
    let profileLoaded = false;
    let adminLoaded = false;
    let adminProfileLoaded = false;
    const resolveAccess = () => {
      if (profileLoaded && adminLoaded && adminProfileLoaded) setAccessResolved(true);
    };
    const unsubscribeProfile = onSnapshot(doc(db, "users", user.uid), (snapshot) => {
      setProfile(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
      profileLoaded = true;
      resolveAccess();
    }, (error) => {
      setDataError(error.message);
      profileLoaded = true;
      resolveAccess();
    });

    const unsubscribeAdmin = onSnapshot(doc(db, "admins", user.uid), (snapshot) => {
      setIsAdmin(snapshot.exists() && snapshot.data().enabled === true);
      adminLoaded = true;
      resolveAccess();
    }, (error) => {
      setDataError(error.message);
      adminLoaded = true;
      resolveAccess();
    });

    const unsubscribeAdminProfile = onSnapshot(doc(db, "adminProfiles", user.uid), (snapshot) => {
      setAdminProfile(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null);
      adminProfileLoaded = true;
      resolveAccess();
    }, (error) => {
      setDataError(error.message);
      adminProfileLoaded = true;
      resolveAccess();
    });

    return () => {
      unsubscribeProfile();
      unsubscribeAdmin();
      unsubscribeAdminProfile();
    };
  }, [user, authGeneration]);

  useEffect(() => {
    if (!user || !user.emailVerified || !accessResolved || !hasPortalAccess) return undefined;
    const applicationsQuery = isAdmin
      ? collection(db, "applications")
      : query(collection(db, "applications"), where("applicantUid", "==", user.uid));
    const unsubscribe = onSnapshot(applicationsQuery, (snapshot) => {
      setApplications(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    }, (error) => setDataError(error.message));
    return unsubscribe;
  }, [user, isAdmin, hasPortalAccess, accessResolved, authGeneration]);

  useEffect(() => {
    if (!user || isAdmin || !user.emailVerified || !accessResolved || !hasPortalAccess
      || !linkedApplicationTargets.length) {
      setLinkedApplications([]);
      return undefined;
    }

    const unsubscribers = linkedApplicationTargets.map((target) => onSnapshot(
      doc(db, "applications", target.id),
      (snapshot) => {
        const linked = snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
        const isVerifiedSibling = linked
          && linked.applicantUid == null
          && normalizeEmail(linked.applicantEmail) === normalizeEmail(user.email)
          && linked.applicationGroupId === target.groupId
          && Array.isArray(linked.relatedApplicationIds)
          && linked.relatedApplicationIds.includes(target.sourceApplicationId);

        setLinkedApplications((current) => [
          ...current.filter((application) => application.id !== target.id),
          ...(isVerifiedSibling ? [linked] : []),
        ]);
      },
      () => setDataError("A linked programme choice could not be loaded. Contact admissions for help."),
    ));

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [user, isAdmin, accessResolved, hasPortalAccess, linkedApplicationTargets, authGeneration]);

  useEffect(() => {
    if (!user || !user.emailVerified || !accessResolved || !hasPortalAccess) return undefined;
    const unsubscribe = onSnapshot(collection(db, "programs"), (snapshot) => {
      setPrograms(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    }, (error) => setDataError(error.message));
    return unsubscribe;
  }, [user, isAdmin, hasPortalAccess, accessResolved, authGeneration]);

  useEffect(() => {
    if (!user || !user.emailVerified || !accessResolved || !hasPortalAccess) return undefined;
    const unsubscribePayments = onSnapshot(
      isAdmin
        ? collection(db, "payments")
        : query(collection(db, "payments"), where("applicantUid", "==", user.uid)),
      (snapshot) => setPayments(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))),
      (error) => setDataError(error.message),
    );
    const unsubscribeTickets = onSnapshot(
      isAdmin
        ? collection(db, "supportTickets")
        : query(collection(db, "supportTickets"), where("applicantUid", "==", user.uid)),
      (snapshot) => setTickets(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))),
      (error) => setDataError(error.message),
    );
    const unsubscribeAid = onSnapshot(
      isAdmin
        ? collection(db, "financialAidRequests")
        : query(collection(db, "financialAidRequests"), where("applicantUid", "==", user.uid)),
      (snapshot) => setAidRequests(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))),
      (error) => setDataError(error.message),
    );
    return () => {
      unsubscribePayments();
      unsubscribeTickets();
      unsubscribeAid();
    };
  }, [user, isAdmin, hasPortalAccess, accessResolved, authGeneration]);

  const runAction = async (action, successMessage, options = {}) => {
    setBusy(true);
    try {
      const result = await action();
      const message = typeof successMessage === "function" ? successMessage(result) : successMessage;
      if (message) notify(message);
      return result;
    } catch (error) {
      if (typeof options.onError === "function") options.onError(error);
      if (!options.silentError) notify(error.message || "The change could not be saved.", "error");
    } finally {
      setBusy(false);
    }
  };

  const downloadPrivateFile = async (path, fileName) => {
    try {
      if (typeof path !== "string" || !path.startsWith("drive:")) {
        throw new Error("This file is not stored in the admissions Drive.");
      }
      const response = await fetch(`${ADMISSIONS_API_URL}/files`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await auth.currentUser.getIdToken()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "download", fileId: path.slice("drive:".length) }),
      });
      if (!response.ok) {
        let errorMessage = "The file could not be downloaded.";
        try {
          errorMessage = (await response.json()).error || errorMessage;
        } catch {
          errorMessage = "The secure file service returned an unreadable response.";
        }
        throw new Error(errorMessage);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName || "application-document";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notify(`Could not access this private file: ${error.message}`, "error");
    }
  };

  const previewPrivateFile = async (path) => {
    if (typeof path !== "string" || !path.startsWith("drive:")) {
      throw new Error("This file is not stored in the admissions Drive.");
    }
    const response = await fetch(`${ADMISSIONS_API_URL}/files`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await auth.currentUser.getIdToken()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "download", fileId: path.slice("drive:".length) }),
    });
    if (!response.ok) throw new Error("The secure file could not be opened.");
    return URL.createObjectURL(await response.blob());
  };

  const handleSignIn = async ({ email, password }) => {
    setBusy(true);
    setAuthError("");
    try {
      const credential = await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
      await credential.user.reload();
      await credential.user.getIdToken(true);
      setAccessResolved(false);
      setDataError("");
      setAuthGeneration((generation) => generation + 1);
    } catch (error) {
      setAuthError(authMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setAuthError("");
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      await credential.user.reload();
      await credential.user.getIdToken(true);
      setAccessResolved(false);
      setDataError("");
      setAuthGeneration((generation) => generation + 1);
    } catch (error) {
      setAuthError(authMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const currentApplication = applications.find((item) => item.applicantUid === user?.uid
    && !["forfeited", "unsuccessful"].includes(item.workflowStage))
    || applications.find((item) => item.applicantUid === user?.uid)
    || applications[0]
    || null;
  const applicantTimelineEvents = useApplicantTimelineEvents(applications, user, isAdmin);
  const programById = useMemo(
    () => Object.fromEntries(programs.map((program) => [program.id, program])),
    [programs],
  );
  const currentProgram = getProgrammeForApplication(currentApplication, programs);
  const notificationItems = useMemo(() => [
    ...buildPortalNotifications({ isAdmin, applications, tickets, payments, aidRequests }),
    ...buildApplicantTimelineNotifications(applicantTimelineEvents),
    ...runtimeNotifications.map((item) => ({
      id: item.id,
      timestamp: item.timestamp,
      title: item.kind === "error" ? "Action needs attention" : "Action completed",
      detail: item.message,
      tab: item.tab,
      kind: "action",
    })),
  ].sort((left, right) => right.timestamp - left.timestamp).slice(0, 40), [
    isAdmin,
    applications,
    tickets,
    payments,
    aidRequests,
    applicantTimelineEvents,
    runtimeNotifications,
  ]);
  const adminNavigationCounts = useMemo(() => ({
    applicants: applications.length,
    applications: applications.filter((application) => !["enrolled", "unsuccessful", "forfeited", "declined"].includes(application.workflowStage)).length,
    programs: programs.length,
    registration: applications.filter((application) => application.workflowStage === "enrolled").length,
    payments: payments.filter((payment) => ["submitted", "pending", "under_review"].includes(payment.status)).length,
    aid: aidRequests.filter((request) => ["submitted", "pending", "under_review"].includes(request.status)).length,
    support: tickets.filter(isTicketOpen).length,
  }), [applications, programs, payments, aidRequests, tickets]);

  if (window.location.pathname.replace(/\/+$/, "") === "/create-password") return <CreatePassword />;
  if (authLoading) return <LoadingScreen label="Preparing your admissions space" />;
  if (!user) {
    return (
      <Login
        onSignIn={handleSignIn}
        onGoogleSignIn={handleGoogleSignIn}
        busy={busy}
        error={authError}
      />
    );
  }
  if (!user.emailVerified) {
    return (
      <VerifyEmailScreen
        user={user}
        busy={busy}
        onResend={() => runAction(() => sendEmailVerification(user), "Verification email sent.")}
        onSignOut={() => signOut(auth)}
      />
    );
  }
  if (!accessResolved) return <LoadingScreen label="Checking your admissions access" />;
  if (isAdmin && adminProfile?.setupComplete !== true) {
    return <AdminSetupScreen user={user} />;
  }
  if (!isAdmin && !profile) return <AccessDeniedScreen email={user.email} onSignOut={() => signOut(auth)} />;

  const tabs = isAdmin
    ? ADMIN_TABS.filter((tab) => tab.id !== "master-settings" || isMasterAdmin)
    : [
      ...PARTICIPANT_TABS,
      ...(registrationApplications.length ? [
        { id: "rewards", label: "Rewards Center", icon: Gift, disabled: !hasRewardsAccess },
        { id: "lms", label: "e-Skolo learning", icon: GraduationCap, disabled: !hasLmsAccess },
      ] : []),
    ];
  const handleCommandSelection = (result) => {
    setAdminTab(result.tab);
    if (result.kind !== "navigation") {
      setAdminCommandRequest((current) => ({ ...result, requestId: (current?.requestId || 0) + 1 }));
    }
    setCommandPaletteOpen(false);
    setCommandQuery("");
  };
  const staffName = adminProfile?.fullName || user.displayName || user.email || "Admissions team";
  const intakeProgramme = programs.find((program) => isProgrammeAcceptingApplications(program));
  const intakeLabel = intakeProgramme?.cohort || programs.find((program) => program.cohort)?.cohort || "Admissions intake";
  const intakeStatus = websiteCatalogue.status === "error"
    ? "Sync issue"
    : intakeProgramme ? "Accepting applications" : "No open programmes";

  return (
    <div className="portal-shell">
      <aside className="sidebar">
        <div className="portal-brand">
          <span className="brand-mark"><img src="/favicon.png" alt="" /></span>
          <span>AZANIA <b>PARAGON</b><small>ADMISSIONS PORTAL</small></span>
        </div>
        <div className="sidebar-label">{isAdmin ? "STAFF WORKSPACE" : "YOUR JOURNEY"}</div>
        <nav className="side-nav" aria-label="Main navigation">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const count = isAdmin
              ? adminNavigationCounts[tab.id]
              : tab.id === "support" ? tickets.filter(isTicketOpen).length : 0;
            return (
              <button
                key={tab.id}
                type="button"
                className={`nav-item ${selectedTab === tab.id ? "active" : ""}`}
                onClick={() => {
                  if (!tab.disabled) setSelectedTab(tab.id);
                }}
                disabled={Boolean(tab.disabled)}
                aria-disabled={tab.disabled ? "true" : undefined}
                aria-current={selectedTab === tab.id ? "page" : undefined}
                title={tab.disabled ? "This feature is locked until admissions unlocks it." : undefined}
              >
                <Icon size={18} />
                <span>{tab.label}</span>
                {tab.disabled && <LockKeyhole size={14} aria-hidden="true" />}
                {count > 0 && (
                  <span className="nav-count" aria-label={`${count} items`}>{count > 99 ? "99+" : count}</span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <button
            type="button"
            className="nav-item"
            onClick={() => setTheme((value) => (value === "dark" ? "light" : "dark"))}
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            <span>{theme === "dark" ? "Light appearance" : "Dark appearance"}</span>
          </button>
          <div className="sidebar-user">
            <Avatar src={isAdmin ? user.photoURL : profile?.photoURL || user.photoURL} name={isAdmin ? staffName : profile?.fullName || user.displayName || user.email} />
            <div className="sidebar-user-copy">
              <strong>{isAdmin ? staffName : profile?.fullName || user.displayName || "Learner"}</strong>
              <span>{isMasterAdmin ? "Master administrator" : isAdmin ? adminProfile?.role || "Admissions administrator" : "Applicant"}</span>
            </div>
            <button type="button" className="icon-button" aria-label="Sign out" onClick={() => signOut(auth)}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      <main className="portal-main">
        <header className="topbar">
          <div>
            <span className="eyebrow">{isAdmin ? "ADMISSIONS OPERATIONS" : "MYAPI ADMISSIONS"}</span>
            <h1>{isAdmin ? tabs.find((tab) => tab.id === selectedTab)?.label : tabs.find((tab) => tab.id === selectedTab)?.label}</h1>
          </div>
          <div className="topbar-right">
            {isAdmin ? (
              <>
                <button type="button" className="command-trigger" onClick={() => setCommandPaletteOpen(true)} aria-label="Search applicants, programmes, tickets, or actions">
                  <Search size={16} /><span>Search records and actions</span><kbd>Ctrl K</kbd>
                </button>
                <span className={`cohort-pill intake-status intake-${websiteCatalogue.status === "error" ? "error" : intakeProgramme ? "open" : "closed"}`}>
                  <span className="live-dot" /> {intakeLabel} <b>{intakeStatus}</b>
                </span>
              </>
            ) : <span className="cohort-pill"><span className="live-dot" /> 2026 Intake <b>Open</b></span>}
            <span className="secure-label"><ShieldCheck size={16} /> Secure portal</span>
            <NotificationCenter
              items={notificationItems}
              userId={user.uid}
              isAdmin={isAdmin}
              onNavigate={setSelectedTab}
            />
            <Avatar src={profile?.photoURL || user.photoURL} name={profile?.fullName || user.displayName || user.email} />
          </div>
        </header>

        {dataError && (
          <div className="notice notice-error" role="alert">
            <CircleHelp size={18} /> {dataError}
          </div>
        )}

        {isAdmin ? (
          <AdminWorkspace
            key={adminCommandRequest?.requestId || "initial"}
            tab={selectedTab}
            setAdminTab={setAdminTab}
            applications={applications}
            programs={programs}
            websiteCatalogue={websiteCatalogue}
            payments={payments}
            tickets={tickets}
            aidRequests={aidRequests}
            user={user}
            adminProfile={adminProfile}
            isMasterAdmin={isMasterAdmin}
            theme={theme}
            setTheme={setTheme}
            offerTermsTemplate={offerTermsTemplate}
            offerTermsTemplateStored={offerTermsTemplateStored}
            offerTermsTemplateLoaded={offerTermsTemplateLoaded}
            runAction={runAction}
            downloadPrivateFile={downloadPrivateFile}
            navigationRequest={adminCommandRequest}
          />
        ) : (
          <ParticipantWorkspace
            tab={selectedTab}
            user={user}
            profile={profile}
            applications={applications}
            linkedApplications={linkedApplications}
            programs={programs}
            websiteCatalogue={websiteCatalogue}
            programById={programById}
            currentApplication={currentApplication}
            currentProgram={currentProgram}
            lmsRegistrationApplication={lmsRegistrationApplication}
            rewardsRegistrationApplication={rewardsRegistrationApplication}
            payments={payments}
            tickets={tickets}
            aidRequests={aidRequests}
            runAction={runAction}
            downloadPrivateFile={downloadPrivateFile}
            previewPrivateFile={previewPrivateFile}
          />
        )}
      </main>
      {isAdmin && (
        <CommandPalette
          open={commandPaletteOpen}
          query={commandQuery}
          results={commandResults}
          onQueryChange={setCommandQuery}
          onSelect={handleCommandSelection}
          onClose={() => setCommandPaletteOpen(false)}
        />
      )}
      {!isAdmin && (
        <PortalSupportAssistant
          user={user}
          profile={profile}
          application={currentApplication}
          activeTab={selectedTab}
          onOpenHelp={() => setSelectedTab("help")}
          onTicketCreated={(message) => notify(message)}
        />
      )}
      {notice && <div className={`toast ${notice.kind === "error" ? "toast-error" : ""}`}>{notice.message}</div>}
    </div>
  );
}

function buildPortalNotifications({ isAdmin, applications, tickets, payments, aidRequests }) {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const items = [];
  const add = (kind, id, updatedAt, title, detail, tab) => {
    const timestamp = timestampMillis(updatedAt);
    if (!timestamp || timestamp < cutoff) return;
    items.push({ id: `${kind}:${id}:${timestamp}`, kind, timestamp, title, detail, tab });
  };

  applications.forEach((application) => {
    const stage = application.workflowStage || "screening";
    add(
      "application",
      application.id,
      application.updatedAt || application.createdAt,
      isAdmin ? "Application progress updated" : "Your application was updated",
      `${isAdmin ? `${application.applicantName || application.applicantEmail || "Applicant"} · ` : ""}${application.programName || "Programme"} · ${APPLICATION_STAGE_LABELS[stage] || humanize(stage)}${application.status ? ` · ${humanize(application.status)}` : ""}`,
      "applications",
    );
  });

  tickets.forEach((ticket) => {
    const lastActivity = ticket.updatedAt || ticket.lastReplyAt || ticket.createdAt;
    const sourceLabel = ticket.source === "website" ? "Lisakhanya · Website" : "Admissions portal";
    const title = isAdmin
      ? ticket.status === "closed"
        ? "Support ticket resolved"
        : ticket.lastReplyAuthorRole === "applicant"
        ? "Applicant replied to a support ticket"
        : ticket.lastReplyAuthorRole === "admin"
          ? "Support reply sent"
          : ticket.updatedAt && timestampMillis(ticket.updatedAt) !== timestampMillis(ticket.createdAt)
            ? "Support ticket updated"
            : "New support ticket"
      : ticket.status === "closed"
        ? "Your support ticket was resolved"
        : ticket.lastReplyAuthorRole === "admin"
          ? "Admissions replied to your support ticket"
          : "Your support ticket was updated";
    add(
      "ticket",
      ticket.id,
      lastActivity,
      title,
      `${isAdmin ? `${ticket.applicantName || ticket.applicantEmail || "Applicant"} · ` : ""}${sourceLabel} · ${ticket.subject || "Support request"} · ${humanize(ticket.status || "open")}`,
      isAdmin ? "support" : "help",
    );
  });

  payments.forEach((payment) => {
    add(
      "payment",
      payment.id,
      payment.updatedAt || payment.createdAt,
      isAdmin && payment.status === "submitted" ? "Payment needs verification" : "Payment status updated",
      `${isAdmin ? `${payment.applicantEmail || "Applicant"} · ` : ""}${payment.description || "Payment"} · ${formatMoney(payment.amount)} · ${humanize(payment.status || "submitted")}`,
      "payments",
    );
  });

  aidRequests.forEach((request) => {
    add(
      "financial-aid",
      request.id,
      request.reviewedAt || request.updatedAt || request.createdAt,
      isAdmin && request.status === "pending" ? "Financial-aid request needs review" : "Financial-aid request updated",
      `${isAdmin ? `${request.applicantEmail || "Applicant"} · ` : ""}${formatMoney(request.requestedAmount)} · ${humanize(request.status || "pending")}`,
      "aid",
    );
  });

  return items;
}

function buildApplicantTimelineNotifications(events) {
  const notificationTitles = {
    "stage-review-feedback": "Admissions feedback",
    "affordability-approved": "Affordability step complete",
    "affordability-approved-shared-assessment": "Affordability step complete",
    "assessment-scheduled": "Assessment scheduled",
    "shared-assessment-scheduled": "Assessment scheduled",
    "assessment-submitted": "Assessment submitted",
    "primary-program-selected": "Primary programme preference recorded",
    "assessment-result-finalized": "Assessment result updated",
    "shared-assessment-result-finalized": "Assessment result updated",
    "application-unsuccessful": "Application decision updated",
    "offer-presented": "Offer of study available",
    "registration-handoff": "Registration update",
  };
  return events
    .filter((event) => notificationTitles[event.action])
    .map((event) => ({
      id: `timeline:${event.applicationId}:${event.id}`,
      kind: "application",
      timestamp: timestampMillis(event.createdAt),
      title: notificationTitles[event.action],
      detail: event.summary || "Open My Applications for the latest update.",
      tab: "applications",
    }));
}

function NotificationCenter({ items, userId, isAdmin, onNavigate }) {
  const storageKey = `azania-notifications-read:${userId}`;
  const [open, setOpen] = useState(false);
  const [readIds, setReadIds] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const containerRef = useRef(null);
  const readSet = useMemo(() => new Set(readIds), [readIds]);
  const unreadCount = items.reduce((count, item) => count + (readSet.has(item.id) ? 0 : 1), 0);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutsideClick = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const markRead = (ids) => {
    setReadIds((current) => {
      const next = [...new Set([...current, ...ids])].slice(-100);
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  };
  const openItem = (item) => {
    markRead([item.id]);
    onNavigate(item.tab);
    setOpen(false);
  };
  const displayedItems = items.slice(0, 20);
  const markAllRead = () => markRead(items.map((item) => item.id));

  return (
    <div className="notification-center" ref={containerRef}>
      <button
        type="button"
        className="notification-trigger"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open}
        aria-controls="portal-notification-panel"
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={19} />
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>
      {open && (
        <section className="notification-panel" id="portal-notification-panel" aria-label="Recent notifications">
          <header className="notification-panel-header">
            <div><strong>Notifications</strong><small>{isAdmin ? "Admissions activity" : "Your portal activity"}</small></div>
            <button type="button" className="text-button" onClick={markAllRead} disabled={!unreadCount}>Mark all read</button>
          </header>
          {displayedItems.length ? (
            <div className="notification-list" aria-live="polite">
              {displayedItems.map((item) => (
                <button
                  type="button"
                  className={`notification-item ${readSet.has(item.id) ? "" : "unread"}`}
                  key={item.id}
                  onClick={() => openItem(item)}
                >
                  <span className={`notification-item-icon ${item.kind}`} aria-hidden="true">
                    {item.kind === "application" ? <ClipboardList size={16} />
                      : item.kind === "ticket" ? <Headphones size={16} />
                        : item.kind === "payment" ? <CreditCard size={16} />
                          : item.kind === "financial-aid" ? <HandCoins size={16} />
                            : <Activity size={16} />}
                  </span>
                  <span className="notification-item-copy">
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                    <small>{formatDate(item.timestamp)}</small>
                  </span>
                  {!readSet.has(item.id) && <span className="notification-unread-dot" aria-label="Unread" />}
                </button>
              ))}
            </div>
          ) : (
            <p className="notification-empty">No recent updates. Application, support, payment and funding activity will appear here.</p>
          )}
        </section>
      )}
    </div>
  );
}

function ParticipantWorkspace(props) {
  const {
    tab, user, profile, applications, programs, currentApplication, currentProgram,
    linkedApplications, lmsRegistrationApplication, rewardsRegistrationApplication,
    payments, tickets, aidRequests, runAction, downloadPrivateFile, previewPrivateFile,
  } = props;
  const visibleApplications = [
    ...applications,
    ...linkedApplications.filter((linked) => !applications.some((application) => application.id === linked.id)),
  ];
  const aidApplications = bundleApplicationCases(visibleApplications, visibleApplications, currentApplication?.id);
  const [aidForm, setAidForm] = useState({ applicationId: "", requestedAmount: "", reason: "" });
  const [supportForm, setSupportForm] = useState({ subject: "", message: "" });

  const createSupportTicket = async (event) => {
    event.preventDefault();
    await runAction(async () => {
      const result = await requestSupport("create", {
        name: profile?.fullName || user.displayName || "Applicant",
        email: normalizeEmail(user.email),
        subject: supportForm.subject.trim(),
        message: supportForm.message.trim(),
        category: supportForm.category || "other",
        applicationId: currentApplication?.id || "",
      });
      setSupportForm({ subject: "", message: "", category: "other" });
      if (result.emailWarning) throw new Error(result.emailWarning);
    }, "Your support request has been sent.");
  };

  const createAidRequest = async (event) => {
    event.preventDefault();
    const aidApplication = aidApplications.find((item) => item.id === aidForm.applicationId) || currentApplication;
    if (!aidApplication) return;
    await runAction(async () => {
      await addDoc(collection(db, "financialAidRequests"), {
        applicantUid: user.uid,
        applicationId: aidApplication.id,
        applicantEmail: normalizeEmail(user.email),
        requestedAmount: Number(aidForm.requestedAmount),
        reason: aidForm.reason.trim(),
        status: "pending",
        createdAt: serverTimestamp(),
      });
      setAidForm({ applicationId: aidApplication.id, requestedAmount: "", reason: "" });
    }, "Your financial aid request has been submitted.");
  };

  switch (tab) {
    case "lms":
      return <RegistrationFeaturePage feature="lms" application={lmsRegistrationApplication} />;
    case "rewards":
      return <RegistrationFeaturePage feature="rewards" application={rewardsRegistrationApplication} />;
    case "applications":
      return (
        <ApplicationsPage
          applications={visibleApplications}
          programs={programs}
          user={user}
          runAction={runAction}
          preferredApplicationId={currentApplication?.id}
          previewPrivateFile={previewPrivateFile}
        />
      );
    case "payments":
      return (
        <PaymentsPage
          application={currentApplication}
          program={currentProgram}
          payments={payments}
          user={user}
          runAction={runAction}
          downloadPrivateFile={downloadPrivateFile}
        />
      );
    case "aid":
      return (
        <FinancialAidPage
          requests={aidRequests}
          applications={aidApplications}
          selectedApplication={aidApplications.find((item) => item.id === aidForm.applicationId) || currentApplication}
          form={aidForm}
          setForm={setAidForm}
          onSubmit={createAidRequest}
          hasApplication={Boolean(currentApplication)}
          canApply={(aidApplications.find((item) => item.id === aidForm.applicationId) || currentApplication)?.workflowStage !== "screening"}
        />
      );
    case "help":
      return (
        <HelpPage
          tickets={tickets}
          form={supportForm}
          setForm={setSupportForm}
          onSubmit={createSupportTicket}
          user={user}
        />
      );
    case "profile":
      return (
        <ProfilePage
          user={user}
          profile={profile}
          applications={applications}
          runAction={runAction}
        />
      );
    default:
      return (
        <ApplicantDashboard
          user={user}
          profile={profile}
          applications={visibleApplications}
          programs={programs}
          program={currentProgram}
          application={currentApplication}
          payments={payments}
          tickets={tickets}
          aidRequests={aidRequests}
        />
      );
  }
}

function RegistrationFeaturePage({ feature, application }) {
  const isLms = feature === "lms";
  const enabled = hasRegistrationFeatureAccess(application, feature);
  return (
    <div className="page-stack registration-feature-page">
      <div className="page-intro">
        <div>
          <p className="eyebrow">REGISTRATION BENEFIT</p>
          <h2>{isLms ? "e-Skolo learning" : "Rewards Center"}</h2>
          <p>{isLms
            ? "Your learning space is available through the institute's e-Skolo platform."
            : "Your learner rewards and recognition will be collected here."}</p>
        </div>
        <span className={`status-pill ${enabled ? "status-approved" : "status-neutral"}`}>
          {enabled ? "Access unlocked" : "Locked by admissions"}
        </span>
      </div>
      <section className="panel registration-feature-card">
        <span className="registration-feature-icon">{isLms ? <GraduationCap size={24} /> : <Gift size={24} />}</span>
        <div>
          <p className="eyebrow">{application?.programName || "Registration record"}</p>
          <h3>{isLms ? "Continue your learning journey" : "Recognition grows with your progress"}</h3>
          <p>{enabled
            ? isLms
              ? "Your registration pathway is confirmed and admissions has unlocked the e-Skolo link."
              : "Admissions has unlocked the Rewards Center for your registered learner profile."
            : "Admissions will unlock this feature after confirming your registration pathway."}</p>
          {isLms && enabled && (
            <div className="registration-sso-note" role="note">
              This opens the e-Skolo sign-in page. Seamless single sign-on requires the LMS identity handoff to be connected.
            </div>
          )}
          {enabled && isLms && (
            <a className="button button-primary" href={LMS_PORTAL_URL} target="_blank" rel="noreferrer">
              Open e-Skolo <ExternalLink size={16} />
            </a>
          )}
          {enabled && !isLms && (
            <p className="field-note">The access gate is active. Rewards and eligibility content will appear here when the institute configures the catalogue.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function getApplicantStanding(application, assessment, offerAccepted, affordabilitySubmitted = false) {
  const stage = application?.workflowStage || "screening";
  if (offerAccepted || stage === "enrolled") {
    return humanize(application?.status || "Registration in progress");
  }
  if (stage === "affordability") {
    return affordabilitySubmitted
      ? "Affordability received · awaiting review"
      : "Affordability declaration in progress";
  }
  if (stage === "assessment") {
    if (assessment?.status === "scheduled") return "Assessment scheduled";
    if (assessment?.status === "requested") return "Assessment booking requested";
    if (assessment?.status === "submitted") return "Assessment submitted · awaiting feedback";
    if (assessment?.status === "completed") {
      return assessment.resultPublished
        ? "Assessment decision recorded"
        : "Assessment completed · awaiting feedback";
    }
    if (assessment?.status === "retake-available") {
      return assessment.retakeRequested ? "Retake requested" : "Retake available";
    }
    return "Assessment booking available";
  }
  if (stage === "review") return "Application under review";
  if (stage === "offer") {
    if (application?.offerDecision === "waitlisted") return "Offer waitlist";
    return assessment?.status === "completed" ? "Offer outcome pending" : "Application review complete";
  }
  if (stage === "screening") return "Initial screening in progress";
  return humanize(application?.status || APPLICATION_STAGE_LABELS[stage] || "In progress");
}

function ApplicantDashboard({ user, profile, applications, programs, program, application, payments, tickets, aidRequests }) {
  const applicationCases = bundleApplicationCases(applications, applications, application?.id);
  const offer = useLiveDoc("applications", application?.id, "participant", "offer");
  const affordability = useLiveDoc("applications", application?.id, "participant", "affordability");
  const assessment = useLiveDoc("applications", application?.id, "participant", "assessment");
  if (!application) {
    return (
      <div className="welcome-panel">
        <div className="welcome-mark"><BookOpen size={26} /></div>
        <p className="eyebrow">WELCOME TO YOUR ADMISSIONS SPACE</p>
        <h2>Your application will appear here.</h2>
        <p>
          Sign in with the verified email address used when applying on the Azania
          Paragon website. If you have just been invited, allow the admissions team
          a moment to link your application.
        </p>
        <p className="page-footnote">If you have already applied and still cannot see your record, contact the admissions team through the main Azania Paragon website.</p>
      </div>
    );
  }

  const stage = application.workflowStage || "screening";
  const offerAccepted = offer?.accepted === true;
  const balance = offerAccepted
    ? getApplicationOutstandingBalance(
      application.id,
      getTotalProgramCost({ ...application, offer }, program),
      payments,
    )
    : null;
  const openTickets = tickets.filter(isTicketOpen).length;
  const activeAid = aidRequests.find((request) => request.applicationId === application.id && request.status === "pending");
  const isClosed = ["unsuccessful", "forfeited"].includes(application.workflowStage);
  const hasLinkedProgrammeChoices = getLinkedProgrammeChoices(application, applications).length > 0;
  const progress = isClosed ? 100 : stageProgress(stage);
  const dueDate = offerAccepted ? getNextDueDate(program?.monthlyDueDay) : null;
  const durationMonths = getProgramDurationMonths(program);
  const nextAction = stage === "affordability" && affordability?.status === "submitted"
    ? {
      title: "Affordability declaration received",
      description: "You’ve completed this step. Admissions will review your declaration and any required proof, then open assessment booking when ready.",
      button: "View submitted declaration",
    }
    : stage === "affordability"
    ? {
      title: "Continue your application",
      description: "Complete your affordability declaration and tell admissions who will be responsible for fees.",
      button: "Continue application",
    }
    : stage === "assessment" && assessment?.status === "retake-available"
      ? {
        title: assessment.retakeRequested
          ? "Your retake request is recorded"
          : "A retake is available",
        description: assessment.retakeRequested
          ? "Admissions will confirm the new booking and email the access details."
          : "Request the available retake in My Applications so admissions can confirm a new booking.",
        button: "View retake status",
      }
    : stage === "assessment" && assessment?.status === "scheduled"
      ? {
        title: "Entrance assessment scheduled",
        description: `Confirmed for ${formatDate(assessment.date)} at ${assessment.time || "the scheduled time"}${assessment.mode === "online" ? ". Use the secure email link, confirm your application details, then begin when ready." : ` at ${assessment.venue || "the confirmed venue"}.`}`,
        button: "View assessment appointment",
      }
      : stage === "assessment" && assessment?.status === "requested"
        ? {
          title: "Assessment booking requested",
          description: `Your request for ${formatDate(assessment.date)} at ${assessment.time || "your preferred time"} has been received. Admissions will confirm the appointment and send the secure access details.`,
          button: "View booking request",
        }
        : stage === "assessment"
          && assessment?.status === "submitted"
          && assessment?.resultPublished !== true
          && hasLinkedProgrammeChoices
          ? {
            title: "Choose your primary programme",
            description: "Select which of your programme choices is primary before admissions finalizes your assessment result.",
            button: "Choose primary programme",
          }
        : stage === "assessment" && assessment?.status === "submitted"
          ? {
            title: "Assessment submitted · awaiting feedback",
            description: "Your responses are with admissions for review. Your section feedback and next step will appear after the result is returned.",
            button: "View assessment status",
          }
          : stage === "assessment" && assessment?.status === "completed" && assessment?.resultPublished !== true
            ? {
              title: "Assessment completed · awaiting feedback",
              description: "Admissions is reviewing your completed assessment. You will receive your section feedback after the final decision.",
              button: "View assessment status",
            }
        : stage === "assessment"
      ? {
        title: "Schedule your entrance assessment",
        description: "Choose an available assessment time and review the booking details.",
        button: "Schedule assessment",
            cue: "Booking window open · choose a future date and time.",
      }
      : stage === "offer" && !offerAccepted
        ? {
          title: application.offerDecision === "waitlisted"
            ? "Your application is on the offer waitlist"
            : offer?.status === "presented"
              ? "Review your offer of study"
              : "Admissions is finalizing your outcome",
          description: application.offerDecision === "waitlisted"
            ? "No formal offer has been issued. Admissions will contact you if your standing changes."
            : offer?.status === "presented"
            ? "Review the programme costs and terms before accepting or declining."
            : "Your application review is complete. If an offer is approved, its official terms will be shared here.",
          button: offer?.status === "presented" ? "Review offer" : "View application",
        }
        : stage === "enrolled" || offerAccepted
          ? {
            title: "Your offer is accepted",
            description: "Watch for registration and orientation information from admissions.",
            button: "View registration details",
          }
          : stage === "review"
            ? {
              title: "Your application is under review",
              description: "Your completed application is with admissions. We will share a decision by email.",
              button: "Track application",
            }
            : stage === "screening"
              ? {
                title: "Your application is being reviewed",
                description: "Admissions will open the next step when the initial review is complete.",
                button: "View application",
              }
              : {
                title: "Check your application update",
                description: "Review the latest standing and next steps for this application.",
                button: "View application",
              };
  const applicationStanding = getApplicantStanding(
    application,
    assessment,
    offerAccepted,
    affordability?.status === "submitted",
  );

  return (
    <div className="page-stack">
      <section className="welcome-banner">
        <div className="welcome-banner-content">
          <span className="eyebrow eyebrow-on-dark">YOUR JOURNEY, MADE CLEAR</span>
          <h2>Welcome{profile?.fullName || user.displayName ? `, ${(profile?.fullName || user.displayName).split(" ")[0]}` : ""}.</h2>
          <p>Every next step is here, with your admissions team alongside you.</p>
          <div className="progress-heading">
            <span>{isClosed ? "Application outcome recorded" : `Application journey · Step ${Math.max(1, STAGE_ORDER.indexOf(stage) + 1)} of ${STAGE_ORDER.length}`}</span>
            <strong>{progress}%</strong>
          </div>
          <div className="progress-momentum">
            <div className="progress-ring" style={{ "--progress": `${progress * 3.6}deg` }} aria-label={`${progress}% complete`}>
              <span>{progress}%</span>
            </div>
            <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
          </div>
        </div>
        <div className="banner-art"><div className="banner-art-core"><GraduationCap size={42} /></div><div className="reviewer-badge"><strong>Admissions Team</strong><span>Avg response under 24h</span></div></div>
      </section>

      <section className="dashboard-next-action" aria-labelledby="dashboard-next-action-title">
        <span className="dashboard-next-action-icon"><Activity size={20} /></span>
        <div className="dashboard-next-action-copy">
          <span className="eyebrow">YOUR NEXT ACTION</span>
          <h3 id="dashboard-next-action-title">{nextAction.title}</h3>
          <p>{nextAction.description}</p>
          {nextAction.cue && <span className="dashboard-next-action-cue"><CalendarDays size={13} /> {nextAction.cue}</span>}
        </div>
        <button
          type="button"
          className="button button-primary"
          onClick={() => document.dispatchEvent(new CustomEvent("navigate-tab", { detail: "applications" }))}
        >
          {nextAction.button}<ArrowRight size={16} />
        </button>
      </section>

      <div className="stat-grid">
        <StatCard label="Application standing" value={applicationStanding} title={applicationStanding} icon={ClipboardList} tone="green" />
        <StatCard label={offerAccepted ? "Outstanding balance" : "Fees payable"} value={offerAccepted ? formatMoney(balance) : "Not due yet"} icon={Wallet} tone="gold" onClick={() => document.dispatchEvent(new CustomEvent("navigate-tab", { detail: "payments" }))} />
        <StatCard label="Next payment due" value={offerAccepted ? (balance ? formatDate(dueDate) : "No balance due") : "After offer acceptance"} icon={CalendarDays} tone="blue" />
        <StatCard label="Open support requests" value={String(openTickets)} icon={Headphones} tone="lavender" onClick={() => document.dispatchEvent(new CustomEvent("navigate-tab", { detail: "help" }))} />
      </div>

      <div className="content-grid">
        <section className="panel timeline-panel">
          <PanelHeading eyebrow="YOUR NEXT STEPS" title="Application timeline" action="My Applications" onAction={() => document.dispatchEvent(new CustomEvent("navigate-tab", { detail: "applications" }))} />
          <ApplicationTimeline application={application} affordability={affordability} assessment={assessment} offer={offer} />
        </section>
        <section className="panel standing-panel">
          <PanelHeading eyebrow="PROGRAMME" title={application.programName || program?.name || "Your programme"} />
          <div className="standing-detail">
            <span className="status-dot" />
            <div>
              <strong>{applicationStanding}</strong>
              <span>Current admissions standing</span>
            </div>
          </div>
          <div className="detail-row"><span>Applicant ID</span><strong className="copy-value">{application.id.slice(0, 10).toUpperCase()} <CopyButton value={application.id.slice(0, 10).toUpperCase()} /></strong></div>
          <div className="detail-row"><span>{offer?.status === "presented" ? "Offer total" : "Estimated programme cost"}</span><strong>{program || offer?.totalProgramCost != null ? formatMoney(getTotalProgramCost({ ...application, offer }, program)) : "To be confirmed"}</strong></div>
          <div className="detail-row"><span>Programme duration</span><strong>{durationMonths ? `${durationMonths} months` : "To be confirmed"}</strong></div>
          <div className="detail-row"><span>Financial aid</span><strong>{activeAid ? "Under review" : aidRequests.some((request) => request.applicationId === application.id) ? "Request recorded" : application.financialAidRequested ? "Interest recorded" : "No active request"}</strong></div>
          <div className="soft-note"><ShieldCheck size={16} /> {offerAccepted ? "Your accepted offer determines the payable balance." : "This programme estimate is not a fee due. Payment obligations begin only after you accept an offer."}</div>
        </section>
      </div>
      {(applicationCases.length > 1 || applicationCases.some((item) => item.bundleApplicationIds?.length > 1)) && (
        <section className="panel linked-applications-panel">
          <PanelHeading eyebrow="PROGRAMME CHOICES" title="Your application cases" action="Review details" onAction={() => document.dispatchEvent(new CustomEvent("navigate-tab", { detail: "applications" }))} />
          {applicationCases.map((item) => {
            const linkedProgram = item.id === application.id ? program : null;
            const choices = item.workflowStage === "offer"
              ? [item.programName || linkedProgram?.name || "Programme choice"]
              : item.bundleProgrammeNames || [item.programName || linkedProgram?.name || "Programme choice"];
            return (
              <div className="linked-application-row" key={item.id}>
                <div><strong>{choices.join(" · ")}</strong><span>{cohortForApplication(item, programs) || "Cohort to be confirmed"} · {item.workflowStage === "offer" ? "Separate programme offer" : "One bundled application"} · {item.id === application.id && stage === "affordability" && affordability?.status === "submitted" ? "Affordability received · awaiting admissions review" : APPLICATION_STAGE_LABELS[item.workflowStage] || "Application update"}</span></div>
                <span className={`status-pill status-${statusClass(item.status)}`}>{humanize(item.status || "In progress")}</span>
              </div>
            );
          })}
        </section>
      )}
      <p className="page-footnote">Signed in as {user.email}</p>
    </div>
  );
}

function ApplicationsPage({ applications, programs, user, runAction, preferredApplicationId, previewPrivateFile }) {
  if (!applications.length) {
    return <EmptyState icon={ClipboardList} title="No linked application yet" body="Your application will appear after admissions links it to your verified email address." />;
  }
  const applicationCases = bundleApplicationCases(applications, applications, preferredApplicationId);
  const journeys = groupOfferStageChoices(applicationCases, STAGE_ORDER, preferredApplicationId);
  const programmeChoiceCount = new Set(applicationCases.flatMap((application) => (
    application.bundleApplicationIds || [application.id]
  ))).size;
  const bundleNotices = [];
  const seenBundleIds = new Set();
  applicationCases.forEach((application) => {
    if (!application.applicationGroupId || seenBundleIds.has(application.applicationGroupId)) return;
    const choices = getLinkedProgrammeChoices(application, applications);
    if (!choices.length) return;
    seenBundleIds.add(application.applicationGroupId);
    bundleNotices.push({ application, choices });
  });
  const focusChoice = (applicationId) => {
    const journey = journeys.find(({ application: candidate }) => (
      candidate.id === applicationId || candidate.bundleApplicationIds?.includes(applicationId)
    ));
    const focusId = journey?.application.id || applicationId;
    requestAnimationFrame(() => {
      const target = document.getElementById(`application-case-${focusId}`);
      target?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
      target?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="page-stack">
      <div className="page-intro">
        <div><p className="eyebrow">{journeys.length} application {journeys.length === 1 ? "journey" : "journeys"} · {programmeChoiceCount} programme {programmeChoiceCount === 1 ? "choice" : "choices"}</p><p>Follow your progress one step at a time. If you chose two programmes, admissions will show a separate decision for each at the offer stage.</p></div>
        <span className="count-pill">2026 Intake</span>
      </div>
      {bundleNotices.map(({ application, choices }) => (
        <ProgrammeChoicesNotice
          key={application.applicationGroupId}
          application={application}
          choices={choices}
          user={user}
          runAction={runAction}
          onSelectChoice={focusChoice}
        />
      ))}
      {journeys.map(({ application, additionalChoices }) => (
        <div className="application-journey-group" key={application.id}>
          {application.applicantUid === user.uid
            ? <ApplicationDetail
              application={application}
              programs={programs}
              program={programs.find((item) => item.id === application.programId)}
              user={user}
              runAction={runAction}
              previewPrivateFile={previewPrivateFile}
            />
            : <LinkedApplicationSummary
              application={application}
              programs={programs}
            />}
          {additionalChoices.map((choice) => (
            choice.applicantUid === user.uid
              ? <ProgrammeOutcomeCard
                key={choice.id}
                application={choice}
                program={programs.find((item) => item.id === choice.programId)}
                user={user}
                runAction={runAction}
              />
              : <LinkedApplicationSummary
                key={choice.id}
                application={choice}
                programs={programs}
              />
          ))}
        </div>
      ))}
    </div>
  );
}

function LinkedApplicationSummary({ application, programs }) {
  const program = programs.find((item) => item.id === application.programId);
  const invitationWasSent = ["pending", "sending", "sent"].includes(application.invitationStatus);
  const message = invitationWasSent
    ? "Admissions issued a separate continuation link for this programme choice. Open that email link to connect this case to your portal account."
    : "This programme choice is linked to your original application and is still being reviewed. Its application steps will open if admissions sends a continuation invitation.";

  return (
    <article className="panel application-card linked-application-card" id={`application-case-${application.id}`} tabIndex="-1">
      <header className="application-card-header">
        <div>
          <span className="eyebrow">{application.reference || `APPLICATION ${application.id.slice(0, 8).toUpperCase()}`}</span>
          <h3>{application.programName || program?.name || "Programme application"}</h3>
          <p>{application.faculty || program?.faculty || "Azania Paragon Institute"}{cohortForApplication(application, programs) ? ` · ${cohortForApplication(application, programs)}` : ""}</p>
        </div>
        <span className="status-pill status-pending">{invitationWasSent ? "Continuation link issued" : "Admissions review"}</span>
      </header>
      <div className="workflow-section">
        <div className="readback-grid">
          <Readback label="Programme choice" value={application.programName || program?.name} />
          <Readback label="Current stage" value={APPLICATION_STAGE_LABELS[application.workflowStage] || "Initial screening"} />
          <Readback label="Admissions standing" value={application.status} />
        </div>
        <div className="soft-note"><CircleHelp size={17} /> {message}</div>
      </div>
    </article>
  );
}

function ProgrammeChoicesNotice({ application, choices, user, runAction, onSelectChoice }) {
  const [activeChoice, setActiveChoice] = useState("");
  const [primaryChoiceSelection, setPrimaryChoiceSelection] = useState({ applicationId: "", id: "" });
  const [savingPrimaryChoice, setSavingPrimaryChoice] = useState(false);
  const assessment = useLiveDoc("applications", application?.id, "participant", "assessment");
  const choiceOwnerApplicationId = getPrimaryChoiceApplicationId(
    application,
    choices,
    assessment?.sharedAssessmentApplicationId || "",
    application?.id || "",
  );
  const savedPrimaryChoice = useLiveDoc(
    "applications",
    choiceOwnerApplicationId,
    "participant",
    "primaryChoice",
  );
  const primaryChoiceDraft = primaryChoiceSelection.applicationId === choiceOwnerApplicationId
    ? primaryChoiceSelection.id
    : savedPrimaryChoice?.primaryApplicationId || "";
  if (!application?.applicationGroupId || !choices?.length) return null;
  const groupedChoices = [application, ...choices];
  const namesFromSource = application.programChoices
    || String(application.sourceFields?.["Selected Programs"] || "").split(/[|;\n]/).map((name) => name.trim()).filter(Boolean);
  const orderedChoices = namesFromSource.length
    ? namesFromSource.map((name) => groupedChoices.find((choice) => choice.programName === name)).filter(Boolean)
    : groupedChoices;
  const programmeNames = orderedChoices.map((choice) => choice.programName).filter(Boolean);
  if (programmeNames.length < 2) return null;
  const primaryChoiceAvailable = assessment?.status === "submitted"
    && assessment.resultPublished !== true
    && orderedChoices.length > 1;
  const selectedPrimaryChoice = orderedChoices.find((choice) => choice.id === primaryChoiceDraft);
  const primaryChoiceAlreadySaved = savedPrimaryChoice?.primaryApplicationId === primaryChoiceDraft
    && savedPrimaryChoice?.primaryProgramId === selectedPrimaryChoice?.programId
    && savedPrimaryChoice?.primaryProgramName === selectedPrimaryChoice?.programName;
  const savePrimaryChoice = () => {
    if (!selectedPrimaryChoice) return;
    setSavingPrimaryChoice(true);
    void runAction(async () => {
      if (!user?.uid) throw new Error("Sign in again before saving your primary programme choice.");
      await setDoc(doc(db, "applications", choiceOwnerApplicationId, "participant", "primaryChoice"), {
        primaryApplicationId: selectedPrimaryChoice.id,
        primaryProgramId: selectedPrimaryChoice.programId,
        primaryProgramName: selectedPrimaryChoice.programName,
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: choiceOwnerApplicationId,
        actorUid: user.uid,
        actorName: (user.displayName || user.email || "Applicant").slice(0, 120),
        action: "primary-program-selected",
        summary: `Primary programme preference recorded: ${selectedPrimaryChoice.programName}`,
      });
    }, "Primary programme choice saved. Admissions can now finalize your assessment result.")
      .finally(() => setSavingPrimaryChoice(false));
  };
  return (
    <div className="programme-choice-notice">
      <div className="programme-choice-heading"><BookOpen size={17} /><div><span className="eyebrow">BUNDLED PROGRAMME CHOICES</span><strong>One application journey, two programme preferences</strong></div></div>
      <div className="programme-choice-chips" role="group" aria-label="Programme choices">
        {programmeNames.map((name, index) => (
          <button
            type="button"
            key={name}
            className={activeChoice === name ? "active" : ""}
            aria-label={`${index === 0 ? "First" : "Second"} programme preference: ${name}`}
            aria-pressed={activeChoice === name}
            onClick={() => {
              setActiveChoice(name);
              onSelectChoice?.(orderedChoices.find((choice) => choice.programName === name)?.id);
            }}
          >
            <span>{index + 1}</span><span className="preference-label">{index === 0 ? "First choice" : "Second choice"}</span>{name}
          </button>
        ))}
      </div>
      <p>These choices share screening, affordability and assessment. At the offer stage, each programme receives its own decision and fee breakdown.</p>
      {activeChoice && <div className="programme-choice-detail" role="status"><strong>{activeChoice}</strong><span>Its current standing and next steps are shown below.</span></div>}
      {primaryChoiceAvailable && (
        <section className="primary-choice-panel" aria-labelledby={`primary-choice-${application.applicationGroupId}`}>
          <div className="programme-choice-heading">
            <CheckCircle2 size={17} />
            <div>
              <span className="eyebrow">BEFORE YOUR RESULT IS FINALIZED</span>
              <strong id={`primary-choice-${application.applicationGroupId}`}>Choose your primary programme</strong>
            </div>
          </div>
          <p>Admissions needs this choice before it can finalize and disclose your assessment result. You may update it until then; it records your preference only and does not change your score or guarantee an offer.</p>
          <div className="programme-choice-chips" role="group" aria-label="Choose your primary programme">
            {orderedChoices.map((choice, index) => (
              <button
                type="button"
                key={choice.id}
                className={primaryChoiceDraft === choice.id ? "active" : ""}
                aria-pressed={primaryChoiceDraft === choice.id}
                onClick={() => setPrimaryChoiceSelection({
                  applicationId: choiceOwnerApplicationId,
                  id: choice.id,
                })}
              >
                <span>{index + 1}</span><span className="preference-label">Make primary</span>{choice.programName}
              </button>
            ))}
          </div>
          <div className="primary-choice-actions">
            <span role="status">
              {primaryChoiceAlreadySaved
                ? `Saved primary choice: ${savedPrimaryChoice.primaryProgramName}`
                : savedPrimaryChoice?.primaryProgramName
                  ? `Current primary choice: ${savedPrimaryChoice.primaryProgramName}. Save to update it.`
                  : "No primary programme has been selected yet."}
            </span>
            <button
              type="button"
              className="button button-primary"
              disabled={!selectedPrimaryChoice || primaryChoiceAlreadySaved || savingPrimaryChoice}
              onClick={savePrimaryChoice}
            >
              {savingPrimaryChoice
                ? "Saving choice…"
                : savedPrimaryChoice?.primaryApplicationId
                  ? "Update primary choice"
                  : "Confirm primary choice"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function OfferDocumentView({
  offer,
  application,
  program,
  eligibilitySummary,
  isPreview = false,
  previewApproved = false,
  onApprovePreview,
  onAccept,
  onDecline,
}) {
  const [signature, setSignature] = useState(offer?.applicantSignature || "");
  const [acknowledgements, setAcknowledgements] = useState(
    Array.isArray(offer?.acknowledgements)
      ? offer.acknowledgements.map(Boolean)
      : [false, false, false, false],
  );
  const eligibility = offer?.eligibilitySummary || eligibilitySummary || {};
  const aidSummary = Array.isArray(offer?.aidSummary) ? offer.aidSummary : [];
  const upfrontPayments = getUpfrontPaymentOptions(offer);
  const accepted = offer?.accepted === true;
  const allAcknowledged = acknowledgements.length === 4
    && acknowledgements.every(Boolean);
  const printOffer = () => window.print();
  const updateAcknowledgement = (index) => {
    setAcknowledgements((current) => current.map((value, itemIndex) => (
      itemIndex === index ? !value : value
    )));
  };

  return (
    <section className="offer-document-shell">
      <div className="offer-document-toolbar">
        <div>
          <span className="eyebrow">{isPreview ? "ADMIN OFFER REVIEW" : "OFFER DOCUMENT"}</span>
          <strong>{isPreview ? "Review before issuing" : accepted ? "Accepted offer document" : "Review and accept"}</strong>
        </div>
        <div className="offer-document-toolbar-actions">
          {(isPreview || accepted) && (
            <button type="button" className="button button-outline" onClick={printOffer}>
              <ArrowDownToLine size={15} /> {accepted ? "Download signed offer" : "Print preview"}
            </button>
          )}
          {isPreview && (
            <button type="button" className="button button-primary" onClick={onApprovePreview} disabled={previewApproved}>
              {previewApproved ? "Preview approved" : "Approve offer document"}
            </button>
          )}
        </div>
      </div>
      <div className="offer-document">
        <article className="offer-document-page">
          <div className="offer-document-header">
            <div><span>AZANIA PARAGON INSTITUTE</span><strong>Offer of Study</strong></div>
            <small>Application {application?.reference || application?.id}</small>
          </div>
          <div className="offer-document-cover">
            <p className="eyebrow">FORMAL OFFER DOCUMENT</p>
            <h2>Offer of Study</h2>
            <p>This document records the programme, fees, support, terms and applicant acknowledgement for the selected learner.</p>
          </div>
          <div className="offer-document-grid">
            <Readback label="Applicant" value={application?.applicantName || application?.applicantEmail} />
            <Readback label="Programme" value={application?.programName || program?.name} />
            <Readback label="Faculty" value={application?.faculty || program?.faculty} />
            <Readback label="Offer valid until" value={formatDate(offer?.validUntil)} />
          </div>
          <div className="offer-document-legal-note offer-upfront-note">
            <strong>Offer status</strong>
            <p>This offer is issued only for the selected learner and is subject to the conditions, payment terms and registration requirements stated in this document.</p>
          </div>
        </article>

        <article className="offer-document-page">
          <div className="offer-document-header">
            <div><span>AZANIA PARAGON INSTITUTE</span><strong>Eligibility & admission evidence</strong></div>
            <small>Page 2 of 4</small>
          </div>
          <h3>Programme requirement and learner evidence</h3>
          <p className="offer-document-introduction">The offer evidence below compares the learner's submitted school record and entrance-assessment performance against the published requirement for {eligibility.programmeName || program?.name || "the selected programme"} ({eligibility.requiredGrade == null ? "grade requirement not stated" : `Grades ${eligibility.requiredGrade}${eligibility.maximumGrade == null ? " and above" : `–${eligibility.maximumGrade}`}`} ).</p>
          <div className="offer-document-score-grid">
            <Readback label="Current grade" value={eligibility.currentGrade ?? "Not recorded"} />
            <Readback label="Programme minimum" value={eligibility.requiredGrade ?? "Not stated"} />
            <Readback label="Maximum grade" value={eligibility.maximumGrade ?? "No maximum"} />
            <Readback
              label="Requirement status"
              value={!eligibility.requirementAvailable
                ? "Requirement or grade unavailable"
                : eligibility.requirementMet ? "Requirement met" : "Requirement not met"}
            />
            <Readback label="School score" value={eligibility.schoolScore == null ? "Unavailable" : `${eligibility.schoolScore.toFixed(1)} / 100`} />
            <Readback label="Assessment score" value={eligibility.assessmentScore == null ? "Unavailable" : `${eligibility.assessmentScore.toFixed(1)} / 100`} />
            <Readback label="Combined score" value={eligibility.compositeScore == null ? "Unavailable" : `${eligibility.compositeScore.toFixed(1)} / 100`} />
          </div>
          <div className="offer-document-section-table">
            <strong>Entrance assessment sections</strong>
            {(eligibility.assessmentSections || []).length
              ? eligibility.assessmentSections.map((section) => (
                <div key={section.title}><span>{section.title}</span><b>{section.percentage}%</b></div>
              ))
              : <p>No section scores were recorded.</p>}
          </div>
          <div className="offer-document-section-table">
            <strong>School learning record</strong>
            {(eligibility.schoolRecords || []).length
              ? eligibility.schoolRecords.map((record) => (
                <div key={`${record.learningArea}-${record.result}`}><span>{record.learningArea}</span><b>{record.result}%</b></div>
              ))
              : <p>No school learning record was available.</p>}
          </div>
          <p className="offer-document-calculation-note">School mark = the sum of five submitted school-learning percentages ÷ 5. Entrance-assessment mark = the sum of three section percentages ÷ 3. Composite = (school mark + entrance-assessment mark) ÷ 2. The composite is reported out of 100.</p>
        </article>

        <article className="offer-document-page">
          <div className="offer-document-header">
            <div><span>AZANIA PARAGON INSTITUTE</span><strong>Fees, aid & payment schedule</strong></div>
            <small>Page 3 of 4</small>
          </div>
          <h3>Fee statement</h3>
          <div className="offer-document-grid">
            <Readback label="Programme tuition" value={formatMoney(offer?.totalProgramCost)} />
            <Readback label="Tuition support" value={`−${formatMoney(offer?.approvedSupportAmount)}`} />
            <Readback label="Net tuition" value={formatMoney(offer?.netTuition)} />
            <Readback label="Registration fee" value={formatMoney(offer?.registrationFee)} />
            <Readback label="Total payable" value={formatMoney(offer?.totalPayable)} />
            <Readback label="Monthly amount" value={formatMoney(offer?.monthlyInstallment)} />
            <Readback label="Monthly due day" value={offer?.paymentDueDay ? `Day ${offer.paymentDueDay} each month` : "To be confirmed"} />
            <Readback label="Payment method" value={offer?.paymentMethodLabel || "Contact admissions"} />
          </div>
          <div className="offer-document-legal-note">
            <strong>Required upfront payment</strong>
            {upfrontPayments.registrationDue > 0 && upfrontPayments.firstTuitionDue > 0
              ? <p>Registration of {formatMoney(upfrontPayments.registrationDue)} is due upfront. Pay it separately, or combine it with the first tuition instalment for a total of {formatMoney(upfrontPayments.combinedDue)}. If paid separately, the first tuition instalment of {formatMoney(upfrontPayments.firstTuitionDue)} remains due by the monthly payment date (day {offer?.paymentDueDay || "to be confirmed"}).</p>
              : upfrontPayments.registrationDue > 0
                ? <p>Registration of {formatMoney(upfrontPayments.registrationDue)} is due upfront and may be paid separately. No monthly tuition instalment is currently configured in this offer.</p>
                : upfrontPayments.firstTuitionDue > 0
                  ? <p>No registration balance is due after the recorded waiver. The first tuition instalment of {formatMoney(upfrontPayments.firstTuitionDue)} is due by the monthly payment date (day {offer?.paymentDueDay || "to be confirmed"}).</p>
                  : <p>No registration or monthly instalment is due upfront under this offer.</p>}
          </div>
          {offer?.paymentInstructions && <div className="offer-document-legal-note"><strong>Payment instructions</strong><p>{offer.paymentInstructions}</p></div>}
          <div className="offer-document-aid-table">
            <strong>Financial aid award schedule</strong>
            <table>
              <thead><tr><th>Award granted</th><th>Award type</th><th>Amount applied</th><th>Terms</th></tr></thead>
              <tbody>{aidSummary.length ? aidSummary.map((aid, index) => (
                <tr key={`${aid.awardType}-${index}`}>
                  <td><input aria-label={`${aid.terms} granted`} type="checkbox" checked disabled /></td>
                  <td>{aid.terms}</td>
                  <td>{formatMoney(aid.amount)}</td>
                  <td>{aid.months ? `Monthly · ${aid.months} month(s)` : "Once-off"}</td>
                </tr>
              )) : (
                <tr>
                  <td><input aria-label="Financial aid not granted" type="checkbox" checked={false} disabled /></td>
                  <td>No financial-aid award granted</td>
                  <td>{formatMoney(0)}</td>
                  <td>No aid terms apply; full fees remain payable</td>
                </tr>
              )}</tbody>
            </table>
          </div>
          {Array.isArray(offer?.paymentSchedule) && offer.paymentSchedule.length > 0 && (
            <div className="offer-document-payment-table">
              <strong>Payment schedule</strong>
              <table>
                <thead><tr><th>Month</th><th>Gross</th><th>Aid applied</th><th>Amount due</th></tr></thead>
                <tbody>{offer.paymentSchedule.map((installment) => (
                  <tr key={installment.month}>
                    <td>{installment.month}</td>
                    <td>{formatMoney(installment.grossAmount)}</td>
                    <td>{formatMoney(installment.supportAmount)}</td>
                    <td>{formatMoney(installment.amount)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </article>

        <article className="offer-document-page">
          <div className="offer-document-header">
            <div><span>AZANIA PARAGON INSTITUTE</span><strong>Terms, acknowledgements & signature</strong></div>
            <small>Page 4 of 4</small>
          </div>
          <h3>Terms and conditions</h3>
          <p className="offer-document-terms">{offer?.terms || DEFAULT_OFFER_TERMS}</p>
          <div className="offer-document-acknowledgements">
            <strong>Applicant acknowledgements</strong>
            {[
              "I confirm that the programme, validity date, fees and payment schedule stated in this document are correct.",
              "I acknowledge the financial aid, deductions and remaining balance shown in this offer.",
              "I understand that registration, orientation and programme access remain subject to completion of required enrolment steps.",
              "I confirm that I have reviewed the terms and consent to the use of my information for admissions and enrolment processing.",
            ].map((label, index) => (
              <label key={label}>
                <input
                  type="checkbox"
                  checked={accepted ? Boolean(offer?.acknowledgements?.[index]) : acknowledgements[index]}
                  disabled={accepted || isPreview}
                  onChange={() => updateAcknowledgement(index)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <label className="offer-document-signature">
            Applicant signature
            <input
              value={accepted ? offer?.applicantSignature || "" : signature}
              disabled={accepted || isPreview}
              onChange={(event) => setSignature(event.target.value)}
              maxLength={120}
              placeholder="Type your full name as your electronic signature"
            />
          </label>
          {!isPreview && !accepted && (
            <div className="offer-document-actions">
              <button type="button" className="button button-primary" disabled={!allAcknowledged || signature.trim().length < 3} onClick={() => onAccept?.({
                signature: signature.trim(),
                acknowledgements,
              })}>Accept offer and sign <Check size={15} /></button>
              <button type="button" className="button button-outline" onClick={() => onDecline?.()}>Decline offer</button>
            </div>
          )}
          {accepted && <div className="success-callout"><CheckCircle2 size={17} /> Offer accepted and signed on {formatDate(offer.acceptedAt)}.</div>}
        </article>
      </div>
    </section>
  );
}

function ProgrammeOutcomeCard({ application, program, user, runAction }) {
  const offer = useLiveDoc("applications", application.id, "participant", "offer");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const rejected = application.offerDecision === "rejected"
    || (application.workflowStage === "unsuccessful" && !offer?.accepted);
  const forfeited = application.workflowStage === "forfeited";
  const declined = offer?.declined === true || application.offerDecision === "declined";
  const accepted = offer?.accepted === true;
  const status = rejected
    ? "Not selected"
    : forfeited
      ? "Choice closed"
      : declined
        ? "Offer declined"
        : accepted
          ? "Offer accepted"
          : offer?.status === "presented"
            ? "Offer ready"
            : "Outcome being prepared";
  const statusTone = rejected || declined
    ? "status-rejected"
    : accepted || forfeited
      ? "status-approved"
      : "status-pending";
  const acceptOffer = (acceptance) => runAction(
    () => requestOfferResponse(application.id, "accept", acceptance, user),
    "Offer accepted. The admissions team will share registration details.",
  );
  const declineOffer = () => runAction(
    () => requestOfferResponse(application.id, "decline", {}, user),
    "Offer declined. Any other programme choices remain active.",
  );

  return (
    <article className="panel programme-outcome-card" id={`application-case-${application.id}`} tabIndex="-1">
      <button
        type="button"
        className="programme-outcome-toggle"
        aria-expanded={detailsOpen}
        aria-controls={`programme-outcome-details-${application.id}`}
        onClick={() => setDetailsOpen((current) => !current)}
      >
        <span className="programme-outcome-symbol">
          {rejected ? <X size={22} /> : accepted ? <CheckCircle2 size={22} /> : <FileText size={22} />}
        </span>
        <span className="programme-outcome-copy">
          <span className="eyebrow">SEPARATE PROGRAMME DECISION</span>
          <strong>{application.programName || program?.name || "Programme choice"}</strong>
          <small>{rejected
            ? "Admissions did not select this programme choice."
            : forfeited
              ? "This choice closed after another programme offer was accepted."
              : declined
                ? "You declined this programme offer."
                : accepted
                  ? "You accepted this programme offer."
                  : offer?.status === "presented"
                    ? "Your formal offer is ready to review."
                    : "Admissions is preparing this programme outcome."}</small>
        </span>
        <span className={`status-pill ${statusTone}`}>{status}</span>
        <ChevronDown className={detailsOpen ? "programme-outcome-chevron open" : "programme-outcome-chevron"} size={18} />
      </button>
      {detailsOpen && (
        <div className="programme-outcome-details" id={`programme-outcome-details-${application.id}`}>
          {rejected ? (
            <div className="offer-outcome-record">
              <h4>Decision details</h4>
              <p>{application.offerDecisionFeedback || "Admissions completed its review and did not select this programme choice."}</p>
              <div className="offer-outcome-email-status">
                <span>Decision email</span>
                <strong>{application.offerOutcomeEmailStatus === "sent"
                  ? "Sent to the email address on your account"
                  : application.offerOutcomeEmailStatus === "failed"
                    ? "Delivery needs attention; the decision remains available here"
                    : application.offerOutcomeEmailStatus === "sending"
                      ? "Sending"
                      : "Pending"}</strong>
              </div>
            </div>
          ) : forfeited ? (
            <div className="soft-note"><CheckCircle2 size={17} /> Your accepted programme choice remains active. This choice is closed and requires no further action.</div>
          ) : declined ? (
            <div className="soft-note"><CircleHelp size={17} /> Your decision to decline this offer is recorded. Any other programme choice remains separate.</div>
          ) : offer?.status === "presented" || accepted ? (
            <OfferDocumentView
              offer={offer}
              application={application}
              program={program}
              onAccept={acceptOffer}
              onDecline={declineOffer}
            />
          ) : (
            <div className="soft-note"><FileText size={17} /> The formal offer document is not available yet. Only an offer shown here can be accepted or used to make a payment.</div>
          )}
        </div>
      )}
    </article>
  );
}

function ApplicationDetail({ application, programs, program, user, runAction, previewPrivateFile }) {
  const finance = useLiveDoc("applications", application.id, "participant", "affordability");
  const assessment = useLiveDoc("applications", application.id, "participant", "assessment");
  const offer = useLiveDoc("applications", application.id, "participant", "offer");
  const timeline = useLiveCollection("applications", application.id, "timeline");
  const journeyStage = getApplicationJourneyStage(application, STAGE_ORDER);
  const [financeForm, setFinanceForm] = useState({ affordability: "", responsibleParty: "", preferredMethod: "", monthlyCapacity: "", notes: "" });
  const [bookingForm, setBookingForm] = useState({ mode: "in-person", date: "", time: "", venue: "" });
  const [focusedStage, setFocusedStage] = useState(journeyStage);
  const [activityCenterOpen, setActivityCenterOpen] = useState(false);
  const [proofAttachment, setProofAttachment] = useState(null);
  const [proofUploading, setProofUploading] = useState(false);
  const [proofPreviewUrl, setProofPreviewUrl] = useState("");
  const [proofPreviewOpen, setProofPreviewOpen] = useState(false);
  const [proofPreviewBusy, setProofPreviewBusy] = useState(false);
  const [proofPreviewError, setProofPreviewError] = useState("");
  const [retakeDrawerOpen, setRetakeDrawerOpen] = useState(false);
  const [activityFilter, setActivityFilter] = useState("all");
  const proofRequired = application.financialProofRequired ?? program?.financialProofRequired;
  const assessmentSubmitted = assessment?.status === "submitted";

  useEffect(() => {
    setFocusedStage(journeyStage);
  }, [application.workflowStage, application.lastActiveStage, application.offerDecision, journeyStage]);

  useEffect(() => () => {
    if (proofPreviewUrl) URL.revokeObjectURL(proofPreviewUrl);
  }, [proofPreviewUrl]);

  const saveFinance = async (event) => {
    event.preventDefault();
    if (proofRequired && !proofAttachment?.proofPath) {
      window.alert("Attach the required proof before submitting your affordability declaration.");
      return;
    }
    await runAction(async () => {
      await setDoc(doc(db, "applications", application.id, "participant", "affordability"), {
        ...financeForm,
        monthlyCapacity: Number(financeForm.monthlyCapacity) || 0,
        ...(proofAttachment || {}),
        status: "submitted",
        updatedAt: serverTimestamp(),
      }, { merge: true });
      await addTimelineEvent({
        applicationId: application.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "affordability-submitted",
        summary: "Affordability declaration submitted",
      });
    }, "Affordability declaration saved.");
  };

  const attachFinancialProof = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > DRIVE_FILE_LIMIT || !/^(application\/pdf|image\/(jpeg|png))$/.test(file.type)) {
      window.alert("Choose a PDF, JPG or PNG smaller than 3 MB.");
      return;
    }
    setProofUploading(true);
    try {
      const attachment = await uploadApplicationFile(application.id, "financial-proof", file);
      setProofAttachment({ proofPath: attachment.path, proofFileName: attachment.fileName });
    } catch (error) {
      window.alert(`Proof could not be uploaded: ${error.message}`);
    } finally {
      setProofUploading(false);
      event.target.value = "";
    }
  };

  const saveBooking = async (event) => {
    event.preventDefault();
    await runAction(async () => {
      await setDoc(doc(db, "applications", application.id, "participant", "assessment"), {
        ...bookingForm,
        status: "requested",
        requestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      await addTimelineEvent({
        applicationId: application.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "assessment-booking-requested",
        summary: "Entrance assessment booking requested",
      });
    }, "Assessment booking request sent.");
  };

  const requestRetake = () => runAction(async () => {
    await updateDoc(doc(db, "applications", application.id, "participant", "assessment"), {
      retakeRequested: true,
      retakeRequestedAt: serverTimestamp(),
    });
    await addTimelineEvent({
      applicationId: application.id,
      actorUid: user.uid,
      actorName: user.displayName || user.email,
      action: "assessment-retake-requested",
      summary: "Assessment retake requested",
    });
    setRetakeDrawerOpen(false);
  }, "Retake request sent.");

  const openProofPreview = async () => {
    if (!finance?.proofPath) return;
    setProofPreviewOpen(true);
    setProofPreviewBusy(true);
    setProofPreviewError("");
    try {
      const nextUrl = await previewPrivateFile(finance.proofPath);
      setProofPreviewUrl((currentUrl) => {
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        return nextUrl;
      });
    } catch (error) {
      setProofPreviewError(error.message || "The proof could not be opened.");
    } finally {
      setProofPreviewBusy(false);
    }
  };

  const openStageActivity = (stage) => {
    const filter = stage === "assessment" ? "bookings" : "decisions";
    setActivityFilter(filter);
    setActivityCenterOpen(true);
    requestAnimationFrame(() => {
      document.querySelector(".application-activity-center")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "center",
      });
    });
  };

  const closeProofPreview = () => {
    setProofPreviewOpen(false);
    setProofPreviewError("");
    setProofPreviewUrl((currentUrl) => {
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      return "";
    });
  };

  const acceptOffer = (acceptance) => runAction(
    () => requestOfferResponse(application.id, "accept", acceptance, user),
    "Offer accepted. The admissions team will share registration details.",
  );

  const declineOffer = () => runAction(
    () => requestOfferResponse(application.id, "decline", {}, user),
    "Offer declined. Any other programme applications remain active.",
  );

  const stageIndex = Math.max(0, STAGE_ORDER.indexOf(journeyStage));
  const availableStages = STAGE_ORDER.slice(0, stageIndex + 1);
  const activeStage = availableStages.includes(focusedStage) ? focusedStage : journeyStage;
  const terminalJourney = ["unsuccessful", "forfeited"].includes(application.workflowStage);
  const showFinance = activeStage === "affordability";
  const showAssessment = activeStage === "assessment";
  const showOffer = activeStage === "offer" || activeStage === "enrolled";
  const affordabilitySubmitted = finance?.status === "submitted";
  const assessmentStatusLabel = assessment?.status === "requested"
    ? "Awaiting confirmation"
    : assessment?.status === "scheduled"
      ? "Scheduled"
      : assessment?.status === "submitted"
        ? "Submitted · awaiting feedback"
      : humanize(assessment?.status || "Not scheduled");
  const applicationStatus = getApplicantStanding(
    application,
    assessment,
    offer?.accepted === true,
    affordabilitySubmitted,
  );
  const jumpToStage = (stage, index) => {
    if (index > stageIndex) return;
    setFocusedStage(stage);
    requestAnimationFrame(() => {
      const target = document.getElementById(`stage-${stage}`);
      target?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
      target?.focus({ preventScroll: true });
    });
  };
  const filteredTimeline = timeline.filter((event) => (
    activityFilter === "all" || timelineCategory(event) === activityFilter
  ));
  const completedStageFrames = STAGE_ORDER.slice(0, stageIndex + (terminalJourney ? 1 : 0)).map((stage) => ({
    stage,
    title: terminalJourney && stage === journeyStage
      ? application.offerDecision === "rejected"
        ? "Programme outcome recorded"
        : application.workflowStage === "forfeited"
          ? "Programme choice closed"
          : `${APPLICATION_STAGE_LABELS[stage]} outcome recorded`
      : stage === "screening"
      ? "Initial screening complete"
      : stage === "affordability"
        ? "Affordability declaration received"
        : stage === "assessment"
          ? "Entrance assessment complete"
          : stage === "review"
            ? "Application review complete"
            : stage === "offer"
              ? "Offer response recorded"
              : "Registration stage reached",
    message: terminalJourney && stage === journeyStage
      ? application.offerDecision === "rejected"
        ? "Admissions recorded that this programme choice was not selected."
        : application.workflowStage === "forfeited"
          ? "This choice closed after another programme offer was accepted."
          : "Admissions closed this application after completing this stage."
      : stage === "screening"
      ? "Your application passed the initial review."
      : stage === "affordability"
        ? "Your fee plan and responsibility declaration were received."
        : stage === "assessment"
          ? "Your entrance assessment was submitted and is ready for the final review."
          : stage === "review"
            ? "Admissions completed the application review."
            : stage === "offer"
              ? "Your offer response is recorded."
              : "Your registration handoff is in progress.",
    nextStep: terminalJourney && stage === journeyStage
      ? application.offerDecision === "rejected"
        ? "Review the decision details and stage activity below. Contact admissions through Help if you need clarification."
        : application.workflowStage === "forfeited"
          ? "Your accepted programme choice remains active."
          : "Review the recorded feedback or contact admissions through Help."
      : stage === "screening"
      ? "Next: complete the affordability declaration."
      : stage === "affordability"
        ? "Next: request and complete the entrance assessment."
        : stage === "assessment"
          ? "Next: admissions will finalize your assessment decision."
          : stage === "review"
            ? "Next: review the programme outcome."
            : stage === "offer"
              ? "Next: await registration and orientation details."
              : "Next: follow the registration instructions.",
  }));
  const activeStageIndex = STAGE_ORDER.indexOf(activeStage);
  const selectedStageCompleted = activeStageIndex >= 0
    && (activeStageIndex < stageIndex || (terminalJourney && activeStageIndex === stageIndex));
  let stageContextNote = `Viewing ${APPLICATION_STAGE_LABELS[activeStage] || "application progress"}.`;
  if (activeStage === "screening") {
    stageContextNote = selectedStageCompleted
      ? "Initial screening is complete. Review the screening record or continue to the next completed stage."
      : "Your application is in initial screening. Admissions will open the next stage when the review is complete.";
  } else if (activeStage === "affordability") {
    stageContextNote = affordabilitySubmitted
      ? selectedStageCompleted
        ? "Your affordability declaration was received and reviewed. Reopen it to review the submitted record."
        : "Your affordability declaration was received. Admissions will review it before the assessment stage opens."
      : "Complete the affordability declaration so admissions can review your payment plan and evidence.";
  } else if (activeStage === "assessment") {
    if (assessment?.status === "retake-available") {
      stageContextNote = assessment.retakeRequested
        ? "Your retake request is recorded. Admissions will confirm the new booking and email the access details."
        : "A retake is available. Request it here so admissions can confirm a new booking.";
    } else if (assessment?.status === "scheduled") {
      stageContextNote = `Your assessment is scheduled for ${formatDate(assessment.date)} at ${assessment.time || "the confirmed time"}. Review the booking details below.`;
    } else if (assessment?.status === "requested") {
      stageContextNote = "Your booking request was sent. Admissions will confirm availability and email the final appointment details.";
    } else if (assessment?.status === "submitted") {
      stageContextNote = "Your assessment was submitted. Admissions is reviewing it and will communicate the next step.";
    } else if (assessment?.status === "completed") {
      stageContextNote = assessment.resultPublished
        ? "Your assessment decision and section feedback are available below."
        : "Your assessment is complete. Admissions is finalizing the recorded result.";
    } else {
      stageContextNote = "Choose your assessment format and submit a booking request to begin this stage.";
    }
  } else if (activeStage === "review") {
    stageContextNote = selectedStageCompleted
      ? "The application review is complete. Reopen this stage to review the recorded decision."
      : "Your application is under review. Admissions will communicate the decision through the portal and email.";
  } else if (activeStage === "offer") {
    stageContextNote = application.offerDecision === "rejected"
      ? "Admissions recorded an unsuccessful outcome for this programme choice. Review its details and activity below."
      : offer?.accepted
      ? "Your offer is accepted. Registration and orientation instructions will follow."
      : offer?.declined
        ? "You declined this offer. The recorded decision remains available here."
        : offer?.status === "presented"
          ? "Your offer is ready to review. Read the terms, acknowledge the conditions and accept or decline it."
          : "Admissions is preparing your programme outcome. A formal offer will appear here when issued.";
  } else if (activeStage === "enrolled") {
    stageContextNote = "Registration is in progress. Await the registration and orientation instructions from admissions.";
  }
  const activeStageConfirmation = completedStageFrames.find((frame) => frame.stage === activeStage);

  return (
    <article className="panel application-card" id={`application-case-${application.id}`} tabIndex="-1">
      <header className="application-card-header">
        <div>
          <span className="eyebrow">{application.reference || `APPLICATION ${application.id.slice(0, 8).toUpperCase()}`}</span>
          <h3>{application.programName || program?.name || "Programme application"}</h3>
          <p>{application.faculty || program?.faculty || "Azania Paragon Institute"}{cohortForApplication(application, programs) ? ` · ${cohortForApplication(application, programs)}` : ""}</p>
        </div>
        <span className={`status-pill status-${statusClass(applicationStatus)}`} title={applicationStatus}>{applicationStatus}</span>
      </header>
      <div className="application-progress">
        {STAGE_ORDER.map((stage, index) => (
          <button
            type="button"
            className={`step-node ${index <= stageIndex ? "done" : ""} ${index === stageIndex ? "current" : ""}`}
            key={stage}
            onClick={() => jumpToStage(stage, index)}
            disabled={index > stageIndex}
            aria-current={index === stageIndex ? "step" : undefined}
          >
            <span>{index < stageIndex ? <Check size={13} /> : index + 1}</span>
            <small>{APPLICATION_STAGE_LABELS[stage]}</small>
          </button>
        ))}
      </div>
      <section className={`stage-spotlight ${selectedStageCompleted ? "is-complete" : "is-current"}`} aria-live="polite">
        <div className="stage-spotlight-status">
          {selectedStageCompleted ? <CheckCircle2 size={38} /> : <Activity size={34} />}
          <span>{selectedStageCompleted ? "STEP COMPLETE" : "CURRENT STEP"}</span>
        </div>
        <div className="stage-spotlight-copy">
          <h4>{activeStageConfirmation?.title || `${APPLICATION_STAGE_LABELS[activeStage] || "Application step"} in progress`}</h4>
          <p>{activeStageConfirmation?.message || stageContextNote}</p>
          {activeStageConfirmation?.nextStep && <small>{activeStageConfirmation.nextStep}</small>}
        </div>
        <button
          type="button"
          className="button button-outline stage-spotlight-action"
          aria-controls={`stage-${activeStage}`}
          onClick={() => jumpToStage(activeStage, activeStageIndex)}
        >
          View step details <ArrowRight size={15} />
        </button>
      </section>
      {activeStage === "screening" && (
        <section id="stage-screening" tabIndex="-1" className="workflow-section">
          <SectionTitle number="01" title="Initial screening" status={selectedStageCompleted ? "Complete" : "In progress"} />
          <div className="readback-grid">
            <Readback label="Application reference" value={application.reference || application.id} />
            <Readback label="Screening status" value={selectedStageCompleted ? "Initial review complete" : "Admissions is reviewing your application"} />
          </div>
          <button type="button" className="text-link stage-history-link" onClick={() => openStageActivity("screening")}>
            View screening updates <ArrowRight size={14} />
          </button>
        </section>
      )}
      {application.workflowStage === "unsuccessful"
        && !(application.offerDecision === "rejected" && activeStage === "offer") && (
        <div className="soft-note"><CircleHelp size={17} /> {application.offerDecision === "rejected"
          ? "Admissions has recorded a rejected outcome for this application. Contact admissions through Help if you need clarification."
          : "This application is closed. Contact admissions if you need clarification or believe a correction is required."}</div>
      )}
      {application.workflowStage === "forfeited" && (
        <div className="soft-note"><CheckCircle2 size={17} /> This programme choice was closed because you accepted another offer. Your accepted offer remains active.</div>
      )}
      {showFinance && (
        <section id="stage-affordability" tabIndex="-1" className="workflow-section">
          <SectionTitle number="01" title="Affordability & payment responsibility" status={affordabilitySubmitted ? "Submitted · review pending" : "Action needed"} />
          {finance?.status === "submitted" ? (
            <>
              <div className="affordability-receipt">
                <div className="receipt-ribbon"><CheckCircle2 size={16} /> Declaration received · Under review</div>
                <div className="receipt-heading">
                  <div><span>FEE RESPONSIBILITY SUMMARY</span><strong>{finance.responsibleParty || "Responsible person not recorded"}</strong></div>
                  <span>{finance.updatedAt ? formatDate(finance.updatedAt) : "Date pending"}</span>
                </div>
                <div className="receipt-grid">
                  <div><span>Support need</span><strong>{humanize(finance.affordability)}</strong></div>
                  <div><span>Sponsor / payer</span><strong>{finance.responsibleParty || "Not provided"}</strong></div>
                  <div><span>Preferred option</span><strong>{humanize(finance.preferredMethod)}</strong></div>
                  <div><span>Monthly plan</span><strong>{formatMoney(finance.monthlyCapacity)}</strong></div>
                  <div><span>Proof document</span><strong>{finance.proofFileName || "Not uploaded"}</strong></div>
                  {finance.notes && <div className="receipt-note"><span>Notes for admissions</span><strong>{finance.notes}</strong></div>}
                </div>
                {finance.proofPath && (
                  <button type="button" className="button button-outline" onClick={openProofPreview}>
                    <FileText size={15} /> Open proof preview
                  </button>
                )}
              </div>
              <div className="success-callout workflow-confirmation">
                <CheckCircle2 size={19} />
                <span><strong>Declaration received{finance.updatedAt ? ` on ${formatDate(finance.updatedAt)}` : ""}.</strong> Admissions will review the declaration and any required proof. No further action is needed now; entrance-assessment booking will appear here when the next step is opened. No fee is due before you accept an offer.</span>
              </div>
            </>
          ) : (
            <form className="form-grid" onSubmit={saveFinance}>
              <label>Can you meet the expected programme fees?
                <select required value={financeForm.affordability} onChange={(event) => setFinanceForm({ ...financeForm, affordability: event.target.value })}>
                  <option value="">Select an option</option><option value="yes">Yes</option><option value="partially">Partially</option><option value="need-support">I need support</option>
                </select>
              </label>
              <label>Who will be responsible for fees?
                <input required value={financeForm.responsibleParty} onChange={(event) => setFinanceForm({ ...financeForm, responsibleParty: event.target.value })} placeholder="Applicant, sponsor, family..." />
                <span className="field-note">Include the responsible person's full name and relationship to you, for example: Parent/guardian — Jane Doe.</span>
              </label>
              <label>Preferred payment method
                <select required value={financeForm.preferredMethod} onChange={(event) => setFinanceForm({ ...financeForm, preferredMethod: event.target.value })}>
                  <option value="">Select a method</option><option value="monthly">Monthly instalments</option><option value="upfront">Upfront payment</option><option value="sponsor">Sponsor / employer</option><option value="financial-aid">Financial aid</option>
                </select>
              </label>
              <label>Monthly amount you can plan for (ZAR)
                <input type="number" min="0" step="50" value={financeForm.monthlyCapacity} onChange={(event) => setFinanceForm({ ...financeForm, monthlyCapacity: event.target.value })} />
              </label>
              <label className="full-span">Anything admissions should know? <span className="optional">(optional)</span>
                <textarea maxLength={700} value={financeForm.notes} onChange={(event) => setFinanceForm({ ...financeForm, notes: event.target.value })} rows="3" />
              </label>
              {proofRequired && (
                <label className="full-span upload-proof"><FileCheck2 size={17} /> Attach proof for the person responsible for fees
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={attachFinancialProof} disabled={proofUploading} />
                  <span>{proofUploading ? "Uploading proof..." : proofAttachment?.proofFileName || "PDF, JPG or PNG · up to 3 MB"}</span>
                  <small className="upload-proof-note">Use a recent bank statement or SASSA letter in the named fee-responsible person's name. If a parent or guardian pays, upload their document. This file is stored privately in the admissions Drive folder, not in the spreadsheet.</small>
                </label>
              )}
              <div className="full-span"><button className="button button-primary" type="submit">Save declaration <ArrowRight size={16} /></button></div>
            </form>
          )}
        </section>
      )}

      {showAssessment && (
        <section id="stage-assessment" tabIndex="-1" className="workflow-section">
          <SectionTitle number="02" title="Entrance assessment" status={assessmentStatusLabel} />
          {application.assessmentDefinitionId && (
            <div className="soft-note">
              <ClipboardList size={17} />
              Assigned assessment: {ASSESSMENT_BANDS.find((band) => band.id === application.assessmentDefinitionId)?.label || "Contact admissions to confirm your assessment level."}
            </div>
          )}
          {assessment?.status === "scheduled" || assessment?.status === "submitted" || assessment?.status === "completed" || assessment?.status === "retake-available" ? (
            <div className="assessment-detail">
              {assessment?.sharedAssessmentApplicationId && assessment.sharedAssessmentApplicationId !== application.id && <div className="info-callout"><CheckCircle2 size={17} /> This booking and grade-based result are shared with the other programme choice in this application group; no second assessment is required.</div>}
              <div className="assessment-booking">
                <CalendarDays size={20} />
                <div><strong>{assessment.date ? formatDate(assessment.date) : "Booking date to be confirmed"}</strong><span>{assessment.time || "Time pending"} · {humanize(assessment.mode || "in-person")}</span><span>{assessment.venue || "Venue pending"}</span></div>
              </div>
              <div className="assessment-result">
                <span className="eyebrow">ASSESSMENT STATUS</span>
                <strong>{assessment.status === "submitted"
                  ? "Submitted · awaiting feedback"
                  : humanize(assessment.status)}</strong>
                {assessment.status === "retake-available" && !assessment.retakeRequested && (
                  <button type="button" className="button button-outline" onClick={() => setRetakeDrawerOpen(true)}>Request available retake</button>
                )}
              </div>
              {assessment.resultPublished === true
                && Array.isArray(assessment.sectionFeedback)
                && assessment.sectionFeedback.length > 0 && (
                <section className="assessment-participant-feedback" aria-label="Assessment section feedback">
                  <div>
                    <span className="eyebrow">SECTION FEEDBACK</span>
                    <p>{assessment.resultPublished === true
                      ? "Admissions has finalized your assessment result. Review your section feedback and next step below."
                      : "Your assessment is still awaiting its final admissions decision. Here is your feedback for each section."}</p>
                  </div>
                  <div className="assessment-participant-feedback-list">
                    {assessment.sectionFeedback.map((section) => (
                      <article className="assessment-feedback-card" key={section.title}>
                        <div><h4>{section.title}</h4><span className={`assessment-competence assessment-competence-${section.competence}`}>
                          {section.competence === "competent" ? "Competent" : "Not Yet Competent"}
                        </span></div>
                        <div className="assessment-feedback-meter" aria-label={`${section.competence === "competent" ? "Competent" : "Not yet competent"} section status`}>
                          <span style={{ "--section-score": section.competence === "competent" ? "100%" : "45%" }} />
                        </div>
                        <details>
                          <summary>View coaching tip</summary>
                          <p>{section.lines.join(" ")}</p>
                        </details>
                      </article>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : assessment?.status === "requested" ? (
            <div className="soft-note"><CalendarDays size={17} /> Your booking request for {formatDate(assessment.date)} at {assessment.time || "your preferred time"}{assessment.mode === "online" ? " (online, fully proctored)" : assessment.venue ? ` at ${assessment.venue}` : ""} has been received. Admissions will confirm the appointment and email your secure access link.</div>
          ) : (
            <form className="form-grid" onSubmit={saveBooking}>
              <label>Assessment format
                <select value={bookingForm.mode} onChange={(event) => setBookingForm({ ...bookingForm, mode: event.target.value })}><option value="in-person">In person</option><option value="online">Online, fully proctored</option></select>
              </label>
              <label>Preferred date <input type="date" required min={new Date().toISOString().slice(0, 10)} value={bookingForm.date} onChange={(event) => setBookingForm({ ...bookingForm, date: event.target.value })} /></label>
              <label>Preferred time <input type="time" required value={bookingForm.time} onChange={(event) => setBookingForm({ ...bookingForm, time: event.target.value })} /></label>
              <label>{bookingForm.mode === "online" ? "Online assessment notes" : "Preferred venue"}
                <input required value={bookingForm.venue} onChange={(event) => setBookingForm({ ...bookingForm, venue: event.target.value })} placeholder={bookingForm.mode === "online" ? "Timezone / access requirements" : "Campus or venue"} />
              </label>
              <div className="full-span info-callout"><CircleHelp size={17} /> This is a booking request; the admissions team confirms availability and proctoring details.</div>
              <div className="full-span"><button className="button button-primary" type="submit">Request assessment booking <ArrowRight size={16} /></button></div>
            </form>
          )}
          {assessment?.status === "scheduled" && (
            <div className="success-callout workflow-confirmation">
              <CheckCircle2 size={19} />
              <span><strong>Assessment scheduled.</strong> Your confirmed date, time and session details are shown above. {assessment.mode === "online" ? "Use the unique link sent to your email, enter your application ID, verify your details and read the setup instructions. The timer begins only when you choose Begin test." : "Attend the confirmed venue at the scheduled time."}</span>
            </div>
          )}
          {assessment?.status === "completed" && (
            <div className="success-callout workflow-confirmation">
              <CheckCircle2 size={19} />
              <span>{assessment.resultPublished === true
                ? <><strong>Assessment decision recorded.</strong> Your outcome and section feedback are shown above.</>
                : <><strong>Assessment completed.</strong> Admissions will review the result and communicate the next application step by email.</>}</span>
            </div>
          )}
          {assessmentSubmitted && (
            <div className="success-callout workflow-confirmation">
              <CheckCircle2 size={19} />
              <span><strong>Assessment submitted.</strong> Your responses are with admissions for review as part of your bundled programme application.</span>
            </div>
          )}
        </section>
      )}

      {retakeDrawerOpen && (
        <div className="retake-drawer-backdrop" role="presentation" onClick={() => setRetakeDrawerOpen(false)}>
          <section className="retake-drawer" role="dialog" aria-modal="true" aria-labelledby="retake-drawer-title" onClick={(event) => event.stopPropagation()}>
            <button type="button" className="retake-drawer-close" onClick={() => setRetakeDrawerOpen(false)} aria-label="Close retake request"><X size={18} /></button>
            <span className="eyebrow">ASSESSMENT RETAKE</span>
            <h4 id="retake-drawer-title">Request your available retake</h4>
            <p>This records your request for admissions. The team will confirm a new booking and email the updated access details.</p>
            <ol>
              <li>Review the section feedback above.</li>
              <li>Confirm that you want to request the retake.</li>
              <li>Wait for admissions to confirm the new date and time.</li>
            </ol>
            <button type="button" className="button button-primary" onClick={requestRetake}>Confirm retake request <ArrowRight size={15} /></button>
          </section>
        </div>
      )}

      {activeStage === "review" && (
        <section id="stage-review" tabIndex="-1" className="workflow-section review-message">
          <BadgeCheck size={23} />
          <div><strong>{application.offerDecision === "waitlisted" ? "Your application is waitlisted." : "Thank you for completing your application."}</strong><p>{application.offerDecision === "waitlisted"
            ? "No offer has been issued. Admissions will contact you if your standing changes; continue to check your portal for updates."
            : "Your application is now under review. A decision will be communicated through the email address on your account."}</p></div>
        </section>
      )}

      {showOffer && (
        <section id="stage-offer" tabIndex="-1" className="workflow-section">
          <SectionTitle number="03" title="Offer of study" status={offer?.accepted ? "Accepted" : offer?.declined ? "Declined" : application.offerDecision === "waitlisted" ? "Waitlisted" : offer?.status === "presented" ? "Ready to review" : "Outcome preparation"} />
          {application.workflowStage === "unsuccessful" && application.offerDecision === "rejected" ? (
            <div className="offer-outcome-record">
              <span className="status-pill status-rejected">Not selected for this programme</span>
              <h4>Programme outcome recorded</h4>
              <p>{application.offerDecisionFeedback || "Admissions has completed its review and this programme choice was not selected."}</p>
              <p>This decision applies only to this programme choice. Review the decision activity above or contact admissions through Help if you need clarification.</p>
              <div className="offer-outcome-email-status">
                <span>Decision email</span>
                <strong>{application.offerOutcomeEmailStatus === "sent"
                  ? "Sent to the email address on your account"
                  : application.offerOutcomeEmailStatus === "failed"
                    ? "Delivery needs attention; the portal outcome remains available here"
                    : application.offerOutcomeEmailStatus === "sending"
                      ? "Sending"
                      : "Pending"}</strong>
              </div>
            </div>
          ) : offer?.status === "presented" ? (
            <OfferDocumentView
              offer={offer}
              application={application}
              program={program}
              onAccept={acceptOffer}
              onDecline={declineOffer}
            />
          ) : (
            <div className="soft-note"><FileText size={17} /> {application.offerDecision === "waitlisted"
              ? "No formal offer has been issued. Admissions will contact you if your standing changes."
              : "The formal offer document has not been issued yet. Only an offer shown here can be accepted or used to make a payment."}</div>
          )}
        </section>
      )}
      {activeStage === "enrolled" && (
        <div id="stage-enrolled" tabIndex="-1" className="success-callout"><GraduationCap size={20} /> Offer accepted. Await your registration email and orientation information, if applicable.</div>
      )}
      <section className="workflow-section application-activity-center">
        <button
          type="button"
          className="application-options-trigger"
          aria-expanded={activityCenterOpen}
          aria-controls={`application-activity-${application.id}`}
          onClick={() => setActivityCenterOpen((current) => !current)}
        >
          <Settings2 size={19} />
          <span><strong>More options & activity</strong><small>View decisions, bookings, messages and the full history.</small></span>
          <span className="application-options-count">{timeline.length} update{timeline.length === 1 ? "" : "s"}</span>
          <ChevronDown className={activityCenterOpen ? "application-options-chevron open" : "application-options-chevron"} size={18} />
        </button>
        {activityCenterOpen && (
          <div className="application-activity-center-view" id={`application-activity-${application.id}`} role="region" aria-label="Detailed application activity">
            <div className="application-activity-center-heading">
              <div>
                <span className="eyebrow">APPLICATION HISTORY</span>
                <h4>Updates from admissions</h4>
                <p>Entries are shown newest first. Filter them by the kind of update you are looking for.</p>
              </div>
              <button type="button" className="button button-outline" onClick={() => setActivityCenterOpen(false)}>
                Close <X size={15} />
              </button>
            </div>
            <div className="application-activity-center-meta">
              <span>{application.programName || program?.name || "Programme application"}</span>
              <strong>{APPLICATION_STAGE_LABELS[journeyStage] || "Application update"}</strong>
            </div>
            <div className="activity-filter-row" role="group" aria-label="Filter application activity">
              {["all", "decisions", "bookings", "messages"].map((filter) => (
                <button type="button" key={filter} className={activityFilter === filter ? "active" : ""} onClick={() => setActivityFilter(filter)}>
                  {filter === "all" ? "All" : humanize(filter)}
                </button>
              ))}
            </div>
            <TimelineEvents events={filteredTimeline} filter="all" />
          </div>
        )}
      </section>
      {proofPreviewOpen && (
        <div className="proof-lightbox" role="dialog" aria-modal="true" aria-label="Proof document preview">
          <button type="button" className="proof-lightbox-close" onClick={closeProofPreview} aria-label="Close proof preview"><X size={18} /></button>
          <div className="proof-lightbox-body">
            {proofPreviewBusy && <p className="muted">Opening secure proof…</p>}
            {!proofPreviewBusy && proofPreviewError && <p className="form-error" role="alert">{proofPreviewError}</p>}
            {!proofPreviewBusy && !proofPreviewError && proofPreviewUrl && (
              <iframe title={finance?.proofFileName || "Proof document"} src={proofPreviewUrl} />
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function PaymentsPage({ application, program, payments, user, runAction, downloadPrivateFile }) {
  const offer = useLiveDoc("applications", application?.id, "participant", "offer");
  const [form, setForm] = useState({ amount: "", method: "bank-transfer", reference: "", description: "", paymentPurpose: "registration", proofPath: "", proofFileName: "" });
  const [uploadingProof, setUploadingProof] = useState(false);
  const applicationPayments = payments.filter((payment) => !application || payment.applicationId === application.id);
  const verified = applicationPayments.filter((payment) => payment.status === "verified");
  const totalPaid = verified.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const totalCost = getTotalProgramCost(application ? { ...application, offer } : null, program);
  const offerAccepted = offer?.accepted === true;
  const pricingAvailable = Boolean(program) || offer?.totalProgramCost != null;
  const programmeTuition = offer?.totalProgramCost ?? program?.programCost;
  const registrationFee = offer?.registrationFee ?? program?.registrationFee;
  const upfrontPayments = getUpfrontPaymentOptions(offerAccepted ? offer : {});
  const registrationCovered = offerAccepted && (
    offer.registrationPaid === true
    || (offer.registrationPaid == null && totalPaid >= upfrontPayments.registrationDue)
  );
  const registrationOutstanding = offerAccepted && !registrationCovered
    ? upfrontPayments.registrationDue
    : 0;
  const tuitionPaidAfterRegistration = registrationCovered
    ? Math.max(0, totalPaid - upfrontPayments.registrationDue)
    : 0;
  const firstTuitionOutstanding = Math.max(0, upfrontPayments.firstTuitionDue - tuitionPaidAfterRegistration);
  const combinedUpfrontOutstanding = registrationOutstanding + firstTuitionOutstanding;
  const paymentPurposeOptions = useMemo(() => (registrationOutstanding > 0
    ? [
      { id: "registration", label: "Registration fee only · required upfront" },
      ...(firstTuitionOutstanding > 0 ? [{ id: "registration-and-first-tuition", label: "Registration + first tuition instalment" }] : []),
    ]
    : [{ id: "tuition", label: "Tuition instalment" }]), [registrationOutstanding, firstTuitionOutstanding]);
  useEffect(() => {
    if (!offerAccepted || paymentPurposeOptions.some((option) => option.id === form.paymentPurpose)) return;
    setForm((current) => ({
      ...current,
      amount: "",
      description: "",
      paymentPurpose: paymentPurposeOptions[0].id,
    }));
  }, [offerAccepted, paymentPurposeOptions, form.paymentPurpose]);
  const totalCostLabel = pricingAvailable ? formatMoney(totalCost) : "To be confirmed";
  const balance = offerAccepted ? Math.max(0, totalCost - totalPaid) : null;
  const durationMonths = offer?.durationMonths || getProgramDurationMonths(program);
  const submitPayment = async (event) => {
    event.preventDefault();
    if (!application) return;
    const paymentAmount = Number(form.amount);
    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      window.alert("Enter a valid payment amount.");
      return;
    }
    if (registrationOutstanding > 0 && paymentAmount < registrationOutstanding) {
      window.alert(`The registration fee of ${formatMoney(registrationOutstanding)} is required upfront. Pay that amount separately or include it with the first tuition instalment.`);
      return;
    }
    if (form.paymentPurpose === "registration" && paymentAmount !== registrationOutstanding) {
      window.alert(`The registration-only payment amount must be ${formatMoney(registrationOutstanding)}.`);
      return;
    }
    if (registrationOutstanding > 0
      && form.paymentPurpose === "registration-and-first-tuition"
      && paymentAmount !== combinedUpfrontOutstanding) {
      window.alert(`The combined upfront payment amount must be ${formatMoney(combinedUpfrontOutstanding)}.`);
      return;
    }
    if (registrationOutstanding > 0 && !["registration", "registration-and-first-tuition"].includes(form.paymentPurpose)) {
      window.alert("Choose a registration-upfront payment option before submitting.");
      return;
    }
    if (registrationOutstanding === 0 && form.paymentPurpose !== "tuition") {
      window.alert("Registration is already covered. Select tuition as the payment purpose.");
      return;
    }
    if (balance != null && paymentAmount > balance) {
      window.alert("The payment amount cannot exceed the current payable balance.");
      return;
    }
    await runAction(async () => {
      await addDoc(collection(db, "payments"), {
        applicantUid: user.uid,
        applicationId: application.id,
        applicantEmail: normalizeEmail(user.email),
        amount: Number(form.amount),
        method: form.method,
        paymentPurpose: form.paymentPurpose,
        reference: form.reference.trim(),
        ...(form.proofPath ? { proofPath: form.proofPath, proofFileName: form.proofFileName } : {}),
        description: form.description.trim() || "Programme fee payment",
        status: "submitted",
        createdAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: application.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "payment-submitted",
        summary: "Payment submitted for verification",
      });
      setForm({ amount: "", method: "bank-transfer", reference: "", description: "", paymentPurpose: registrationOutstanding > 0 ? "registration" : "tuition", proofPath: "", proofFileName: "" });
    }, "Payment submitted for verification.");
  };

  const attachPaymentProof = async (event) => {
    const file = event.target.files?.[0];
    if (!file || !application) return;
    if (file.size > DRIVE_FILE_LIMIT || !/^(application\/pdf|image\/(jpeg|png))$/.test(file.type)) {
      window.alert("Choose a PDF, JPG or PNG smaller than 3 MB.");
      return;
    }
    setUploadingProof(true);
    try {
      const attachment = await uploadApplicationFile(application.id, "payment-proof", file);
      setForm((current) => ({ ...current, proofPath: attachment.path, proofFileName: attachment.fileName }));
    } catch (error) {
      window.alert(`Payment proof could not be uploaded: ${error.message}`);
    } finally {
      setUploadingProof(false);
      event.target.value = "";
    }
  };

  if (!application) return <EmptyState icon={Wallet} title="Payments will appear here" body="Your payment plan becomes available once an application is linked to your account." />;

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">ESTIMATE ONLY · CONFIRMED AFTER OFFER ACCEPTANCE</p></div><button type="button" className="button button-outline" disabled={!offerAccepted} title={!offerAccepted ? "Official downloadable fee statements become available once you accept an offer of study." : undefined} onClick={() => downloadStatement({ application, payments: applicationPayments, totalCost, offer })}><ArrowDownToLine size={17} /> {offerAccepted ? "Download statement" : "🔒 Statement after offer acceptance"}</button></div>
      <div className="payment-summary-grid">
        <StatCard label={offer?.status === "presented" ? "Offer total" : "Estimated programme cost"} value={totalCostLabel} icon={GraduationCap} tone="green" />
        <StatCard label="Verified payments" value={offerAccepted ? formatMoney(totalPaid) : "Not started"} icon={CheckCircle2} tone="blue" />
        <StatCard label="Payable balance" value={offerAccepted ? formatMoney(balance) : "Not due yet"} icon={Wallet} tone="gold" />
        <StatCard label="Next instalment due" value={offerAccepted ? (balance ? formatDate(getNextDueDate(offer?.paymentDueDay ?? program?.monthlyDueDay)) : "No balance due") : "After offer acceptance"} icon={CalendarDays} tone="lavender" />
      </div>
      {!offerAccepted && <div className="info-callout"><ShieldCheck size={17} /> The programme price shown is an estimate, not a payment obligation. Your confirmed fees and schedule take effect only after you accept an offer of study.</div>}
      {!pricingAvailable && <div className="case-reconciliation-note" role="status">Admissions is matching your application to its configured programme and pricing record. Fees will appear when that link is confirmed.</div>}
      <div className="content-grid payment-content-grid">
        <section className="panel">
          <PanelHeading eyebrow="HOW TO PAY" title="Available payment options" />
          <div className="payment-instructions">
            <span className="payment-method-icon"><CreditCard size={22} /></span>
            <div><strong>{humanize(program?.paymentMethodLabel || "Bank transfer or in-person")}</strong><p>{program?.paymentInstructions || "Admissions will confirm the payment channel and account details for your programme. Do not send funds to personal accounts."}</p></div>
          </div>
          <div className="info-callout"><ShieldCheck size={17} /> This portal records payments; your balance changes only after an authorized staff member verifies a submitted payment.</div>
          <div className="cost-breakdown">
            <h4>{offerAccepted ? "Accepted offer fee breakdown" : "Indicative programme pricing"}</h4>
            <div className="detail-row"><span>Programme tuition</span><strong>{programmeTuition != null ? formatMoney(programmeTuition) : "To be confirmed"}</strong></div>
            {Number(offer?.oneTimeTuitionSupportAmount) > 0
              ? <div className="detail-row"><span>One-off tuition support</span><strong>−{formatMoney(offer.oneTimeTuitionSupportAmount)}</strong></div>
              : Number(offer?.approvedSupportAmount) > 0 && !Number(offer?.monthlySupportAmount)
                ? <div className="detail-row"><span>Approved financial support</span><strong>−{formatMoney(offer.approvedSupportAmount)}</strong></div>
                : null}
            {Number(offer?.monthlySupportAmount) > 0 && <div className="detail-row"><span>Monthly tuition support · {offer.monthlySupportMonths || 0} month(s)</span><strong>−{formatMoney(offer.monthlySupportAmount)}</strong></div>}
            {offer && <div className="detail-row"><span>Net tuition payable</span><strong>{formatMoney(offer.netTuition ?? offer.totalProgramCost)}</strong></div>}
            {Number(offer?.registrationWaiverAmount) > 0 && <div className="detail-row"><span>Registration discount / waiver</span><strong>−{formatMoney(offer.registrationWaiverAmount)}</strong></div>}
            {Number(offer?.grossRegistrationFee) > Number(offer?.registrationFee) && <div className="detail-row"><span>Registration fee before support</span><strong>{formatMoney(offer.grossRegistrationFee)}</strong></div>}
            <div className="detail-row"><span>Registration fee payable</span><strong>{registrationFee != null ? formatMoney(registrationFee) : "To be confirmed"}</strong></div>
            <div className="detail-row"><span>Estimated duration</span><strong>{durationMonths ? `${durationMonths} months` : "To be confirmed"}</strong></div>
            <div className="detail-row total-row"><span>Total programme cost</span><strong>{totalCostLabel}</strong></div>
            <p className="page-footnote">{offerAccepted ? `Monthly due day: ${offer?.paymentDueDay || program?.monthlyDueDay || "To be confirmed"} · Monthly instalment: ${formatMoney(offer?.monthlyInstallment ?? program?.monthlyInstallment ?? 0)}${offer?.durationMonths ? ` · ${offer.durationMonths} instalments, with a final amount of ${formatMoney(offer.finalInstallment)}` : ""}` : "The offer will confirm the registration fee, any approved support, instalment amount and payment due dates."}</p>
          </div>
          {offerAccepted && Array.isArray(offer?.paymentSchedule) && offer.paymentSchedule.length > 0 && <details className="offer-payment-schedule"><summary>View support-adjusted monthly schedule</summary><div className="table-scroll"><table><thead><tr><th>Month</th><th>Tuition before aid</th><th>Monthly support</th><th>Amount due</th></tr></thead><tbody>{offer.paymentSchedule.map((installment) => <tr key={installment.month}><td>{installment.month}</td><td>{formatMoney(installment.grossAmount)}</td><td>{formatMoney(installment.supportAmount)}</td><td>{formatMoney(installment.amount)}</td></tr>)}</tbody></table></div></details>}
        </section>
        <section className="panel">
          <PanelHeading eyebrow="PAYMENT RECORD" title="Submit a payment" />
          {offerAccepted ? <form className="form-stack" onSubmit={submitPayment}>
            <div className="upfront-payment-guide" role="status">
              <strong>{registrationOutstanding > 0 ? "Registration is required upfront" : upfrontPayments.registrationDue > 0 ? "Upfront registration requirement covered" : "No registration balance due"}</strong>
              <p>{registrationOutstanding > 0
                ? firstTuitionOutstanding > 0
                  ? `You may pay registration separately (${formatMoney(registrationOutstanding)}) or combine registration and the first tuition instalment (${formatMoney(combinedUpfrontOutstanding)}). If paid separately, the first tuition amount of ${formatMoney(firstTuitionOutstanding)} remains due by day ${offer?.paymentDueDay || program?.monthlyDueDay || "to be confirmed"}.`
                  : `Pay the registration fee of ${formatMoney(registrationOutstanding)} upfront. No monthly tuition instalment is currently configured in this offer.`
                : upfrontPayments.registrationDue > 0
                  ? `Verified payments cover the registration fee. Your first tuition amount is ${formatMoney(firstTuitionOutstanding)}; continue with the scheduled monthly plan.`
                  : `The registration charge is fully covered or waived. Your first tuition amount is ${formatMoney(firstTuitionOutstanding)}; continue with the scheduled monthly plan.`}</p>
              {registrationOutstanding > 0 ? (
                <div className="upfront-payment-options">
                  <button type="button" className="button button-outline" onClick={() => setForm((current) => ({ ...current, paymentPurpose: "registration", amount: String(registrationOutstanding), description: "Registration fee · required upfront" }))}>Registration only · {formatMoney(registrationOutstanding)}</button>
                  {firstTuitionOutstanding > 0 && <button type="button" className="button button-outline" onClick={() => setForm((current) => ({ ...current, paymentPurpose: "registration-and-first-tuition", amount: String(combinedUpfrontOutstanding), description: "Registration + first tuition instalment" }))}>Registration + first month · {formatMoney(combinedUpfrontOutstanding)}</button>}
                </div>
              ) : firstTuitionOutstanding > 0 ? (
                <div className="upfront-payment-options"><button type="button" className="button button-outline" onClick={() => setForm((current) => ({ ...current, paymentPurpose: "tuition", amount: String(firstTuitionOutstanding), description: "First tuition instalment" }))}>First tuition instalment · {formatMoney(firstTuitionOutstanding)}</button></div>
              ) : null}
            </div>
            <label>Payment purpose<select value={form.paymentPurpose} onChange={(event) => setForm((current) => ({ ...current, paymentPurpose: event.target.value }))}>{paymentPurposeOptions.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}</select></label>
            <label>Amount paid (ZAR)<input type="number" min={registrationOutstanding > 0 ? registrationOutstanding : 1} max={balance || undefined} step="0.01" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
            <label>Payment method<select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}><option value="bank-transfer">Bank transfer</option><option value="in-person">In-person payment</option><option value="sponsor">Sponsor / employer</option><option value="other">Other method</option></select></label>
            <label>Payment reference<input required maxLength={100} value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} placeholder="Bank or receipt reference" /></label>
            <label>Description <span className="optional">(optional)</span><input maxLength={120} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="e.g. June tuition instalment" /></label>
            <label>Proof of payment <span className="optional">(optional)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={attachPaymentProof} disabled={uploadingProof} /><span className="field-note">{uploadingProof ? "Uploading..." : form.proofFileName || "PDF, JPG or PNG · up to 3 MB"}</span></label>
            <button type="submit" className="button button-primary">Submit for verification <ArrowRight size={17} /></button>
          </form>
            : <div className="locked-payment-preview"><span className="status-pill status-pending">Unlocks after offer acceptance</span><h3>How payment submission will work</h3><ol><li><strong>Accept your offer</strong><span>Unlock verified banking details and your unique payment reference.</span></li><li><strong>Make payment safely</strong><span>Use only verified Azania Paragon accounts or the confirmed in-person channel.</span></li><li><strong>Upload proof here</strong><span>Staff verification is typically reflected within 1–2 business days.</span></li></ol></div>}
        </section>
      </div>
      <section className="panel">
        <PanelHeading eyebrow="TRANSACTION HISTORY" title="Payment activity" />
        <PaymentTable payments={applicationPayments} downloadPrivateFile={downloadPrivateFile} />
      </section>
    </div>
  );
}

function FinancialAidPage({ requests, applications, selectedApplication, form, setForm, onSubmit, hasApplication, canApply }) {
  const selectedApplicationHasRequest = requests.some((request) => request.applicationId === selectedApplication?.id);
  const applicationInterestOnly = selectedApplication?.financialAidRequested === true && !selectedApplicationHasRequest;
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">SUPPORT OPTIONS</p><p>Tell us what support you need. The admissions team will assess your request against programme criteria.</p></div></div>
      <section className="panel financial-aid-hero"><div className="aid-icon"><HandCoins size={27} /></div><div><h3>Explore financial support</h3><p>Reviewed individually within 3–5 business days · decisions are communicated by email.</p></div></section>
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="NEW REQUEST" title="Request financial aid" />
          {applicationInterestOnly && <div className="info-callout">Your initial application recorded your request to be contacted about financial aid. This is an expression of interest, not a formal funding request; submit an amount and reason here if you would like the admissions team to review a specific request.</div>}
          {!hasApplication ? <p className="muted">A linked application is required before requesting aid.</p> : !canApply ? <div className="soft-note"><CircleHelp size={17} /> Financial aid requests open after the initial screening step.</div> : (
            <form className="form-stack" onSubmit={onSubmit}>
              {applications.length > 1 && <label>Programme application<select required value={form.applicationId || selectedApplication?.id || ""} onChange={(event) => setForm({ ...form, applicationId: event.target.value })}>{applications.map((application) => <option value={application.id} key={application.id}>{application.programName}</option>)}</select></label>}
              <label>Amount requested (ZAR)<div className="currency-input"><span>R</span><input type="number" min="1" step="50" placeholder="e.g. 1500" required value={form.requestedAmount} onChange={(event) => setForm({ ...form, requestedAmount: event.target.value })} /></div><span className="field-note">Indicative total: R 2 850,00</span><div className="quick-amounts">{[25, 50, 100].map((percent) => <button type="button" key={percent} onClick={() => setForm({ ...form, requestedAmount: String(Math.round(2850 * percent / 100)) })}>{percent === 100 ? "Full tuition" : `${percent}%`}</button>)}</div></label>
              <label>Why are you requesting support?<textarea required minLength={20} maxLength={1200} rows="5" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /><span className="character-count">{form.reason.length}/1200</span><span className="field-note">Current employment, household circumstances and your motivation help the team review fairly.</span></label>
              <div className="info-callout"><FileCheck2 size={17} /> Admissions may request supporting proof depending on your circumstances.</div>
              <button className="button button-primary" type="submit">Submit request <ArrowRight size={17} /></button>
            </form>
          )}
        </section>
        <section className="panel">
          <PanelHeading eyebrow="YOUR REQUESTS" title="Request history" />
          {requests.length ? <div className="request-list">{requests.map((request) => {
            const awardType = FINANCIAL_AID_TYPES.find((item) => item.id === request.awardType)?.label || "One-off tuition support";
            const isMonthlyAward = request.awardType === "monthly-tuition-support";
            return <div className="request-row" key={request.id}><div><strong>{formatMoney(request.requestedAmount)} requested</strong><span>{applications.find((application) => application.id === request.applicationId)?.programName || "Programme"} · {formatDate(request.createdAt)}{["approved", "partially-approved"].includes(request.status) ? ` · provisional ${awardType.toLowerCase()}: ${formatMoney(request.approvedAmount ?? request.requestedAmount)}${isMonthlyAward ? ` across ${request.approvedMonths || 1} months` : ""}` : request.status === "declined" ? " · No support awarded; any offer will show full fees" : ""}</span></div><span className={`status-pill status-${statusClass(request.status)}`}>{humanize(request.status)}</span></div>;
          })}</div> : applicationInterestOnly
            ? <p className="muted">Your request for financial-aid contact is recorded with your application. No formal amount request has been submitted yet.</p>
            : <p className="muted">No financial aid requests yet.</p>}
          {requests.some((request) => ["approved", "partially-approved"].includes(request.status)) && <p className="page-footnote">Affordability awards are provisional only. They are applied to payable balances only after the learner completes the entrance assessment and receives an offer.</p>}
        </section>
      </div>
    </div>
  );
}

function HelpPage({ tickets, form, setForm, onSubmit }) {
  const [faqQuery, setFaqQuery] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState("");
  const selectedTicket = tickets.find((ticket) => ticket.id === selectedTicketId);
  const replies = useLiveCollection("supportTickets", selectedTicketId, "replies");
  const [reply, setReply] = useState("");
  const [rating, setRating] = useState(0);
  const [ratingComment, setRatingComment] = useState("");
  const [actionError, setActionError] = useState("");
  const sendReply = async (event) => {
    event.preventDefault();
    if (!selectedTicket || !reply.trim()) return;
    try {
      const result = await requestSupport("reply", { ticketId: selectedTicket.id, message: reply.trim() });
      setReply("");
      setActionError(result.emailWarning || "");
    } catch (error) {
      setActionError(error.message);
    }
  };
  const rateSupport = async (event) => {
    event.preventDefault();
    if (!selectedTicket || !rating) return;
    try {
      await requestSupport("rate", {
        ticketId: selectedTicket.id,
        rating,
        ratingComment: ratingComment.trim(),
      });
      setActionError("");
    } catch (error) {
      setActionError(error.message);
    }
  };

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">WE’RE HERE TO HELP</p><p>Admissions support · Typical response under 24 hours (Mon–Fri)</p></div></div>
      <section className="panel faq-panel">
        <div className="panel-heading"><div><p className="eyebrow">QUICK ANSWERS</p><h3>Frequently asked questions</h3></div><div className="faq-search"><Search size={14} /><input value={faqQuery} onChange={(event) => setFaqQuery(event.target.value)} placeholder="Search FAQs…" aria-label="Search frequently asked questions" /></div></div>
        <div className="faq-grid">{FAQS.filter((faq) => `${faq.question} ${faq.answer}`.toLowerCase().includes(faqQuery.toLowerCase())).map((faq) => <details className="faq-item" key={faq.question}><summary>{faq.question}<ChevronDown size={16} /></summary><p>{faq.answer}</p></details>)}</div>
      </section>
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="CONTACT ADMISSIONS" title="Create a support ticket" />
          <form className="form-stack" onSubmit={onSubmit}>
            <label>Topic<select value={form.category || ""} onChange={(event) => setForm({ ...form, category: event.target.value })}><option value="" disabled>Select a topic</option><option value="application">Application status</option><option value="payments">Payments & fees</option><option value="financial-aid">Financial aid</option><option value="assessment">Entrance assessment</option><option value="technical">Technical issue</option><option value="other">Something else</option></select></label>
            <label>Subject<input required maxLength={120} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} placeholder="What do you need help with?" /><span className="field-note">A specific subject helps us route your request faster.</span></label>
            <label>Message<textarea required minLength={10} maxLength={2000} rows="5" value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} placeholder="Describe your question or issue..." /><span className="character-count">{form.message.length}/2000</span></label>
            <button className="button button-primary" type="submit">Send to admissions <Send size={16} /></button>
          </form>
          <p className="page-footnote top-space">Keep follow-ups about the same issue on one ticket. This helps the team respond without splitting the conversation.</p>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="YOUR REQUESTS" title="Ticket history" />
          {tickets.length ? (
            <div className="ticket-list">
              {tickets.map((ticket) => (
                <button type="button" className={`ticket-row ${selectedTicketId === ticket.id ? "selected" : ""}`} key={ticket.id} onClick={() => setSelectedTicketId(ticket.id)}>
                  <span><strong>{ticket.subject}</strong><small>{formatDate(ticket.createdAt)}</small></span>
                  <span className={`status-pill status-${statusClass(ticket.status)}`}>{humanize(ticket.status)}</span>
                </button>
              ))}
            </div>
          ) : <p className="muted">Your submitted tickets will show here.</p>}
        </section>
      </div>
      {selectedTicket && (
        <section className="panel">
          <PanelHeading eyebrow="TICKET CONVERSATION" title={selectedTicket.subject} />
          <SupportConversation ticket={selectedTicket} replies={replies} />
          {actionError && <p className="notice notice-error" role="alert">{actionError}</p>}
          <form className="reply-form" onSubmit={sendReply}><input value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Add a follow-up to this ticket..." maxLength={1200} required /><button className="button button-primary" type="submit"><Send size={16} /> Follow up</button></form>
          {selectedTicket.status === "closed" && !selectedTicket.rating && selectedTicket.assignedAdminUid && (
            <form className="support-rating-form" onSubmit={rateSupport}>
              <strong>Rate the support you received</strong>
              <div className="support-rating-stars">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" aria-label={`${value} out of 5`} onClick={() => setRating(value)}><Star size={20} fill={rating >= value ? "currentColor" : "none"} /></button>)}</div>
              <label>Optional feedback<textarea value={ratingComment} onChange={(event) => setRatingComment(event.target.value)} rows="3" maxLength={600} /></label>
              <button type="submit" className="button button-primary" disabled={!rating}>Submit rating</button>
            </form>
          )}
          {selectedTicket.rating && <p className="page-footnote top-space">Thank you. You rated this support {selectedTicket.rating}/5.</p>}
        </section>
      )}
    </div>
  );
}

function SupportConversation({ ticket, replies, isAdminViewer = false, viewerUid = "" }) {
  const sortedReplies = [...replies].sort((left, right) => timestampMillis(left.createdAt) - timestampMillis(right.createdAt));
  const applicantName = ticket.applicantName || ticket.applicantEmail || "Applicant";
  return (
    <div className="support-conversation-thread" aria-label="Ticket conversation">
      <SupportConversationEntry
        role="applicant"
        name={isAdminViewer ? applicantName : "You"}
        label={isAdminViewer ? `Applicant · ${applicantName}` : "Your request · Applicant"}
        message={ticket.message}
        createdAt={ticket.createdAt}
      />
      {sortedReplies.map((reply) => {
        const adminReply = reply.authorRole === "admin"
          || (!reply.authorRole && (
            (reply.authorUid && reply.authorUid === ticket.assignedAdminUid)
            || (ticket.assignedAdminName && reply.authorName === ticket.assignedAdminName)
          ));
        const isCurrentAdmin = isAdminViewer && adminReply && reply.authorUid === viewerUid;
        const role = adminReply ? "admin" : "applicant";
        const name = adminReply ? reply.authorName || "Admissions" : isAdminViewer ? applicantName : "You";
        const label = adminReply
          ? `${isCurrentAdmin ? "You" : name} · Admissions`
          : `${isAdminViewer ? name : "You"} · Applicant`;
        return (
          <SupportConversationEntry
            key={reply.id}
            role={role}
            name={name}
            label={label}
            message={reply.message}
            createdAt={reply.createdAt}
          />
        );
      })}
    </div>
  );
}

function SupportConversationEntry({ role, name, label, message, createdAt }) {
  const initials = String(name || (role === "admin" ? "Admissions" : "Applicant"))
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  return (
    <article className={`support-conversation-entry ${role}`}>
      <span className="support-conversation-avatar" aria-hidden="true">{initials}</span>
      <div className="support-conversation-bubble">
        <div className="support-conversation-meta">
          <strong>{label}</strong>
          <time>{formatDate(createdAt)}</time>
        </div>
        <p>{message}</p>
      </div>
    </article>
  );
}

function PortalSupportAssistant({ user, profile, application, activeTab, onOpenHelp, onTicketCreated }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [draft, setDraft] = useState("");
  const [subject, setSubject] = useState("");
  const [flow, setFlow] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const addMessage = (role, text) => setMessages((items) => [...items, { role, text }]);
  const answerQuestion = (value) => {
    const queryText = value.toLowerCase();
    const match = FAQS
      .map((faq) => ({
        faq,
        score: faq.question.toLowerCase().split(/\W+/).filter((word) => word.length > 3 && queryText.includes(word)).length,
      }))
      .sort((left, right) => right.score - left.score)[0];
    if (match?.score) {
      addMessage("assistant", match.faq.answer);
      addMessage("assistant", "If this does not address your situation, I can help you create a ticket for the same support team.");
      setFlow("offer-ticket");
    } else {
      addMessage("assistant", "I could not find a confirmed answer in the portal guidance. I can help create one ticket and keep your follow-ups together.");
      setFlow("offer-ticket");
    }
  };
  const askQuestion = (event) => {
    event.preventDefault();
    const value = question.trim();
    if (!value) return;
    addMessage("user", value);
    setQuestion("");
    answerQuestion(value);
  };
  const startTicket = () => {
    setError("");
    setFlow("subject");
    addMessage("assistant", "Let’s keep this in one ticket. What short subject describes the issue?");
  };
  const submitTicketDetail = async (event) => {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    addMessage("user", value);
    setDraft("");
    setError("");
    if (flow === "subject") {
      if (value.length > 120) {
        setError("Keep the subject under 120 characters.");
        return;
      }
      setSubject(value);
      setFlow("message");
      addMessage("assistant", "Describe what happened and what help you need. Please do not include passwords or banking details.");
      return;
    }
    if (value.length < 10 || value.length > 2000) {
      setError("Please describe the issue in 10 to 2,000 characters.");
      return;
    }
    setBusy(true);
    try {
      const categories = {
        payments: "payments",
        aid: "financial-aid",
        applications: "application",
        profile: "portal-account",
        help: "other",
      };
      const result = await requestSupport("create", {
        name: profile?.fullName || user.displayName || "Applicant",
        email: normalizeEmail(user.email),
        subject,
        message: value,
        category: categories[activeTab] || "admissions",
        applicationId: application?.id || "",
      }, user);
      setFlow("submitted");
      addMessage("assistant", `Ticket ${result.ticketId.slice(0, 10)} has been added to the shared support queue. The team will reply by email. You can continue this issue in Help & Support → Ticket History.${result.emailWarning ? ` ${result.emailWarning}` : ""}`);
      if (result.emailWarning) setError(result.emailWarning);
      onTicketCreated(result.emailWarning ? "Ticket created; its email notification needs attention." : "Support ticket created.");
    } catch (requestError) {
      setError(requestError.message);
      addMessage("assistant", "I could not create the ticket yet. Please try again or open the full Help & Support page.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="portal-support-assistant">
      {open && (
        <section className="portal-support-window" role="dialog" aria-label="myAPI support assistant">
          <header><span><Bot size={18} /><span><strong>myAPI Support</strong><small>Admissions help, always here</small></span></span><button type="button" onClick={() => setOpen(false)} aria-label="Close support assistant"><X size={18} /></button></header>
          <div className="portal-support-messages">
            {!messages.length && <div className="portal-support-message assistant">Hello {profile?.fullName?.split(" ")[0] || "there"} — I can help with your admissions journey. Choose a quick question or ask about the page you are viewing.</div>}
            {messages.map((item, index) => <div className={`portal-support-message ${item.role}`} key={`${item.role}-${index}`}>{item.text}</div>)}
          </div>
          {!messages.length && <div className="portal-support-quick">{FAQS.slice(0, 3).map((faq) => <button type="button" key={faq.question} onClick={() => { addMessage("user", faq.question); answerQuestion(faq.question); }}>{faq.question}</button>)}</div>}
          {flow === "offer-ticket" && <div className="portal-support-quick"><button type="button" onClick={startTicket}>Create a support ticket <ArrowRight size={14} /></button><button type="button" onClick={() => { setFlow(""); onOpenHelp(); }}>Open ticket history</button></div>}
          {error && <p className="portal-support-error" role="alert">{error}</p>}
          {flow === "subject" || flow === "message" ? (
            <form className="portal-support-input" onSubmit={submitTicketDetail}>
              {flow === "message" ? <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2000} placeholder="Describe the issue..." required /> : <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={120} placeholder="Short ticket subject" required />}
              <button type="submit" disabled={busy || !draft.trim()} aria-label="Continue">{busy ? <LoaderCircle className="portal-support-spin" size={18} /> : <Send size={17} />}</button>
            </form>
          ) : flow !== "submitted" && (
            <form className="portal-support-input" onSubmit={askQuestion}>
              <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} placeholder="Ask a question..." aria-label="Ask support a question" />
              <button type="submit" disabled={!question.trim()} aria-label="Ask question"><Send size={17} /></button>
            </form>
          )}
          <p className="portal-support-footnote">For one issue, add follow-ups to the same ticket in Help. Never share passwords or banking credentials.</p>
        </section>
      )}
      <button className="portal-support-launcher" type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={open ? "Close support assistant" : "Open support assistant"}>
        {open ? <X size={19} /> : <><Headphones size={19} /><span>Support</span></>}
      </button>
    </div>
  );
}

function ProfilePage({ user, profile, applications, runAction }) {
  const [summaryDraft, setSummaryDraft] = useState({ uid: "", value: "" });
  const summary = summaryDraft.uid === user.uid ? summaryDraft.value : profile?.profileSummary || "";
  const [socialDraft, setSocialDraft] = useState({ uid: "", value: null });
  const socialLinks = socialDraft.uid === user.uid
    ? socialDraft.value
    : {
      linkedin: profile?.socialLinks?.linkedin || "",
      github: profile?.socialLinks?.github || "",
      facebook: profile?.socialLinks?.facebook || "",
    };
  const [uploading, setUploading] = useState(false);
  const saveProfile = (event) => {
    event.preventDefault();
    runAction(() => updateApplicantProfile({
      profileSummary: summary.trim(),
      socialLinks,
    }, user), "Profile details saved.");
  };
  const uploadPhoto = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > DRIVE_FILE_LIMIT) {
      window.alert("Choose a JPG, PNG or WebP image smaller than 3 MB.");
      return;
    }
    setUploading(true);
    try {
      await runAction(async () => {
        const { path } = await uploadApplicationFile("", "profile-photo", file);
        await updateApplicantProfile({ photoURL: path }, user);
      }, "Profile picture updated.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };
  const application = applications.find((item) => item.applicantUid === user.uid) || applications[0];
  const savedSocialLinks = [
    { key: "linkedin", label: "LinkedIn", host: ["linkedin.com", "www.linkedin.com"] },
    { key: "github", label: "GitHub", host: ["github.com", "www.github.com"] },
    { key: "facebook", label: "Facebook", host: ["facebook.com", "www.facebook.com"] },
  ].flatMap(({ key, label, host }) => {
    const value = profile?.socialLinks?.[key];
    if (!value) return [];
    try {
      const url = new URL(value);
      return url.protocol === "https:" && host.includes(url.hostname.toLowerCase()) && url.pathname !== "/"
        ? [{ key, label, href: url.href }]
        : [];
    } catch {
      return [];
    }
  });

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">YOUR DETAILS</p><p>Official application details are verified and read-only. Update your introduction, picture and optional social links.</p></div></div>
      <div className="content-grid profile-grid">
        <section className="panel profile-card">
          <div className="profile-identity">
            <Avatar src={profile?.photoURL || user.photoURL} name={profile?.fullName || user.displayName || user.email} large />
            <div><h3>{profile?.fullName || user.displayName || "Applicant"}</h3><p>{user.email}</p>
              <label className="button button-outline upload-label">{uploading ? "Uploading..." : "Update picture"}<Upload size={15} /><input type="file" accept="image/*" onChange={uploadPhoto} disabled={uploading} /></label>
            </div>
          </div>
          <div className="readback-grid profile-data">
            <Readback label="Applicant name" value={application?.applicantName || profile?.fullName || user.displayName} />
            <Readback label="Application email" value={application?.applicantEmail || user.email} />
            <div className="readback"><span>Student / applicant ID <small className="verified-label">Verified · read-only</small></span><strong className="copy-value">{application?.studentId || "Assigned by admissions"} {application?.studentId && <CopyButton value={application.studentId} />}</strong></div>
            <Readback label="Faculty" value={application?.faculty} />
            <Readback label="Programme" value={application?.programName} />
            <Readback label="Application status" value={humanize(application?.status || "Awaiting link")} />
          </div>
          <div className="profile-social-preview">
            <strong>Social profiles</strong>
            {savedSocialLinks.length
              ? savedSocialLinks.map((link) => <a key={link.key} href={link.href} target="_blank" rel="noopener noreferrer">{link.label}<ArrowRight size={13} /></a>)
              : <span>No social links added yet.</span>}
          </div>
          <p className="page-footnote">For corrections to official application information, contact admissions through Help.</p>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="ABOUT YOU" title="Introduction & connections" />
          <form className="form-stack" onSubmit={saveProfile}>
            <label>Share a brief introduction or learning goal
              <textarea rows="7" maxLength={500} value={summary} onChange={(event) => setSummaryDraft({ uid: user.uid, value: event.target.value })} placeholder="Tell your learning team what motivates you..." />
              <span className="character-count">{summary.length}/500</span>
            </label>
            <label>LinkedIn profile
              <input type="url" maxLength={500} value={socialLinks.linkedin} onChange={(event) => setSocialDraft({ uid: user.uid, value: { ...socialLinks, linkedin: event.target.value } })} placeholder="https://www.linkedin.com/in/your-profile" />
            </label>
            <label>GitHub profile
              <input type="url" maxLength={500} value={socialLinks.github} onChange={(event) => setSocialDraft({ uid: user.uid, value: { ...socialLinks, github: event.target.value } })} placeholder="https://github.com/your-username" />
            </label>
            <label>Facebook profile
              <input type="url" maxLength={500} value={socialLinks.facebook} onChange={(event) => setSocialDraft({ uid: user.uid, value: { ...socialLinks, facebook: event.target.value } })} placeholder="https://www.facebook.com/your-profile" />
            </label>
            <p className="page-footnote">Links must use HTTPS and go directly to the matching social platform. Profile links are optional.</p>
            <button className="button button-primary" type="submit">Save profile details <Check size={16} /></button>
          </form>
        </section>
      </div>
    </div>
  );
}

function CommandPalette({ open, query, results, onQueryChange, onSelect, onClose }) {
  const inputRef = useRef(null);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  if (!open) return null;

  return (
    <div className="command-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="command-palette" role="dialog" aria-modal="true" aria-label="Search and navigate">
        <div className="command-search">
          <Search size={19} />
          <input
            ref={inputRef}
            autoComplete="off"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search applicants, IDs, programmes, tickets..."
            aria-label="Search applicants, programmes, tickets, and workspace"
          />
          <button type="button" className="command-close" onClick={onClose} aria-label="Close search">Esc</button>
        </div>
        <div className="command-results" role="listbox" aria-label="Search results">
          {results.length === 0 ? (
            <p className="command-empty">No matching records or workspace actions.</p>
          ) : results.map((result, index) => (
            <button
              type="button"
              role="option"
              aria-selected="false"
              className="command-result"
              key={`${result.kind}-${result.recordId || result.tab}-${index}`}
              onClick={() => onSelect(result)}
            >
              <span className="command-result-icon">{result.kind === "navigation" ? <ArrowRight size={16} /> : <Search size={16} />}</span>
              <span className="command-result-copy"><strong>{result.label}</strong><small>{result.detail}</small></span>
              <span className="command-result-kind">{result.kind === "navigation" ? "Workspace" : result.kind}</span>
            </button>
          ))}
        </div>
        <footer className="command-footer"><span>Jump to an item</span><span><kbd>Ctrl</kbd> + <kbd>K</kbd> to search</span></footer>
      </section>
    </div>
  );
}

function AdminWorkspace({ tab, setAdminTab, applications, programs, websiteCatalogue, payments, tickets, aidRequests, user, adminProfile, isMasterAdmin, theme, setTheme, offerTermsTemplate, offerTermsTemplateStored, offerTermsTemplateLoaded, runAction, downloadPrivateFile, navigationRequest }) {
  const [selectedApplicationId, setSelectedApplicationId] = useState(
    navigationRequest?.kind === "application" ? navigationRequest.recordId : "",
  );
  const assessmentNavigation = { requestId: 0, applicationId: "", sessionId: "" };
  const [assessmentSettingsTarget, setAssessmentSettingsTarget] = useState(null);
  const [applicationNavigation, setApplicationNavigation] = useState(() => ({
    requestId: navigationRequest?.kind === "application" ? navigationRequest.requestId : 0,
    stageId: navigationRequest?.kind === "application" ? navigationRequest.stageId || "all" : "",
  }));

  const openAssessmentSettings = (applicationId, sessionId = "") => {
    setSelectedApplicationId(applicationId);
    setAssessmentSettingsTarget((current) => ({
      requestId: (current?.requestId || 0) + 1,
      applicationId,
      sessionId,
    }));
  };

  const openApplicationStage = (applicationId, stageId) => {
    setAssessmentSettingsTarget(null);
    setSelectedApplicationId(applicationId);
    setApplicationNavigation((current) => ({
      requestId: current.requestId + 1,
      stageId,
    }));
    setAdminTab("applications");
  };

  if (tab === "master-settings") {
    return isMasterAdmin
      ? <AdminMasterSettings user={user} runAction={runAction} setAdminTab={setAdminTab} theme={theme} setTheme={setTheme} offerTermsTemplate={offerTermsTemplate} offerTermsTemplateStored={offerTermsTemplateStored} offerTermsTemplateLoaded={offerTermsTemplateLoaded} />
      : <AccessDeniedScreen email={user.email} onSignOut={() => signOut(auth)} />;
  }
  if (tab === "profile") {
    return <AdminProfilePage user={user} profile={adminProfile} />;
  }
  if (tab === "applicants") {
    return <AdminApplicants applications={applications} programs={programs} websiteCatalogue={websiteCatalogue} user={user} runAction={runAction} onOpenApplicationStage={openApplicationStage} />;
  }
  if (tab === "programs") {
    return <AdminPrograms programs={programs} websiteCatalogue={websiteCatalogue} user={user} runAction={runAction} navigationTarget={navigationRequest} />;
  }
  if (tab === "applications") {
    return (
      <>
        <div className="admin-application-progress-shell" hidden={Boolean(assessmentSettingsTarget)}>
          <AdminApplicationProgress
            key={applicationNavigation.requestId}
            applications={applications}
            programs={programs}
            websiteCatalogue={websiteCatalogue}
            offerTermsTemplate={offerTermsTemplate}
            selectedApplicationId={selectedApplicationId}
            setSelectedApplicationId={setSelectedApplicationId}
            navigationTarget={applicationNavigation}
            onOpenAssessmentSettings={openAssessmentSettings}
            aidRequests={aidRequests}
            user={user}
            runAction={runAction}
            downloadPrivateFile={downloadPrivateFile}
          />
        </div>
        {assessmentSettingsTarget && (
          <AdminAssessmentsPage
            key={assessmentSettingsTarget.requestId}
            applications={applications}
            programs={programs}
            navigationTarget={assessmentSettingsTarget}
            focusedApplicationId={assessmentSettingsTarget.applicationId}
            onCloseFocusedView={() => setAssessmentSettingsTarget(null)}
            onOpenApplicationStage={openApplicationStage}
            user={user}
            runAction={runAction}
          />
        )}
      </>
    );
  }
  if (tab === "assessments") {
    return <AdminAssessmentsPage applications={applications} programs={programs} navigationTarget={assessmentNavigation} onOpenApplicationStage={openApplicationStage} user={user} runAction={runAction} />;
  }
  if (tab === "registration") return <AdminRegistration applications={applications} programs={programs} onOpenApplicationStage={openApplicationStage} user={user} runAction={runAction} />;
  if (tab === "closed") return <AdminClosedOutcomes applications={applications} programs={programs} onOpenApplicationStage={openApplicationStage} runAction={runAction} />;
  if (tab === "payments") return <AdminPayments payments={payments} applications={applications} user={user} runAction={runAction} downloadPrivateFile={downloadPrivateFile} />;
  if (tab === "aid") return <AdminAidRequests requests={aidRequests} applications={applications} runAction={runAction} onOpenApplicationStage={openApplicationStage} />;
  if (tab === "support") return <AdminSupportQueue tickets={tickets} user={user} runAction={runAction} navigationTarget={navigationRequest} />;
  return <AdminOverview applications={applications} programs={programs} websiteCatalogue={websiteCatalogue} payments={payments} tickets={tickets} aidRequests={aidRequests} user={user} onOpenApplicationStage={openApplicationStage} setAdminTab={setAdminTab} />;
}

function AdminAssessmentsPage({ applications, programs, navigationTarget, focusedApplicationId = "", onCloseFocusedView, onOpenApplicationStage, user, runAction }) {
  const [sessions, setSessions] = useState([]);
  const [sessionDetail, setSessionDetail] = useState(null);
  const [events, setEvents] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [sessionFilter, setSessionFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [navigationError, setNavigationError] = useState("");
  const [reviewForm, setReviewForm] = useState({ gradeAggregate: "", result: "pass" });
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiScores, setAiScores] = useState([]);
  const [aiReviewNote, setAiReviewNote] = useState("");
  const [aiError, setAiError] = useState("");
  const [proctorReportBusy, setProctorReportBusy] = useState(false);
  const [completionEmailBusy, setCompletionEmailBusy] = useState(false);
  const [decisionEmailBusy, setDecisionEmailBusy] = useState(false);
  const [rescheduleBusy, setRescheduleBusy] = useState(false);
  const [rescheduleDraft, setRescheduleDraft] = useState({ sessionId: "", date: "", time: "", venue: "" });
  const [rescheduleNotice, setRescheduleNotice] = useState({ sessionId: "", message: "", failed: false });
  const [proctorReportError, setProctorReportError] = useState("");
  const [reportRequestError, setReportRequestError] = useState({ sessionId: "", message: "" });
  const [reportRefreshNonce, setReportRefreshNonce] = useState(0);
  const [reportRefreshing, setReportRefreshing] = useState(false);
  const [dismissedNavigationRequestId, setDismissedNavigationRequestId] = useState(0);
  const focusedApplication = applications.find((application) => application.id === focusedApplicationId) || null;
  const isFocusedView = Boolean(focusedApplicationId);
  const hasNavigationTarget = Boolean(navigationTarget?.requestId && navigationTarget.applicationId);
  const targetApplication = focusedApplication
    || applications.find((application) => application.id === navigationTarget?.applicationId);
  const targetApplicationGroup = targetApplication
    ? [targetApplication, ...getLinkedProgrammeChoices(targetApplication, applications)]
    : [];
  const targetApplicationIds = new Set(targetApplicationGroup.map((application) => application.id));
  const targetedSessions = targetApplication
    ? sessions.filter((session) => {
      if (session.id === navigationTarget?.sessionId) return true;
      if (session.applicationId && targetApplicationIds.has(session.applicationId)) return true;
      const targetReference = targetApplication.reference;
      const targetEmail = normalizeEmail(targetApplication.applicantEmail);
      return Boolean(targetReference
        && targetApplication.applicantUid
        && targetEmail
        && session.applicantUid === targetApplication.applicantUid
        && normalizeEmail(session.applicantEmail) === targetEmail
        && (!targetApplication.assessmentDefinitionId
          || session.assessmentDefinitionId === targetApplication.assessmentDefinitionId)
        && (session.applicationReference === targetReference || session.applicationId === targetReference));
    })
    : [];
  const navigationSession = hasNavigationTarget
    ? targetedSessions.find((session) => session.id === navigationTarget.sessionId)
      || [...targetedSessions]
        .sort((left, right) => String(right.issuedAt || right.date || "").localeCompare(String(left.issuedAt || left.date || "")))[0]
      || null
    : null;
  const navigationTargetActive = hasNavigationTarget
    && dismissedNavigationRequestId !== navigationTarget.requestId;
  const selected = navigationTargetActive
    ? navigationSession
    : sessions.find((session) => session.id === selectedId) || sessions[0];
  const selectedApplicantEmail = normalizeEmail(selected?.applicantEmail);
  const referencedApplications = applications.filter((item) => selected?.applicationReference
    && item.reference === selected.applicationReference
    && selectedApplicantEmail
    && normalizeEmail(item.applicantEmail) === selectedApplicantEmail
    && (!selected?.applicantUid || item.applicantUid === selected.applicantUid));
  const activeReferencedApplications = referencedApplications
    .filter((item) => item.workflowStage === "assessment");
  const selectedApplication = applications.find((item) => item.id === selected?.applicationId);
  const application = selectedApplication
    || (activeReferencedApplications.length === 1 ? activeReferencedApplications[0] : null)
    || (referencedApplications.length === 1 ? referencedApplications[0] : null)
    || focusedApplication;
  const resolvedApplicationId = resolveAssessmentReviewApplicationId({
    selectedSessionId: selected?.id,
    sessionDetail,
    selectedApplication,
    focusedApplication,
    application,
    navigationTarget,
  });
  const sessionApplicationId = selected?.applicationId || resolvedApplicationId;
  const selectedProgram = programs.find((item) => item.id === application?.programId)
    || programs.find((item) => String(item.name || "").trim().toLowerCase() === String(application?.programName || "").trim().toLowerCase());
  const participantAssessment = useLiveDoc("applications", application?.id, "participant", "assessment");
  const scopedSessions = isFocusedView ? targetedSessions : sessions;
  const reviewedSessions = scopedSessions.filter((session) => session.status === "submitted" && session.reviewStatus === "final");
  const pendingReviewSessions = scopedSessions.filter((session) => session.status === "submitted" && session.reviewStatus !== "final");
  const visibleSessions = scopedSessions.filter((session) => {
    if (sessionFilter === "reviewed") return session.status === "submitted" && session.reviewStatus === "final";
    if (sessionFilter === "pending") return session.status === "submitted" && session.reviewStatus !== "final";
    return true;
  });
  const attemptNumberById = useMemo(() => {
    const ordered = [...scopedSessions].sort((left, right) => (
      new Date(left.issuedAt || `${left.date || ""}T${left.time || "00:00"}`).getTime()
      - new Date(right.issuedAt || `${right.date || ""}T${right.time || "00:00"}`).getTime()
    ));
    const counts = new Map();
    const numbers = new Map();
    ordered.forEach((session) => {
      const ownerKey = focusedApplication
        ? `${focusedApplication.applicantUid || session.applicantUid || session.id}:${focusedApplication.assessmentDefinitionId || session.assessmentDefinitionId || ""}:${focusedApplication.reference || session.applicationReference || ""}`
        : session.applicationId
          || `${session.applicantUid || session.applicantEmail || session.id}:${session.assessmentDefinitionId || ""}:${session.applicationReference || ""}`;
      const next = (counts.get(ownerKey) || 0) + 1;
      counts.set(ownerKey, next);
      numbers.set(session.id, next);
    });
    return numbers;
  }, [scopedSessions, focusedApplication]);

  const refresh = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setError("");
    try {
      const result = await requestAssessmentAction("admin-list", {}, user);
      setSessions(result.sessions || []);
      setSelectedId((current) => result.sessions?.some((session) => session.id === current)
        ? current
        : result.sessions?.[0]?.id || "");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refresh();
    const intervalId = window.setInterval(() => refresh(false), 60000);
    return () => window.clearInterval(intervalId);
  }, [refresh]);

  useEffect(() => {
    if (!navigationTarget?.requestId || !navigationTarget.applicationId || loading || error) return;
    if (navigationSession) {
      setSessionFilter("all");
      setSelectedId(navigationSession.id);
      setNavigationError("");
      return;
    }
    setNavigationError(`No assessment session was found for application ${navigationTarget.applicationId}. Refresh the queue or confirm the applicant's booking first.`);
  }, [navigationTarget?.requestId, navigationTarget?.applicationId, loading, error, navigationSession]);

  useEffect(() => {
    if (!selected?.id) {
      setEvents([]);
      setSessionDetail(null);
      return;
    }
    let active = true;
    requestAssessmentAction("admin-session", { sessionId: selected.id }, user)
      .then((result) => {
        if (active) {
          setSessionDetail(result.session);
          setReportRequestError({ sessionId: "", message: "" });
        }
      })
      .catch((requestError) => {
        if (active) setReportRequestError({ sessionId: selected.id, message: requestError.message });
      })
      .finally(() => { if (active) setReportRefreshing(false); });
    requestAssessmentAction("admin-events", { sessionId: selected.id }, user)
      .then((result) => { if (active) setEvents(result.events || []); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [selected?.id, selected?.status, reportRefreshNonce, user]);

  useEffect(() => {
    if (!selected?.id) {
      setReviewForm({ gradeAggregate: "", result: "pass" });
      return;
    }
    const currentSession = sessionDetail?.id === selected.id ? sessionDetail : null;
    setReviewForm({
      gradeAggregate: currentSession?.gradeAggregate || selected.gradeAggregate || "",
      result: currentSession?.reviewResult || selected.reviewResult || "pass",
    });
  }, [selected?.id, selected?.gradeAggregate, selected?.reviewResult, sessionDetail]);

  useEffect(() => {
    if (!selected?.id || sessionDetail?.id !== selected.id) {
      setAiScores([]);
      setAiReviewNote("");
      setAiError("");
      return;
    }
    const savedScores = sessionDetail.aiScoringReview?.scores
      || sessionDetail.aiScoringProposal?.scores
      || [];
    setAiScores(savedScores.map((item) => ({ ...item })));
    setAiReviewNote(sessionDetail.aiScoringReview?.reviewNote || "");
    setAiError("");
  }, [
    selected?.id,
    sessionDetail?.id,
    sessionDetail?.aiScoringProposal?.scores,
    sessionDetail?.aiScoringReview?.reviewNote,
    sessionDetail?.aiScoringReview?.scores,
  ]);

  const formatAggregate = (aggregates) => {
    if (!aggregates?.overall || aggregates.overall.percentage == null) return "";
    const formatScore = (value) => Number(value.toFixed(2)).toString();
    const sections = aggregates.sections.map((section) => (
      `${section.title}: ${formatScore(section.totalPoints)}/${section.totalPossible} (${section.percentage}%)`
    ));
    return `${sections.join(" · ")} · Overall ${formatScore(aggregates.overall.points)}/${aggregates.overall.possible} (${aggregates.overall.percentage}%)`;
  };

  const generateAiProposal = async () => {
    if (!selected || !reportSession?.writtenQuestions) return;
    setAiBusy(true);
    setAiError("");
    try {
      const result = await requestAssessmentAction("admin-ai-proposal", {
        sessionId: selected.id,
      }, user);
      setAiScores(result.proposal.scores.map((item) => ({ ...item })));
      setSessionDetail((current) => current?.id === selected.id
        ? { ...current, aiScoringProposal: result.proposal, aiScoringReview: null }
        : current);
    } catch (requestError) {
      setAiError(requestError.message);
    } finally {
      setAiBusy(false);
    }
  };

  const generateProctoringReport = async () => {
    if (!selected) return;
    setProctorReportBusy(true);
    setProctorReportError("");
    try {
      const result = await requestAssessmentAction("admin-proctoring-report", {
        sessionId: selected.id,
      }, user);
      setSessionDetail((current) => current?.id === selected.id
        ? { ...current, proctoringReport: result.report }
        : current);
    } catch (requestError) {
      setProctorReportError(requestError.message);
    } finally {
      setProctorReportBusy(false);
    }
  };

  const resendCompletionEmail = async () => {
    if (!selected) return;
    setCompletionEmailBusy(true);
    setError("");
    try {
      const result = await requestAssessmentAction("admin-completion-email", {
        sessionId: selected.id,
      }, user);
      setSessionDetail((current) => current?.id === selected.id
        ? { ...current, completionEmailStatus: "sent", completionEmailSentAt: result.sentAt }
        : current);
      await refresh(false);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCompletionEmailBusy(false);
    }
  };

  const resendDecisionEmail = async () => {
    if (!selected) return;
    setDecisionEmailBusy(true);
    setError("");
    try {
      const result = await requestAssessmentAction("admin-result-email", {
        sessionId: selected.id,
      }, user);
      setSessionDetail((current) => current?.id === selected.id
        ? { ...current, resultEmailStatus: "sent", resultEmailSentAt: result.sentAt }
        : current);
      await refresh(false);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDecisionEmailBusy(false);
    }
  };

  const approveAiProposal = async () => {
    if (!selected || !aiReviewNote.trim()) {
      setAiError("Add an internal review note before approving the AI scoring.");
      return;
    }
    if (!resolvedApplicationId) {
      setAiError("Refresh the assessment report and confirm its linked applicant before approving.");
      return;
    }
    setAiBusy(true);
    setAiError("");
    try {
      await runAction(async () => {
        const result = await requestAssessmentAction("admin-ai-approve", {
          sessionId: selected.id,
          applicationId: resolvedApplicationId,
          scores: aiScores,
          reviewNote: aiReviewNote.trim(),
        }, user);
        setAiScores(result.review.scores.map((item) => ({ ...item })));
        setSessionDetail((current) => current?.id === selected.id
          ? {
            ...current,
            aiScoringReview: result.review,
            sectionAggregates: result.sectionAggregates,
          }
          : current);
      }, "AI scoring reviewed and approved. A human pass/fail decision is still required.", {
        onError: (requestError) => {
          const message = requestError instanceof Error && requestError.message.trim()
            ? requestError.message
            : "AI scoring approval failed. Refresh the assessment and try again.";
          setAiError(message);
        },
      });
    } finally {
      setAiBusy(false);
    }
  };

  const saveRescheduledAttempt = async (event) => {
    event.preventDefault();
    if (!selected || !canRescheduleSelectedAttempt) return;
    setRescheduleBusy(true);
    setError("");
    setRescheduleNotice({ sessionId: "", message: "", failed: false });
    try {
      const result = await requestAssessmentAction("admin-reschedule-unstarted", {
        sessionId: selected.id,
        applicationId: sessionApplicationId,
        date: rescheduleForm.date,
        time: rescheduleForm.time,
        venue: rescheduleForm.venue,
      }, user);
      setSessions((current) => current.map((session) => (
        session.id === selected.id
          ? { ...session, date: result.session.date, time: result.session.time, venue: result.session.venue }
          : session
      )));
      setSessionDetail((current) => current?.id === selected.id
        ? { ...current, date: result.session.date, time: result.session.time, venue: result.session.venue }
        : current);
      setRescheduleDraft({
        sessionId: selected.id,
        date: result.session.date,
        time: result.session.time,
        venue: result.session.venue,
      });
      setRescheduleNotice({
        sessionId: selected.id,
        message: result.emailSent
          ? "Attempt 2 was rescheduled. The applicant was emailed the updated booking and their existing secure access link."
          : result.emailWarning || "Attempt 2 was rescheduled, but the applicant email could not be delivered.",
        failed: !result.emailSent,
      });
      await refresh(false);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRescheduleBusy(false);
    }
  };

  const submitReview = (reviewStatus) => {
    if (!selected || selected.status !== "submitted") return;
    if (reviewStatus === "final" && !reportSession?.aiScoringReview) {
      setError("Review and approve the AI written-response scoring before finalizing the result.");
      return;
    }
    const gradeAggregate = reviewStatus === "final"
      ? formatAggregate(reportSession?.sectionAggregates)
      : reviewForm.gradeAggregate.trim();
    if (!gradeAggregate) {
      setError("Enter the human-reviewed grade aggregate before saving.");
      return;
    }
    setSaving(true);
    setError("");
    const autoFinalResult = reportSession?.sectionAggregates?.overall?.competence === "competent"
      ? "pass"
      : "fail";
    return runAction(async () => {
      const result = await requestAssessmentAction("admin-review", {
        sessionId: selected.id,
        applicationId: resolvedApplicationId,
        gradeAggregate,
        result: reviewStatus === "final" ? autoFinalResult : reviewForm.result,
        reviewStatus,
      }, user);
      if (reviewStatus === "final") setReportRefreshNonce((current) => current + 1);
      await refresh(false);
      if (result.emailWarning) setError(result.emailWarning);
    }, reviewStatus === "final"
      ? (result) => result?.alreadyFinalized
        ? "This attempt was already finalized; no records were changed."
        : "Assessment result finalized. Decision-email delivery status is shown in the report."
      : "Assessment mark saved privately for staff review.")
      .finally(() => setSaving(false));
  };

  const counts = {
    scheduled: scopedSessions.filter((session) => session.status === "scheduled").length,
    inProgress: scopedSessions.filter((session) => session.status === "in-progress").length,
    submitted: scopedSessions.filter((session) => session.status === "submitted").length,
    pendingReview: scopedSessions.filter((session) => session.status === "submitted" && session.reviewStatus !== "final").length,
  };
  const reportSession = sessionDetail?.id === selected?.id ? sessionDetail : selected;
  const reportError = reportRequestError.sessionId === selected?.id ? reportRequestError.message : "";
  const canRescheduleSelectedAttempt = selected
    && attemptNumberById.get(selected.id) === 2
    && selected.status === "scheduled"
    && !selected.startedAt
    && !selected.submittedAt;
  const rescheduleForm = rescheduleDraft.sessionId === selected?.id
    ? rescheduleDraft
    : {
      sessionId: selected?.id || "",
      date: selected?.date || "",
      time: selected?.time || "",
      venue: selected?.venue || "",
    };
  const reportSections = reportSession?.sectionAggregates?.sections || [];
  const chartReady = reportSections.length === 3
    && reportSections.every((section) => section.percentage != null);
  const radarCoordinate = (percentage, index) => {
    const angle = (-90 + index * 120) * (Math.PI / 180);
    const radius = 110 * Math.max(0, Math.min(100, Number(percentage) || 0)) / 100;
    return {
      x: 180 + Math.cos(angle) * radius,
      y: 145 + Math.sin(angle) * radius,
    };
  };
  const aiSectionFeedback = reportSession?.aiScoringReview?.sectionFeedback
    || reportSession?.aiScoringProposal?.sectionFeedback
    || [];

  return (
    <div className="page-stack">
      <div className={`page-intro${isFocusedView ? " assessment-settings-intro" : ""}`}>
        <div>
          <p className="eyebrow">{isFocusedView ? "APPLICATION PROGRESS · INDIVIDUAL ASSESSMENT" : "ASSESSMENT OPERATIONS"}</p>
          <h2>{isFocusedView ? "Assessment settings" : "Entrance assessment management"}</h2>
          <p>{isFocusedView
            ? `Participant-focused view for ${focusedApplication?.applicantName || focusedApplication?.applicantEmail || "the selected applicant"}: booking, attempts, evidence and review.`
            : "Monitor issued tickets, active attempts, completed submissions and staff-controlled result release."}</p>
        </div>
        {isFocusedView
          ? <button type="button" className="button button-outline" onClick={onCloseFocusedView}><ArrowLeft size={16} /> Back to application progress</button>
          : <button type="button" className="button button-outline" onClick={() => refresh()} disabled={loading}><Activity size={16} /> Refresh queue</button>}
      </div>
      {focusedApplication && (
        <section className="panel assessment-settings-profile">
          <div className="assessment-settings-profile-heading">
            <div>
              <p className="eyebrow">SELECTED APPLICANT</p>
              <h3>{focusedApplication.applicantName || focusedApplication.applicantEmail || "Applicant"}</h3>
              <p>{focusedApplication.applicantEmail || "Email unavailable"}</p>
            </div>
            <span className={`status-pill status-${statusClass(focusedApplication.workflowStage || "assessment")}`}>
              {humanize(focusedApplication.workflowStage || "assessment")}
            </span>
          </div>
          <div className="readback-grid">
            <Readback label="Application ID" value={focusedApplication.id} />
            <Readback label="Programme" value={focusedApplication.programName} />
            <Readback label="Assessment band" value={focusedApplication.assessmentBand || focusedApplication.assessmentDefinitionId || selected?.examLabel} />
            <Readback label="Booking status" value={humanize(participantAssessment?.status || "Not scheduled")} />
            <Readback label="Appointment" value={participantAssessment?.date ? `${formatDate(participantAssessment.date)} · ${participantAssessment.time || ""}` : "Not scheduled"} />
            <Readback label="Recorded attempts" value={String(targetedSessions.length)} />
          </div>
          {targetApplicationGroup.length > 1 && (
            <p className="assessment-settings-context-note">
              This assessment is linked to {targetApplicationGroup.map((choice) => choice.programName).filter(Boolean).join(" and ")}.
            </p>
          )}
        </section>
      )}
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Tickets issued" value={String(counts.scheduled)} icon={CalendarDays} tone="green" />
        <StatCard label="In progress" value={String(counts.inProgress)} icon={Activity} tone="blue" />
        <StatCard label="Submitted" value={String(counts.submitted)} icon={FileCheck2} tone="gold" />
        <StatCard label="Awaiting human review" value={String(counts.pendingReview)} icon={ClipboardList} tone="lavender" />
      </div>
      {error && <div className="notice notice-error" role="alert"><CircleHelp size={17} /> {error}</div>}
      {navigationError && <div className="notice notice-error" role="status"><CircleHelp size={17} /> {navigationError}</div>}
      <div className="assessment-operations-grid">
        <section className="panel assessment-session-list">
          <PanelHeading eyebrow={isFocusedView ? "PARTICIPANT TEST HISTORY" : "SESSION QUEUE"} title="Assessment attempts" />
          {loading && <p className="muted">Loading assessment sessions…</p>}
          <div className="case-history-toggle assessment-session-filters" role="group" aria-label="Filter assessment attempts">
            <button type="button" className={sessionFilter === "all" ? "active" : ""} aria-pressed={sessionFilter === "all"} onClick={() => setSessionFilter("all")}>All ({scopedSessions.length})</button>
            <button type="button" className={sessionFilter === "pending" ? "active" : ""} aria-pressed={sessionFilter === "pending"} onClick={() => setSessionFilter("pending")}>Needs review ({pendingReviewSessions.length})</button>
            <button type="button" className={sessionFilter === "reviewed" ? "active" : ""} aria-pressed={sessionFilter === "reviewed"} onClick={() => setSessionFilter("reviewed")}>Reviewed ({reviewedSessions.length})</button>
          </div>
          {!loading && scopedSessions.length === 0 && (
            <p className="muted">{isFocusedView
              ? "No assessment attempts are linked to this applicant yet. Return to Application Progress to confirm a booking and issue the first ticket."
              : "No tickets have been issued yet. Confirm an applicant's booking from Application progress to create and email the QR ticket."}</p>
          )}
          {!loading && scopedSessions.length > 0 && visibleSessions.length === 0 && <p className="muted">No attempts match this filter.</p>}
          {visibleSessions.map((session) => (
            <button type="button" key={session.id} className={`assessment-session-card ${selected?.id === session.id ? "active" : ""}`} onClick={() => { setSelectedId(session.id); setDismissedNavigationRequestId(navigationTarget?.requestId || 0); setNavigationError(""); }}>
              <span className={`status-pill status-${session.status === "submitted" ? "approved" : "neutral"}`}>{humanize(session.status)}</span>
              <strong>{session.applicantName}</strong>
              <span>{session.examLabel}</span>
              <small>{session.applicationId} · Attempt {attemptNumberById.get(session.id) || 1}</small>
              <small>{session.date} · {session.time}</small>
              {session.reviewStatus === "final" && <em>{humanize(session.reviewResult || "finalized")} · {session.gradeAggregate || "Score unavailable"}</em>}
              {session.status === "submitted" && session.reviewStatus !== "final" && <em>Needs human review</em>}
            </button>
          ))}
        </section>
        <section className="panel assessment-session-detail">
          {!selected ? <><PanelHeading eyebrow="SESSION DETAIL" title="Select an attempt" /><p className="muted">Session details, saved responses and review controls appear here.</p></> : (
            <>
              <PanelHeading eyebrow="CANDIDATE SESSION" title={selected.applicantName} />
              {selected.status === "submitted" && (
                <div className="assessment-detail-toolbar">
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => {
                      setReportRefreshing(true);
                      setReportRefreshNonce((current) => current + 1);
                    }}
                    disabled={reportRefreshing}
                  >
                    {reportRefreshing ? "Refreshing report…" : "Refresh report"}
                  </button>
                </div>
              )}
              {reportError && (
                <div className="notice notice-error" role="alert">
                  <CircleHelp size={17} /> {reportError}
                  <button type="button" className="text-button" onClick={() => {
                    setReportRefreshing(true);
                    setReportRefreshNonce((current) => current + 1);
                  }}>Retry loading report</button>
                </div>
              )}
              <div className="readback-grid">
                <Readback label="Applicant email" value={selected.applicantEmail} />
                <Readback label="Application ID" value={selected.applicationId || selected.applicationReference || "Not provided"} />
                <Readback label="Attempt" value={String(attemptNumberById.get(selected.id) || 1)} />
                <Readback label="Assessment" value={selected.examLabel} />
                <Readback label="Appointment" value={`${selected.date} · ${selected.time}`} />
                <Readback label="Venue / mode" value={`${selected.venue || "Online"} · ${humanize(selected.mode)}`} />
                <Readback label="Programme" value={application?.programName || "Unavailable"} />
                <Readback label="Ticket issued" value={formatDate(selected.issuedAt)} />
                <Readback label="Session status" value={humanize(selected.status)} />
              </div>
              {canRescheduleSelectedAttempt && (
                <section className="assessment-reschedule-panel">
                  <PanelHeading eyebrow="CASE HANDLING · ATTEMPT 2" title="Reschedule unused attempt" />
                  <p className="field-note">The first attempt is preserved. This second ticket has not been started, so you can change its appointment without issuing a new assessment attempt.</p>
                  {rescheduleNotice.sessionId === selected.id && (
                    <div className={rescheduleNotice.failed ? "notice notice-error" : "info-callout"} role="status">
                      {rescheduleNotice.message}
                    </div>
                  )}
                  <form className="form-stack" onSubmit={saveRescheduledAttempt}>
                    <fieldset className="assessment-form-fields">
                      <label>New appointment date<input type="date" value={rescheduleForm.date} min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)} onChange={(event) => setRescheduleDraft({ ...rescheduleForm, date: event.target.value })} required /></label>
                      <label>New appointment time<input type="time" value={rescheduleForm.time} onChange={(event) => setRescheduleDraft({ ...rescheduleForm, time: event.target.value })} required /></label>
                      <label>Venue or online session details<input value={rescheduleForm.venue} onChange={(event) => setRescheduleDraft({ ...rescheduleForm, venue: event.target.value })} maxLength={200} /></label>
                    </fieldset>
                    <button className="button button-primary" type="submit" disabled={rescheduleBusy || !rescheduleForm.date || !rescheduleForm.time}>
                      {rescheduleBusy ? "Updating attempt 2…" : "Update booking & email applicant"} <Send size={16} />
                    </button>
                  </form>
                </section>
              )}
              {selected.status === "submitted" && (
                <div className={reportSession?.reviewStatus === "final" ? "info-callout top-space" : "case-reconciliation-note top-space"} role="status">
                  <ShieldCheck size={17} />
                  {reportSession?.reviewStatus === "final"
                    ? `Final result: ${humanize(reportSession.reviewResult || "unknown")} · ${reportSession.gradeAggregate || "Aggregate unavailable"}.`
                    : "Submitted attempt awaiting final human review."}
                </div>
              )}
              {selected.status === "submitted" && reportSession?.reviewStatus === "final" && reportSession?.reviewResult === "fail" && selectedProgram?.retakeAllowed && (
                <div className="assessment-retake-followup">
                  <p className="case-reconciliation-note" role="status">
                    {participantAssessment?.status === "retake-available"
                      ? "A retake is available. The applicant must request it before an administrator can confirm a new booking."
                      : "The programme permits a retake; verify the applicant has requested it before confirming another booking."}
                  </p>
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={() => onOpenApplicationStage(selected.applicationId, "assessment")}
                  >
                    Open assessment stage & retake status <ArrowRight size={16} />
                  </button>
                </div>
              )}
              {selected.status === "submitted" && (
                <>
                  <section className="assessment-report-block">
                    <h3>Submission and integrity review</h3>
                    <div className="readback-grid">
                      <Readback label="Completion confirmation" value={reportSession?.completionEmailStatus === "sent" ? `Email sent ${formatDate(reportSession.completionEmailSentAt)}` : "Confirmation email needs attention"} />
                      {reportSession?.reviewStatus === "final" && <Readback label="Decision email" value={reportSession?.resultEmailStatus === "sent" ? `Email sent ${formatDate(reportSession.resultEmailSentAt)}` : "Decision email needs attention"} />}
                      <Readback label="AI alert count" value={`${reportSession?.integrityAlertCount || 0} / 3`} />
                      <Readback label="Submission reason" value={humanize(reportSession?.submissionReason || "candidate-submitted")} />
                    </div>
                    {reportSession?.completionEmailStatus !== "sent" && <button type="button" className="button button-outline" onClick={resendCompletionEmail} disabled={completionEmailBusy}>{completionEmailBusy ? "Sending confirmation…" : "Resend completion confirmation"}</button>}
                    {reportSession?.reviewStatus === "final" && reportSession?.resultEmailStatus !== "sent" && <button type="button" className="button button-outline top-space" onClick={resendDecisionEmail} disabled={decisionEmailBusy}>{decisionEmailBusy ? "Sending decision…" : "Resend assessment decision"}</button>}
                    {reportSession?.integrityReviewRequired && <div className="case-reconciliation-note" role="status">This attempt ended after repeated proctoring signals or a required permission ended. Review the alert history below; signals are not proof of misconduct and must not automatically determine the result.</div>}
                    <div className="assessment-proctoring-report">
                      <div className="assessment-ai-score-heading"><strong>Proctoring activity report</strong><span>Signals only · human review required</span></div>
                      <button type="button" className="button button-outline" onClick={generateProctoringReport} disabled={proctorReportBusy || sessionDetail?.id !== selected.id}>
                        {proctorReportBusy ? "Generating report…" : reportSession?.proctoringReport ? "Regenerate report" : "Generate report"}
                      </button>
                      {reportSession?.proctoringReport && (
                        <div className="assessment-proctoring-summary">
                          <p>{reportSession.proctoringReport.summary}</p>
                          {(reportSession.proctoringReport.observations || []).map((observation, index) => (
                            <article key={`${observation.signal}-${index}`}>
                              <strong>{humanize(observation.signal)}</strong>
                              <p>{observation.observation}</p>
                              <small>Limit: {observation.limitation}</small>
                            </article>
                          ))}
                          <p className="muted">{reportSession.proctoringReport.limitations}</p>
                        </div>
                      )}
                      {proctorReportError && <p className="notice notice-error" role="alert">{proctorReportError}</p>}
                      {(reportSession?.proctoringEvents || []).length > 0
                        ? <ul className="assessment-event-list" aria-label="Proctoring alert history">
                          {reportSession.proctoringEvents.map((event, index) => (
                            <li key={`${event.occurredAt}-${index}`}>
                              <strong>{humanize(event.signal)}</strong> · {formatDate(event.occurredAt)}
                            </li>
                          ))}
                        </ul>
                        : <p className="muted">No qualifying proctoring signals were recorded for this attempt.</p>}
                    </div>
                  </section>
                  <div className="assessment-open-report"><a className="button button-outline" href={`#completed-assessment-${selected.id}`}>Open completed exam record</a></div>
                  <div className="info-callout top-space"><ShieldCheck size={17} /> Objective answers are answer-key scored. Gemini scores written responses only as an advisory; an admin must review and approve those scores and make the final pass/fail decision.</div>
                  <section className="assessment-report-block">
                    <h3>Section score aggregates</h3>
                    {chartReady && (
                      <div className="assessment-radar-wrap">
                        <svg className="assessment-radar" viewBox="0 0 360 270" role="img" aria-label="Triangular assessment score chart with ten-point rings">
                          {Array.from({ length: 10 }, (_, index) => {
                            const percentage = (index + 1) * 10;
                            const points = [0, 1, 2].map((sectionIndex) => {
                              const point = radarCoordinate(percentage, sectionIndex);
                              return `${point.x},${point.y}`;
                            }).join(" ");
                            return (
                              <g key={percentage}>
                                <polygon points={points} fill="none" stroke="var(--line)" strokeWidth="1" />
                                <text x="184" y={145 - (110 * percentage / 100) + 3}>{percentage}</text>
                              </g>
                            );
                          })}
                          {[0, 1, 2].map((index) => {
                            const point = radarCoordinate(100, index);
                            return <line key={`axis-${index}`} x1="180" y1="145" x2={point.x} y2={point.y} stroke="var(--line)" strokeWidth="1" />;
                          })}
                          <text x="184" y="148">0</text>
                          <polygon
                            points={reportSections.map((section, index) => {
                              const point = radarCoordinate(section.percentage, index);
                              return `${point.x},${point.y}`;
                            }).join(" ")}
                            fill="var(--forest)"
                            fillOpacity=".18"
                            stroke="var(--forest)"
                            strokeWidth="2"
                          />
                          {reportSections.map((section, index) => {
                            const point = radarCoordinate(section.percentage, index);
                            return <circle key={section.title} cx={point.x} cy={point.y} r="4" fill="var(--gold-dark)"><title>{`${section.title}: ${section.percentage}%`}</title></circle>;
                          })}
                          <text className="assessment-radar-axis-label" x="180" y="17" textAnchor="middle"><tspan x="180">Systems &amp; Spatial</tspan><tspan x="180" dy="10">Abstraction</tspan></text>
                          <text className="assessment-radar-axis-label" x="314" y="221" textAnchor="middle"><tspan x="314">Quantitative &amp;</tspan><tspan x="314" dy="10">Data Sensemaking</tspan></text>
                          <text className="assessment-radar-axis-label" x="46" y="221" textAnchor="middle"><tspan x="46">Algorithmic &amp;</tspan><tspan x="46" dy="10">Programmatic Logic</tspan></text>
                        </svg>
                        <p>Each ring represents 10 percentage points, from 10% to 100%.</p>
                      </div>
                    )}
                    <div className="assessment-section-scores">
                      {(reportSession?.sectionAggregates?.sections || reportSession?.objectiveScore?.sections || []).map((section) => (
                        <article key={section.title}>
                          <span>QUESTIONS {section.range}</span>
                          <strong>{section.title}</strong>
                          <span>{section.totalPossible == null || section.percentage == null
                            ? "Written review pending"
                            : `${section.totalPoints}/${section.totalPossible} · ${section.percentage}% · ${section.competence === "competent" ? "Competent" : "Not Yet Competent"}`}</span>
                          <small>Objective: {section.objectiveCorrect}/{section.objectiveAvailable} · Written: {section.writtenPoints || 0}/{section.writtenAvailable || 0} points</small>
                          <small>{section.objectiveAttempted}/{section.objectiveAvailable} objective responses attempted · {section.writtenReviewed || 0}/{section.writtenQuestionCount || 0} written responses reviewed</small>
                        </article>
                      ))}
                    </div>
                    <p>Competent is determined at 50% or above in each section. Written answers are scored 0–4 then normalized to one question each; the overall pass threshold is 50%. Scores remain advisory until reviewed and signed off by an administrator.</p>
                  </section>
                  <section className="assessment-report-block assessment-ai-scoring">
                    <h3>AI-assisted written-response scoring</h3>
                    <p>The admin-authenticated server sends only question text, grade band, and written responses to Gemini for a suggested rubric score. Applicant names and IDs are not sent. Admin approval and an independent pass/fail decision are required.</p>
                    {reportSession?.aiScoringReview && <div className="info-callout"><CheckCircle2 size={16} /> AI scoring approved by staff on {formatDate(reportSession.aiScoringReview.approvedAt)}. Final outcome is still human-controlled.</div>}
                    {sessionDetail?.id !== selected.id && <p className="muted">Loading securely saved assessment details…</p>}
                    {!reportSession?.aiScoringReview && (
                      <button type="button" className="button button-outline" onClick={generateAiProposal} disabled={aiBusy || sessionDetail?.id !== selected.id}>
                        {aiBusy ? "Scoring written responses…" : reportSession?.aiScoringProposal ? "Regenerate AI score proposal" : "Generate AI score proposal"}
                      </button>
                    )}
                    {aiSectionFeedback.length > 0 && (
                      <div className="assessment-ai-feedback">
                        <h4>{reportSession?.aiScoringReview ? "Reviewed section feedback" : "AI section-feedback proposal"}</h4>
                        {aiSectionFeedback.map((section) => (
                          <article key={section.title}>
                            <div><strong>{section.title}</strong><span>{section.competence
                              ? section.competence === "competent" ? "Competent" : "Not Yet Competent"
                              : "Awaiting staff approval"}</span></div>
                            <ul>{section.lines.map((line, index) => <li key={`${section.title}-${index}`}>{line}</li>)}</ul>
                          </article>
                        ))}
                      </div>
                    )}
                    {aiScores.length > 0 && (
                      <div className="assessment-ai-score-list">
                        {aiScores.map((item) => (
                          <article key={item.questionNumber}>
                            <div className="assessment-ai-score-heading"><strong>Question {item.questionNumber}</strong><span>AI confidence: {humanize(item.confidence)}</span></div>
                            <p><b>Question:</b> {reportSession?.questionPrompts?.[item.questionNumber]?.prompt || "Question text unavailable."}</p>
                            <p><b>Applicant response:</b> {reportSession?.answers?.[item.questionNumber] || "No response provided."}</p>
                            <p><b>AI rationale:</b> {item.rationale}</p>
                            <label>Reviewed score (0–4)<input type="number" min="0" max="4" step="1" value={item.score} disabled={Boolean(reportSession?.aiScoringReview) || aiBusy} onChange={(event) => {
                              const value = event.target.value;
                              setAiScores((current) => current.map((score) => (
                                score.questionNumber === item.questionNumber
                                  ? { ...score, score: value === "" ? "" : Number(value) }
                                  : score
                              )));
                            }} /></label>
                          </article>
                        ))}
                      </div>
                    )}
                    {!reportSession?.aiScoringReview && reportSession?.aiScoringProposal && (
                      <>
                        <label className="assessment-ai-note">Internal review note<textarea value={aiReviewNote} onChange={(event) => setAiReviewNote(event.target.value)} maxLength={1000} rows={3} placeholder="Record your review or explain any score changes." disabled={aiBusy} /></label>
                        <button type="button" className="button button-primary" onClick={approveAiProposal} disabled={aiBusy || aiScores.length !== reportSession.writtenQuestions?.length || aiScores.some((item) => item.score === "") || aiReviewNote.trim().length < 3}>
                          {aiBusy ? "Saving approval…" : "Approve AI scoring"}
                        </button>
                      </>
                    )}
                    {reportSession?.aiScoringReview?.reviewNote && <p className="muted">Staff review note: {reportSession.aiScoringReview.reviewNote}</p>}
                    {aiError && <p className="notice notice-error" role="alert">{aiError}</p>}
                  </section>
                  <section className="assessment-report-block">
                    <h3>Advisory tab-visibility events</h3>
                    <p>{events.length} event(s). These are context signals only and are not an automated cheating finding.</p>
                    {events.length > 0 && <ul className="assessment-event-list">{events.map((event, index) => <li key={`${event.occurredAt}-${index}`}>{humanize(event.type)} · {event.occurredAt ? new Date(event.occurredAt).toLocaleString() : "Time unavailable"}</li>)}</ul>}
                  </section>
                  <section className="assessment-report-block" id={`completed-assessment-${selected.id}`}>
                    <h3>Completed exam record</h3>
                    {sessionDetail?.id !== selected.id && <p className="muted">Loading securely saved responses…</p>}
                    <div className="assessment-answer-review">{Array.from({ length: 42 }, (_, index) => index + 1).map((question) => (
                      <article key={question}>
                        <strong>QUESTION {question}</strong>
                        <p className="assessment-record-prompt">{reportSession?.questionPrompts?.[question]?.prompt || "Question text unavailable."}</p>
                        {reportSession?.questionPrompts?.[question]?.figureContext && <p className="assessment-record-figure">{reportSession.questionPrompts[question].figureContext}</p>}
                        <p><b>Applicant response:</b> {reportSession?.answers?.[question] || <span className="muted">No response</span>}</p>
                      </article>
                    ))}</div>
                  </section>
                  <form className="panel-form assessment-review-form" onSubmit={(event) => { event.preventDefault(); submitReview("draft"); }}>
                    <h3>Human result review</h3>
                    {reportSession?.reviewStatus === "final" ? <div className="info-callout"><CheckCircle2 size={17} /> Result finalized. Any re-review must be handled through the approved records process.</div> : (
                      <>
                        {!reportSession?.aiScoringReview && <div className="case-reconciliation-note" role="status">Generate and approve the AI written-response scoring before finalizing. AI does not determine the pass/fail outcome.</div>}
                        <label>Staff note / draft grade aggregate<input value={reviewForm.gradeAggregate} onChange={(event) => setReviewForm({ ...reviewForm, gradeAggregate: event.target.value })} maxLength={500} placeholder="Optional draft note; final aggregate is calculated from approved section scores." required /></label>
                        <p className="field-note">The system derives the final outcome from the reviewed aggregate at the {ASSESSMENT_PASS_MARK}% threshold. Review and refine the AI scores above before signing off.</p>
                        <div className="action-row"><button type="submit" className="button button-outline" disabled={saving}>Save private draft</button><button type="button" className="button button-primary" disabled={saving || !reportSession?.aiScoringReview || reportSession?.sectionAggregates?.overall?.percentage == null} onClick={() => submitReview("final")}>Finalize and disclose</button></div>
                      </>
                    )}
                  </form>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function AdminOverview({ applications, programs, websiteCatalogue, payments, tickets, aidRequests, user, onOpenApplicationStage, setAdminTab }) {
  const [diagnostics, setDiagnostics] = useState(null);
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
  const applicationCases = bundleApplicationCases(applications, applications);
  const choicesForCase = (application) => application.bundleProgrammeChoices
    ?.map((choice) => applications.find((item) => item.id === choice.applicationId))
    .filter(Boolean) || [application];
  const websiteOpenPrograms = websiteCatalogue.programs.filter((program) => program.status === "open");
  const websiteFaculties = websiteCatalogue.faculties.map((faculty) => {
    const cataloguePrograms = websiteCatalogue.programs.filter((program) => program.facultyId === faculty.id);
    return {
      ...faculty,
      openCount: cataloguePrograms.filter((program) => program.status === "open").length,
      waitlistCount: cataloguePrograms.filter((program) => program.status === "waitlist").length,
    };
  });
  const acceptingPrograms = programs.filter((program) => isProgrammeAcceptingApplications(program, websiteCatalogue));
  const stageCounts = countApplicationQueueStages(applicationCases);
  const waiting = applicationCases.filter((application) => choicesForCase(application)
    .some((choice) => choice.workflowStage === "screening")).length;
  const isActiveChoice = (application) => !["enrolled", "unsuccessful", "forfeited", "declined"].includes(application.workflowStage)
    && !(application.workflowStage === "offer" && String(application.status || "").toLowerCase().includes("declined"));
  const inProgress = applicationCases.filter((application) => choicesForCase(application)
    .some(isActiveChoice)).length;
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const newApplications = applicationCases.filter((application) => choicesForCase(application)
    .some((choice) => timestampMillis(choice.createdAt) >= thirtyDaysAgo)).length;
  const activeCases = applicationCases.filter((application) => choicesForCase(application).some(isActiveChoice));
  const staleCases = activeCases
    .map((application) => ({
      ...application,
      lastActivityAt: Math.max(...choicesForCase(application).map((choice) => timestampMillis(choice.updatedAt || choice.createdAt))),
    }))
    .filter((application) => application.lastActivityAt && Date.now() - application.lastActivityAt >= 7 * 24 * 60 * 60 * 1000)
    .sort((left, right) => left.lastActivityAt - right.lastActivityAt);
  const staleCase = staleCases[0];
  const paymentReview = payments.filter((payment) => payment.status === "submitted").length;
  const openTickets = tickets.filter(isTicketOpen).length;
  const unclaimedTickets = tickets.filter((ticket) => isTicketOpen(ticket) && !ticket.assignedAdminUid).length;
  const pendingAid = aidRequests.filter((request) => request.status === "pending").length;
  const verifiedPayments = payments.filter((payment) => payment.status === "verified");
  const verifiedPaymentTotal = verifiedPayments.reduce((total, payment) => total + Number(payment.amount || 0), 0);
  const ratedTickets = tickets.filter((ticket) => Number.isInteger(ticket.rating) && ticket.rating >= 1 && ticket.rating <= 5);
  const averageSupportRating = ratedTickets.length
    ? (ratedTickets.reduce((total, ticket) => total + ticket.rating, 0) / ratedTickets.length).toFixed(1)
    : "—";
  const programmeCounts = applications.reduce((groups, application) => {
    const programme = programs.find((item) => item.id === application.programId)
      || programs.find((item) => String(item.name || "").trim().toLowerCase() === String(application.programName || "").trim().toLowerCase());
    const label = programme?.name || application.programName || "Unassigned programme";
    const key = programme?.id || label.trim().toLowerCase();
    groups[key] ||= { label, count: 0 };
    groups[key].count += 1;
    return groups;
  }, {});
  const topProgramme = Object.values(programmeCounts).sort((left, right) => right.count - left.count)[0];
  const checkConnections = async () => {
    setDiagnosticsBusy(true);
    try {
      const response = await fetch(`${ADMISSIONS_API_URL}/system-diagnostics`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await user.getIdToken(true)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The system diagnostic service returned an unreadable response.");
      }
      if (!response.ok) throw new Error(result.error || "System connections could not be checked.");
      setDiagnostics({ ...result, checkedAt: Date.now() });
    } catch (error) {
      setDiagnostics({ error: error.message || "System connections could not be checked.", checkedAt: Date.now() });
    } finally {
      setDiagnosticsBusy(false);
    }
  };
  const diagnosticStatus = (result) => {
    if (result.status !== "readable") return humanize(result.status || "Unknown");
    if (result.writeAccess === false) return "Read access only";
    if (result.writeAccess === null) return "Readable; edit access unverified";
    return "Connected";
  };
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">OPERATIONS SNAPSHOT</p><h2>Admissions overview</h2><p>Live workload from applications, payment submissions and learner support.</p></div></div>
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Application cases" value={String(applicationCases.length)} icon={Users} tone="green" onClick={() => setAdminTab("applicants")} />
        <StatCard label="New · last 30 days" value={String(newApplications)} icon={Activity} tone="blue" onClick={() => setAdminTab("applicants")} />
        <StatCard label="Active journeys" value={String(inProgress)} icon={ClipboardList} tone="lavender" onClick={() => onOpenApplicationStage("", "all")} />
        <StatCard label="Awaiting first review" value={String(waiting)} icon={Search} tone="gold" onClick={() => onOpenApplicationStage("", "screening")} />
      </div>
      <section className="panel system-diagnostics">
        <div className="system-diagnostics-heading">
          <div>
            <p className="eyebrow">PLATFORM HEALTH</p>
            <h3>Google Workspace and portal connections</h3>
            <p className="muted">Run a read-only check to identify which service account needs access. No spreadsheet or applicant data is changed.</p>
          </div>
          <button type="button" className="button button-outline" onClick={checkConnections} disabled={diagnosticsBusy}>
            {diagnosticsBusy ? "Checking connections…" : "Check connections"}
          </button>
        </div>
        {diagnostics?.checkedAt && <p className="diagnostics-checked-at">Last checked {new Date(diagnostics.checkedAt).toLocaleTimeString()}</p>}
        {diagnostics?.error && <p className="system-diagnostics-error" role="alert">{diagnostics.error}</p>}
        {diagnostics && !diagnostics.error && (
          <div className="system-diagnostics-grid" aria-live="polite">
            <div className="system-diagnostic-result">
              <span>Website spreadsheet</span>
              <strong>{diagnosticStatus(diagnostics.spreadsheet)}</strong>
              <small>Service account: {diagnostics.spreadsheet.principal}</small>
              {diagnostics.spreadsheet.role && <small>Detected file role: {humanize(diagnostics.spreadsheet.role)}</small>}
              {diagnostics.spreadsheet.message && <p>{diagnostics.spreadsheet.message}</p>}
            </div>
            <div className="system-diagnostic-result">
              <span>Activation and admissions database</span>
              <strong>{diagnosticStatus(diagnostics.activationFirestore)}</strong>
              <small>Service account: {diagnostics.activationFirestore.principal}</small>
              {diagnostics.activationFirestore.message && <p>{diagnostics.activationFirestore.message}</p>}
            </div>
            <div className="system-diagnostic-result">
              <span>Lisakhanya support ticket database</span>
              <strong>{diagnosticStatus(diagnostics.supportFirestore)}</strong>
              <small>Service account: {diagnostics.supportFirestore.principal}</small>
              {diagnostics.supportFirestore.usesSharedServiceAccount && <small>Uses the shared website service account</small>}
              {diagnostics.supportFirestore.message && <p>{diagnostics.supportFirestore.message}</p>}
            </div>
          </div>
        )}
      </section>
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="LIVE CASE DISTRIBUTION" title="Admissions pipeline" />
          <div className="pipeline-list">
            {[...STAGE_ORDER.map((stage) => ({
              id: stage,
              label: APPLICATION_STAGE_LABELS[stage],
              count: stageCounts[stage] || 0,
            })), { id: "closed", label: "Closed outcomes", count: stageCounts.closed }]
              .map((row) => {
                const share = applications.length ? Math.round((row.count / applications.length) * 100) : 0;
                return (
                  <button type="button" className="pipeline-row" key={row.id} title={`${row.count} of ${applications.length} applications · ${share}%`} onClick={() => onOpenApplicationStage("", row.id)}>
                    <span>{row.label}</span>
                    <strong>{row.count}</strong>
                    <div className="pipeline-bar"><span style={{ width: `${share}%` }} /></div>
                    <small>{share}%</small>
                  </button>
                );
              })}
          </div>
          <p className="page-footnote top-space">Counts are calculated from each case’s current workflow stage, including closed outcomes.</p>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="NEEDS ATTENTION" title="Staff queues" />
          <QueueLine icon={Search} label="Applications awaiting first review" value={waiting} onClick={() => onOpenApplicationStage("", "screening")} />
          <QueueLine icon={Activity} label="Active cases with no update for 7+ days" value={staleCases.length} onClick={() => onOpenApplicationStage(staleCase?.id || "", staleCase?.workflowStage || "all")} />
          <QueueLine icon={CreditCard} label="Payment submissions awaiting verification" value={paymentReview} onClick={() => setAdminTab("payments")} />
          <QueueLine icon={Headphones} label="Open learner support tickets" value={openTickets} onClick={() => setAdminTab("support")} />
          <QueueLine icon={TicketCheck} label="Unclaimed support tickets" value={unclaimedTickets} onClick={() => setAdminTab("support")} />
          <QueueLine icon={HandCoins} label="Financial aid requests pending review" value={pendingAid} onClick={() => setAdminTab("aid")} />
          {staleCase && (
            <button type="button" className="overview-attention-note" onClick={() => onOpenApplicationStage(staleCase.id, staleCase.workflowStage || "all")}>
              <strong>Longest-waiting active case</strong>
              <span>{staleCase.applicantName || staleCase.applicantEmail || "Applicant"} · {staleCase.programName || "Programme"} · {Math.floor((Date.now() - staleCase.lastActivityAt) / (24 * 60 * 60 * 1000))} days without an update</span>
            </button>
          )}
          <div className="info-callout top-space"><ShieldCheck size={17} /> Admin access is managed through the protected Firebase <code>admins</code> collection.</div>
        </section>
      </div>
      <section className="panel">
        <PanelHeading eyebrow="MEASURED FROM PORTAL RECORDS" title="Operational insights" />
        <p className="muted overview-data-note">These are descriptive signals from current application, payment, support and aid records—not forecasts or automated decisions.</p>
        <div className="overview-insight-grid">
          <button type="button" className="overview-insight-card" onClick={() => setAdminTab("payments")}><span>Verified payments recorded</span><strong>{formatMoney(verifiedPaymentTotal)}</strong><small>{verifiedPayments.length} verified submissions · submitted receipts are excluded</small><span className="insight-progress"><span style={{ width: `${payments.length ? Math.round((verifiedPayments.length / payments.length) * 100) : 0}%` }} /></span><small>{verifiedPayments.length} verified of {payments.length} payment records</small></button>
          <button type="button" className="overview-insight-card" onClick={() => setAdminTab("support")}><span>Support feedback</span><strong>{averageSupportRating}{averageSupportRating !== "—" ? " / 5" : ""}</strong><small>{ratedTickets.length} applicant ratings recorded</small></button>
          <button type="button" className="overview-insight-card" onClick={() => setAdminTab("applications")}><span>Most applied programme</span><strong>{topProgramme?.label || "No applications yet"}</strong><small>{topProgramme ? `${topProgramme.count} linked application records` : "Will populate from synchronized applications"}</small></button>
          <button type="button" className="overview-insight-card" onClick={() => setAdminTab("aid")}><span>Funding review queue</span><strong>{pendingAid}</strong><small>Applicant funding requests currently marked pending</small></button>
        </div>
      </section>
      <section className="panel">
        <PanelHeading
          eyebrow={`WEBSITE CATALOGUE · ${websiteCatalogue.status === "ready" ? `${websiteOpenPrograms.length} OPEN PROGRAMMES` : "LIVE STATUS UNAVAILABLE"}`}
          title="Programme availability"
        />
        {websiteCatalogue.status === "ready" ? (
          <>
            <p className="muted">Live public catalogue from the website. Programme-specific listings and closing dates are authoritative; portal pricing/review setup remains in Programs & criteria.</p>
            {websiteCatalogue.syncedAt && <small className="catalogue-sync-note">Last catalogue refresh: {new Date(websiteCatalogue.syncedAt).toLocaleTimeString()}</small>}
            <div className="program-mini-grid">
              {websiteFaculties.map((faculty) => (
                <div className="program-mini" key={faculty.id}>
                  <div className="program-mini-status">
                    <span className={`status-pill ${faculty.openCount ? "status-approved" : "status-neutral"}`}>
                      {faculty.openCount ? `${faculty.openCount} open` : "Waitlist / closed"}
                    </span>
                  </div>
                  <strong>{faculty.shortLabel || faculty.label}</strong>
                  <span>{faculty.openCount} currently open · {faculty.waitlistCount} waitlist</span>
                  <small>{faculty.closesAt ? `Applications close ${formatDate(faculty.closesAt)}` : "No open deadline; waitlist only"}</small>
                </div>
              ))}
            </div>
            {!websiteCatalogue.faculties.some((faculty) => /afrigenius/i.test(`${faculty.id} ${faculty.label}`)) && (
              <p className="case-reconciliation-note" role="note">Afrigenius is not present in the current website admissions catalogue, so it is not shown as open here. Add it to the website catalogue before the portal can reflect its application status.</p>
            )}
          </>
        ) : (
          <div className="notice notice-error" role="status">
            {websiteCatalogue.status === "loading" ? "Loading the authoritative website catalogue…" : `The website catalogue could not be loaded: ${websiteCatalogue.error}. The portal catalogue currently shows ${acceptingPrograms.length} configured open programmes.`}
          </div>
        )}
        {programs.length > 0 && (
          <div className="program-mini-grid top-space">
            {[...programs].sort((left, right) => String(left.name || "").localeCompare(String(right.name || ""))).map((program) => {
              const availability = getProgrammeAvailability(program, websiteCatalogue);
              return (
                <div className="program-mini" key={program.id}>
                  <div className="program-mini-status">
                    <span className={`status-pill ${availability.status === "open" ? "status-approved" : "status-neutral"}`}>
                      {availability.status === "open" ? "Open in portal" : humanize(availability.status)}
                    </span>
                  </div>
                  <strong>{program.name}</strong>
                  <span>{formatMoney(program.programCost)}</span>
                  <small>{program.faculty}{program.cohort ? ` · ${program.cohort}` : ""}{availability.closesAt ? ` · closes ${formatDate(availability.closesAt)}` : ""}</small>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function AdminMasterSettings({ user, runAction, setAdminTab, theme, setTheme, offerTermsTemplate, offerTermsTemplateStored, offerTermsTemplateLoaded }) {
  const [adminRecords, setAdminRecords] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [settingsAuditLogs, setSettingsAuditLogs] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingUid, setSavingUid] = useState("");
  const [templateDraft, setTemplateDraft] = useState(offerTermsTemplate);
  const [templateSaving, setTemplateSaving] = useState(false);

  useEffect(() => setTemplateDraft(offerTermsTemplate), [offerTermsTemplate]);

  useEffect(() => {
    let active = true;
    let adminRecordsReady = false;
    let profilesReady = false;
    const setReady = () => {
      if (active && adminRecordsReady && profilesReady) setLoading(false);
    };
    const unsubscribeAdmins = onSnapshot(collection(db, "admins"), (snapshot) => {
      if (!active) return;
      setAdminRecords(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      adminRecordsReady = true;
      setReady();
    }, (snapshotError) => {
      if (!active) return;
      setError(`Administrator access records could not be loaded: ${snapshotError.message}`);
      setLoading(false);
    });
    const unsubscribeProfiles = onSnapshot(collection(db, "adminProfiles"), (snapshot) => {
      if (!active) return;
      setProfiles(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
      profilesReady = true;
      setReady();
    }, (snapshotError) => {
      if (!active) return;
      setError(`Staff profiles could not be loaded: ${snapshotError.message}`);
      setLoading(false);
    });
    const auditQuery = query(collection(db, "adminAuditLogs"), orderBy("createdAt", "desc"), limit(20));
    const unsubscribeAudit = onSnapshot(auditQuery, (snapshot) => {
      if (active) setAuditLogs(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    }, (snapshotError) => {
      if (active) setError(`Master-admin audit history could not be loaded: ${snapshotError.message}`);
    });
    const settingsAuditQuery = query(collection(db, "masterSettingsAudit"), orderBy("createdAt", "desc"), limit(20));
    const unsubscribeSettingsAudit = onSnapshot(settingsAuditQuery, (snapshot) => {
      if (active) setSettingsAuditLogs(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    }, (snapshotError) => {
      if (active) setError(`Master-settings audit history could not be loaded: ${snapshotError.message}`);
    });
    return () => {
      active = false;
      unsubscribeAdmins();
      unsubscribeProfiles();
      unsubscribeAudit();
      unsubscribeSettingsAudit();
    };
  }, []);

  const profileByUid = new Map(profiles.map((profile) => [profile.id, profile]));
  const accounts = adminRecords.map((record) => {
    const profile = profileByUid.get(record.id);
    const identityEmail = profile?.email || record.email || "";
    const email = normalizeEmail(identityEmail);
    return {
      uid: record.id,
      email,
      identityEmail,
      fullName: profile?.fullName || record.fullName || record.email || record.id,
      enabled: record.enabled === true,
      isMaster: email === MASTER_ADMIN_EMAIL,
    };
  }).sort((left, right) => Number(right.isMaster) - Number(left.isMaster) || left.fullName.localeCompare(right.fullName));
  const filteredAccounts = accounts.filter((account) => (
    `${account.fullName} ${account.email} ${account.uid}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  ));
  const updateAccess = (account) => {
    if (account.uid === user.uid || account.isMaster) return;
    const enabled = !account.enabled;
    if (!enabled && !window.confirm(`Disable admissions access for ${account.email}?`)) return;
    setSavingUid(account.uid);
    return (async () => {
      try {
        await runAction(async () => {
          const batch = writeBatch(db);
          const auditRef = doc(collection(db, "adminAuditLogs"));
          batch.update(doc(db, "admins", account.uid), {
            enabled,
            lastAccessChangeId: auditRef.id,
            updatedAt: serverTimestamp(),
          });
          batch.set(auditRef, {
            actorUid: user.uid,
            actorEmail: user.email,
            action: "administrator-access-updated",
            targetUid: account.uid,
            targetEmail: account.identityEmail,
            enabled,
            createdAt: serverTimestamp(),
          });
          await batch.commit();
        }, enabled ? `Admissions access enabled for ${account.email}.` : `Admissions access disabled for ${account.email}.`);
      } finally {
        setSavingUid("");
      }
    })();
  };
  const saveOfferTemplate = () => {
    if (!offerTermsTemplateLoaded) return;
    const terms = templateDraft.trim();
    if (terms.length < 30 || terms.length > 4000) {
      setError("The offer template must contain between 30 and 4,000 characters.");
      return;
    }
    setTemplateSaving(true);
    setError("");
    return (async () => {
      try {
        await runAction(async () => {
          const batch = writeBatch(db);
          const auditRef = doc(collection(db, "masterSettingsAudit"));
          batch.set(doc(db, "portalSettings", "offerTemplate"), {
            terms,
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
            lastAuditId: auditRef.id,
          });
          batch.set(auditRef, {
            actorUid: user.uid,
            actorEmail: user.email,
            action: "offer-terms-template-updated",
            settingId: "offerTemplate",
            previousValue: offerTermsTemplateStored ? offerTermsTemplate : "",
            nextValue: terms,
            createdAt: serverTimestamp(),
          });
          await batch.commit();
        }, "The master offer terms template has been saved. New offer drafts will use it.");
      } finally {
        setTemplateSaving(false);
      }
    })();
  };
  const settingsHistory = [
    ...auditLogs.map((entry) => ({
      id: `access-${entry.id}`,
      action: `Staff access ${entry.enabled ? "enabled" : "disabled"}`,
      target: entry.targetEmail || entry.targetUid,
      actor: entry.actorEmail,
      createdAt: entry.createdAt,
    })),
    ...settingsAuditLogs.map((entry) => ({
      id: `settings-${entry.id}`,
      action: "Offer terms template updated",
      target: "Offer template",
      actor: entry.actorEmail,
      createdAt: entry.createdAt,
    })),
  ].sort((left, right) => timestampMillis(right.createdAt) - timestampMillis(left.createdAt)).slice(0, 20);

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">PROTECTED CONTROLS</p><h2>Master settings</h2><p>Manage existing staff access. The bootstrap master account is fixed to {MASTER_ADMIN_EMAIL}; it cannot be disabled from this page.</p></div></div>
      <div className="info-callout"><ShieldCheck size={17} /><span>Master access requires a verified email, the enabled Firebase admin record, and completed staff setup. Access changes and configuration edits are constrained by Firestore rules and recorded in an append-only audit log.</span></div>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="WORKFLOW POLICY" title="Programme-level controls" />
          <p>Intake availability, five weighted screening criteria, continuation thresholds, pricing, proof requirements and retake policy are configured on each programme record to avoid a second global source of truth.</p>
          <button type="button" className="button button-outline top-space" onClick={() => setAdminTab("programs")}>Open programme governance <ArrowRight size={15} /></button>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="INTEGRATIONS" title="Connection diagnostics" />
          <p>Website catalogue, admissions API, secure files, assessment services and support integrations remain server-managed. Secret credentials are not exposed in this client.</p>
          <button type="button" className="button button-outline top-space" onClick={() => setAdminTab("overview")}>Open operational diagnostics <ArrowRight size={15} /></button>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="ACCESSIBILITY" title="Display preference" />
          <p>The administrator's light or dark display preference is stored locally and does not change applicant or staff data.</p>
          <button type="button" className="button button-outline top-space" onClick={() => setTheme((value) => value === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={15} /> : <Moon size={15} />} Switch to {theme === "dark" ? "light" : "dark"} mode</button>
        </section>
      </div>
      <section className="panel">
        <PanelHeading eyebrow="OFFER DOCUMENT TEMPLATE" title="Default legal terms" />
        <p>New offer drafts use this approved starting text. Saving a new version does not alter offers already prepared, issued or accepted.</p>
        <label className="stage-review-evaluation">Default offer terms
          <textarea value={templateDraft} onChange={(event) => setTemplateDraft(event.target.value)} minLength={30} maxLength={4000} rows="10" disabled={!offerTermsTemplateLoaded || templateSaving} aria-label="Default offer terms template" />
          <small>{offerTermsTemplateLoaded ? `${templateDraft.length}/4000 characters · ${offerTermsTemplateStored ? "Saved template" : "Using built-in template"}` : "Loading saved template…"}</small>
        </label>
        <button type="button" className="button button-primary top-space" disabled={!offerTermsTemplateLoaded || templateSaving || templateDraft.trim() === offerTermsTemplate || templateDraft.trim().length < 30 || templateDraft.trim().length > 4000} onClick={saveOfferTemplate}>{templateSaving ? "Saving template…" : "Save template"} <Check size={15} /></button>
      </section>
      <section className="panel table-panel">
        <div className="table-toolbar"><PanelHeading eyebrow="ADMINISTRATOR ACCESS" title={`${accounts.filter((account) => account.enabled).length} enabled`} /><label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search staff name, email or UID" aria-label="Search administrator accounts" /></label></div>
        {loading ? <p className="muted">Loading protected administrator records…</p> : (
          <div className="table-scroll"><table><thead><tr><th>Staff member</th><th>Role</th><th>Access</th><th>Action</th></tr></thead><tbody>
            {filteredAccounts.map((account) => <tr key={account.uid}>
              <td><strong>{account.fullName}</strong><small>{account.email || account.uid}</small></td>
              <td>{account.isMaster ? "Master administrator" : "Admissions administrator"}</td>
              <td><span className={`status-pill status-${account.enabled ? "approved" : "neutral"}`}>{account.enabled ? "Enabled" : "Disabled"}</span></td>
              <td>{account.isMaster || account.uid === user.uid
                ? <span className="page-footnote">Protected</span>
                : <button type="button" className={`mini-action ${account.enabled ? "reject" : "approve"}`} disabled={savingUid === account.uid} onClick={() => updateAccess(account)}>{savingUid === account.uid ? "Saving…" : account.enabled ? "Disable access" : "Enable access"}</button>}</td>
            </tr>)}
            {!filteredAccounts.length && <tr><td colSpan="4" className="empty-table">{accounts.length ? "No staff accounts match this search." : "No administrator records are configured."}</td></tr>}
          </tbody></table></div>
        )}
      </section>
      <section className="panel table-panel">
        <PanelHeading eyebrow="IMMUTABLE MASTER AUDIT" title="Recent administrator changes" />
        <div className="table-scroll"><table><thead><tr><th>Action</th><th>Target</th><th>Changed by</th><th>Time</th></tr></thead><tbody>
          {settingsHistory.map((entry) => <tr key={entry.id}><td>{entry.action}</td><td>{entry.target}</td><td>{entry.actor}</td><td>{formatDate(entry.createdAt)}</td></tr>)}
          {!settingsHistory.length && <tr><td colSpan="4" className="empty-table">No master-settings changes have been recorded.</td></tr>}
        </tbody></table></div>
      </section>
      <p className="page-footnote">This page changes access for existing Firebase Auth accounts only. New staff onboarding remains a separate, verified invitation process.</p>
    </div>
  );
}

function AdminProfilePage({ user, profile }) {
  return (
    <div className="page-stack">
      <div className="page-intro">
        <div>
          <p className="eyebrow">STAFF DETAILS</p>
          <h2>Administrator profile</h2>
          <p>Your staff information and acknowledgement recorded during account setup.</p>
        </div>
      </div>
      <section className="panel">
        <PanelHeading eyebrow="ACCOUNT INFORMATION" title={profile?.fullName || user.displayName || "Administrator"} />
        <div className="readback-grid profile-data">
          <Readback label="Full name" value={profile?.fullName || user.displayName} />
          <Readback label="Work email" value={profile?.email || user.email} />
          <Readback label="Province" value={profile?.province} />
          <Readback label="City or town" value={profile?.city} />
          <Readback label="Office or campus" value={profile?.office} />
          <Readback label="Access acknowledgement" value={profile?.accessAcknowledged ? "Recorded" : "Not recorded"} />
        </div>
      </section>
    </div>
  );
}

function AdminApplicants({ applications, programs, websiteCatalogue, user, runAction, onOpenApplicationStage }) {
  const [search, setSearch] = useState("");
  const [cohortFilter, setCohortFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("all");
  const [timeWindowReference] = useState(() => Date.now());
  const [showForm, setShowForm] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [form, setForm] = useState({ applicantName: "", applicantEmail: "", studentId: "", programId: "" });
  const [syncSummary, setSyncSummary] = useState("");
  const applicantCases = bundleApplicationCases(applications, applications);
  const choicesForCase = (application) => application.bundleProgrammeChoices || [{
    applicationId: application.id,
    programName: application.programName,
    workflowStage: application.workflowStage || "screening",
    screeningScore: application.screeningScore ?? 0,
  }];
  const cohorts = [...new Set([
    ...applications.map((application) => cohortForApplication(application, programs)),
    ...programs.map((program) => program.cohort || ""),
  ].filter(Boolean))].sort();
  const searchValue = search.trim().toLocaleLowerCase();
  const filtered = applicantCases.filter((application) => {
    const choices = choicesForCase(application);
    const searchableValues = [
      application.id,
      application.reference,
      application.studentId,
      application.applicantUid,
      application.applicantName,
      application.applicantEmail,
      application.programName,
      application.programId,
      application.faculty,
      application.status,
      application.workflowStage,
      cohortForApplication(application, programs),
      ...choices.flatMap((choice) => [choice.applicationId, choice.programName, choice.workflowStage]),
    ];
    const matchesStage = stageFilter === "all" || choices.some((choice) => choice.workflowStage === stageFilter
      || (stageFilter === "closed" && ["unsuccessful", "forfeited", "declined"].includes(choice.workflowStage)));
    const matchesCohort = !cohortFilter || choices.some((choice) => {
      const linkedApplication = applications.find((item) => item.id === choice.applicationId) || application;
      return cohortForApplication(linkedApplication, programs) === cohortFilter;
    });
    return matchesCohort
      && matchesStage
      && (!searchValue || searchableValues.some((value) => String(value || "").toLocaleLowerCase().includes(searchValue)));
  });
  const acceptingPrograms = programs.filter((program) => isProgrammeAcceptingApplications(program, websiteCatalogue));
  const activeCount = applicantCases.filter((application) => choicesForCase(application)
    .some((choice) => !["enrolled", "unsuccessful", "forfeited", "declined"].includes(choice.workflowStage))).length;
  const unassignedCount = applicantCases.filter((application) => choicesForCase(application)
    .some((choice) => isUnassignedApplication(applications.find((item) => item.id === choice.applicationId) || application, programs))).length;
  const newCount = applicantCases.filter((application) => {
    const createdAt = timestampMillis(application.createdAt);
    return createdAt && createdAt >= timeWindowReference - 30 * 24 * 60 * 60 * 1000;
  }).length;
  const applicationStageFilter = (application) => (
    STAGE_ORDER.includes(application.workflowStage)
      ? application.workflowStage
      : ["unsuccessful", "forfeited", "declined"].includes(application.workflowStage) ? "closed" : "all"
  );

  const syncSpreadsheet = () => {
    setSyncBusy(true);
    return runAction(async () => {
      setSyncSummary("");
      const response = await fetch(`${ADMISSIONS_API_URL}/sync`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await user.getIdToken(true)}` },
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The spreadsheet sync API returned an unreadable response.");
      }
      if (!response.ok) throw new Error(result.error || "Website applications could not be synced.");
      setSyncSummary(`${result.created} new · ${result.updated} refreshed · ${result.skipped} skipped`);
    }, "Website spreadsheet sync completed.").finally(() => setSyncBusy(false));
  };

  const createApplicant = async (event) => {
    event.preventDefault();
    const program = programs.find((item) => item.id === form.programId);
    if (!program) return;
    await runAction(async () => {
      const applicationRef = doc(collection(db, "applications"));
      const timelineRef = doc(collection(db, "applications", applicationRef.id, "timeline"));
      const batch = writeBatch(db);
      batch.set(applicationRef, {
        applicantUid: null,
        applicantName: form.applicantName.trim(),
        applicantEmail: normalizeEmail(form.applicantEmail),
        studentId: form.studentId.trim(),
        programId: program.id,
        programName: program.name,
        faculty: program.faculty || "",
        cohort: program.cohort || "",
        status: "Awaiting pre-review",
        workflowStage: "screening",
        screeningScores: {},
        screeningScore: 0,
        source: "admin-entry",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(timelineRef, {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "application-record-created",
        summary: "Applicant record created by admissions",
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setForm({ applicantName: "", applicantEmail: "", studentId: "", programId: "" });
      setShowForm(false);
    }, "Applicant record created. Send access details through the approved admissions email process.");
  };

  return (
    <div className="page-stack">
      <div className="page-intro">
        <div><p className="eyebrow">APPLICANT DIRECTORY</p><h2>Applicants</h2><p>Review records linked from the website spreadsheet or entered by admissions.</p></div>
        <div className="inline-actions">
          <button className="button button-outline" type="button" onClick={syncSpreadsheet} disabled={syncBusy}><ArrowDownToLine size={16} /> {syncBusy ? "Syncing..." : "Sync website applications"}</button>
          <button className="button button-primary" type="button" onClick={() => setShowForm((value) => !value)}><Plus size={17} /> Add applicant</button>
        </div>
      </div>
      {syncSummary && <p className="sync-summary" role="status">Last sync: {syncSummary}</p>}
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Application cases" value={String(applicantCases.length)} icon={Users} tone="green" />
        <StatCard label="New · last 30 days" value={String(newCount)} icon={Activity} tone="blue" />
        <StatCard label="Active journeys" value={String(activeCount)} icon={ClipboardList} tone="lavender" />
        <StatCard label="Unassigned programme links" value={String(unassignedCount)} icon={CircleHelp} tone="gold" />
      </div>
      {showForm && (
        <section className="panel">
          <PanelHeading eyebrow="NEW APPLICANT RECORD" title="Create an application record" />
          <form className="form-grid" onSubmit={createApplicant}>
            <label>Applicant name<input required value={form.applicantName} onChange={(event) => setForm({ ...form, applicantName: event.target.value })} /></label>
            <label>Application email<input type="email" required value={form.applicantEmail} onChange={(event) => setForm({ ...form, applicantEmail: event.target.value })} /></label>
            <label>Student / applicant ID<input value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })} /></label>
            <label>Programme<select required value={form.programId} onChange={(event) => setForm({ ...form, programId: event.target.value })}><option value="">Select an open programme</option>{acceptingPrograms.map((program) => {
              const availability = getProgrammeAvailability(program, websiteCatalogue);
              return <option value={program.id} key={program.id}>{program.name}{availability.closesAt ? ` · closes ${formatDate(availability.closesAt)}` : ""}</option>;
            })}</select></label>
            <div className="full-span info-callout"><CircleHelp size={17} /> After the five-aspect pre-review is complete, admissions can email a one-time password setup link to this address.</div>
            <div className="full-span"><button type="submit" className="button button-primary">Create record <ArrowRight size={17} /></button></div>
          </form>
        </section>
      )}
      <section className="panel table-panel">
        <div className="table-toolbar"><PanelHeading eyebrow="BUNDLED BEFORE OFFERS" title={`${filtered.length} of ${applicantCases.length} application cases`} /><div className="inline-actions"><label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, ID or programme" aria-label="Search applicant cases" /></label><label className="search-field"><span className="sr-only">Filter by cohort</span><select value={cohortFilter} onChange={(event) => setCohortFilter(event.target.value)}><option value="">All cohorts</option>{cohorts.map((cohort) => <option value={cohort} key={cohort}>{cohort}</option>)}</select></label><label className="search-field"><span className="sr-only">Filter by stage</span><select value={stageFilter} onChange={(event) => setStageFilter(event.target.value)}><option value="all">All stages</option>{STAGE_ORDER.map((stage) => <option value={stage} key={stage}>{APPLICATION_STAGE_LABELS[stage]}</option>)}<option value="closed">Closed outcomes</option></select></label></div></div>
        <div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Programme</th><th>Cohort</th><th>Stage</th><th>Screening score</th><th>Standing</th><th>Record</th></tr></thead><tbody>
          {filtered.map((application) => {
            const choices = choicesForCase(application);
            const stages = [...new Set(choices.map((choice) => choice.workflowStage))];
            const scores = [...new Set(choices.map((choice) => Number(choice.screeningScore) || 0))];
            const screeningScore = Math.max(...scores);
            const representative = applications.find((item) => item.id === application.id) || application;
            return (
              <tr key={application.id}>
                <td><strong>{application.applicantName || "Name not provided"}</strong><small>{application.applicantEmail || "Email not provided"} · {application.reference || application.id}</small></td>
                <td><div className="bundle-choice-list">{choices.map((choice) => <small key={choice.applicationId}>{choice.preferenceOrder ? <><strong>{choice.preferenceOrder === 1 ? "First choice" : "Second choice"}</strong> · </> : null}{choice.programName}</small>)}</div></td>
                <td>{cohortForApplication(application, programs) || "—"}</td>
                <td title={stages.length > 1 ? choices.map((choice) => `${choice.programName}: ${APPLICATION_STAGE_LABELS[choice.workflowStage] || "Initial screening"}`).join(" · ") : ""}>
                  {stages.length > 1 ? <span className="status-pill status-pending">Progress mismatch</span> : APPLICATION_STAGE_LABELS[stages[0]] || "Initial screening"}
                </td>
                <td>{screeningScore}/100{scores.length > 1 && <small>Scores differ · reconcile</small>}</td>
                <td><span className={`status-pill status-${statusClass(application.status)}`}>{humanize(application.status || "Awaiting review")}</span></td>
                <td><button type="button" className="table-link" onClick={() => onOpenApplicationStage(representative.id, applicationStageFilter(representative))}>Open case <ArrowRight size={13} /></button></td>
              </tr>
            );
          })}
          {!filtered.length && <tr><td colSpan="7" className="empty-table">No applicant records match these filters.</td></tr>}
        </tbody></table></div>
      </section>
      <p className="page-footnote">Sync imports current applications from the website’s Admissions sheet. Waitlist rows are excluded; existing admissions decisions and applicant progress are preserved.</p>
    </div>
  );
}

function AdminPrograms({ programs, websiteCatalogue, user, runAction, navigationTarget }) {
  const [search, setSearch] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [editingProgramId, setEditingProgramId] = useState("");
  const [form, setForm] = useState({
    name: "", faculty: "", cohort: "", programCost: "", registrationFee: "", monthlyInstallment: "",
    monthlyDueDay: "1", acceptingApplications: false, financialProofRequired: false, retakeAllowed: false,
    softReviewThreshold: "60", paymentMethodLabel: "Bank transfer or in-person", paymentInstructions: "",
    criteria: DEFAULT_SCREENING_CRITERIA,
  });
  const formDurationMonths = getProgramDurationMonths(form);
  const updateCriterion = (index, key, value) => {
    const criteria = form.criteria.map((item, itemIndex) => itemIndex === index
      ? { ...item, [key]: key === "weight" ? Number(value) : value }
      : item);
    setForm({ ...form, criteria });
  };
  const createProgram = async (event) => {
    event.preventDefault();
    if (form.criteria.length !== 5 || form.criteria.reduce((sum, item) => sum + Number(item.weight), 0) !== 100) {
      window.alert("Please keep exactly five screening criteria and make their weights add up to 100.");
      return;
    }
    await runAction(async () => {
      const programData = {
        ...form,
        programCost: Number(form.programCost),
        registrationFee: Number(form.registrationFee) || 0,
        monthlyInstallment: Number(form.monthlyInstallment) || 0,
        monthlyDueDay: Number(form.monthlyDueDay) || 1,
        softReviewThreshold: Number(form.softReviewThreshold),
        updatedAt: serverTimestamp(),
      };
      if (editingProgramId) {
        await updateDoc(doc(db, "programs", editingProgramId), programData);
      } else {
        await addDoc(collection(db, "programs"), {
          ...programData,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      setEditingProgramId("");
      setForm({
        name: "", faculty: "", cohort: "", programCost: "", registrationFee: "", monthlyInstallment: "",
        monthlyDueDay: "1", acceptingApplications: false, financialProofRequired: false, retakeAllowed: false,
        softReviewThreshold: "60", paymentMethodLabel: "Bank transfer or in-person", paymentInstructions: "",
        criteria: DEFAULT_SCREENING_CRITERIA,
      });
    }, editingProgramId ? "Programme configuration updated." : "Programme added to the catalogue.");
  };
  const editProgram = (program) => {
    setEditingProgramId(program.id);
    setForm({
      name: program.name || "",
      faculty: program.faculty || "",
      cohort: program.cohort || "",
      programCost: String(program.programCost || ""),
      registrationFee: String(program.registrationFee || ""),
      monthlyInstallment: String(program.monthlyInstallment || ""),
      monthlyDueDay: String(program.monthlyDueDay || 1),
      acceptingApplications: isProgrammeAcceptingApplications(program, websiteCatalogue),
      financialProofRequired: Boolean(program.financialProofRequired),
      retakeAllowed: Boolean(program.retakeAllowed),
      softReviewThreshold: String(program.softReviewThreshold ?? 60),
      paymentMethodLabel: program.paymentMethodLabel || "Bank transfer or in-person",
      paymentInstructions: program.paymentInstructions || "",
      criteria: program.criteria?.length === 5 ? program.criteria : DEFAULT_SCREENING_CRITERIA,
    });
  };
  const setProgrammeAvailability = (program, status) => runAction(() => updateDoc(doc(db, "programs", program.id), {
    availabilityOverride: status,
    updatedAt: serverTimestamp(),
  }), status === "open" ? "Portal availability override set to open." : "Portal availability override set to closed.");
  const filteredPrograms = programs.filter((program) => {
    const availability = getProgrammeAvailability(program, websiteCatalogue);
    const queryValue = search.trim().toLocaleLowerCase();
    const matchesSearch = !queryValue || [
      program.id,
      program.name,
      program.faculty,
      program.cohort,
      availability.status,
      availability.source,
    ].some((value) => String(value || "").toLocaleLowerCase().includes(queryValue));
    return matchesSearch && (availabilityFilter === "all" || availability.status === availabilityFilter);
  });
  const programmeAvailabilityCounts = programs.reduce((counts, program) => {
    const status = getProgrammeAvailability(program, websiteCatalogue).status;
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, {});
  useEffect(() => {
    if (navigationTarget?.kind !== "program" || !navigationTarget.recordId) return;
    window.requestAnimationFrame(() => {
      document.getElementById(`program-row-${navigationTarget.recordId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [navigationTarget?.requestId, navigationTarget?.kind, navigationTarget?.recordId]);

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">PROGRAMME GOVERNANCE</p><h2>Programs & criteria</h2><p>Only open programmes can be attached to a new applicant record. Screening is a staff aid, not an automatic decision.</p></div></div>
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Configured programmes" value={String(programs.length)} icon={BookOpen} tone="green" />
        <StatCard label="Open in admissions" value={String(programmeAvailabilityCounts.open || 0)} icon={CheckCircle2} tone="blue" />
        <StatCard label="Waitlist" value={String(programmeAvailabilityCounts.waitlist || 0)} icon={Activity} tone="gold" />
        <StatCard label="Closed / unavailable" value={String(programmeAvailabilityCounts.closed || 0)} icon={CircleHelp} tone="lavender" />
      </div>
      <section className="panel">
        <div className="table-toolbar"><PanelHeading eyebrow="CURRENT CATALOGUE" title={`Programme availability · ${filteredPrograms.length} of ${programs.length}`} /><div className="inline-actions"><label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search programmes" aria-label="Search programmes" /></label><label className="search-field"><span className="sr-only">Filter by availability</span><select value={availabilityFilter} onChange={(event) => setAvailabilityFilter(event.target.value)}><option value="all">All availability</option><option value="open">Open</option><option value="waitlist">Waitlist</option><option value="closed">Closed</option></select></label></div></div>
        <div className="program-list">{filteredPrograms.map((program) => {
          const durationMonths = getProgramDurationMonths(program);
          const availability = getProgrammeAvailability(program, websiteCatalogue);
          const websiteRecord = getWebsiteProgrammeRecord(program, websiteCatalogue);
          return (
            <div className={`program-row ${navigationTarget?.kind === "program" && navigationTarget.recordId === program.id ? "program-row-focused" : ""}`} id={`program-row-${program.id}`} key={program.id}>
              <div>
                <strong>{program.name}</strong>
                <span>{program.faculty} · {program.cohort || "Cohort not set"} · {formatMoney(program.programCost)} · {durationMonths ? `${durationMonths} months` : "Duration to be confirmed"}</span>
                <small>{program.criteria?.length || 5} pre-review criteria · {program.financialProofRequired ? "Proof may be required" : "No default proof requirement"} · {program.retakeAllowed ? "Retake available" : "No retake by default"} · {websiteRecord ? `Website: ${humanize(websiteRecord.status)}${websiteRecord.closesAt ? ` · closes ${formatDate(websiteRecord.closesAt)}` : ""}` : "No direct website catalogue match"}</small>
              </div>
              <div className="inline-actions">
                <button type="button" className="button button-outline" onClick={() => editProgram(program)}>Edit</button>
                <span className={`status-pill ${availability.status === "open" ? "status-approved" : "status-neutral"}`}>{humanize(availability.status)} · {availability.source}</span>
                <button type="button" className="button button-outline" onClick={() => setProgrammeAvailability(program, "open")}>Override open</button>
                <button type="button" className="button button-outline" onClick={() => setProgrammeAvailability(program, "closed")}>Override closed</button>
                {program.availabilityOverride && <button type="button" className="text-button" onClick={() => runAction(async () => {
                  await updateDoc(doc(db, "programs", program.id), { availabilityOverride: null, updatedAt: serverTimestamp() });
                }, "Website catalogue availability restored.")}>Use website status</button>}
              </div>
            </div>
          );
        })}
          {!programs.length && <p className="muted">Add programmes below. No programme is assumed to be open by default.</p>}
          {programs.length > 0 && !filteredPrograms.length && <p className="muted">No programmes match these filters.</p>}</div>
      </section>
      <section className="panel">
        <PanelHeading eyebrow="CONFIGURE" title={editingProgramId ? "Edit programme and criteria" : "Add a programme"} />
        <form className="form-grid" onSubmit={createProgram}>
          <label>Programme name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Faculty / pathway<input required value={form.faculty} onChange={(event) => setForm({ ...form, faculty: event.target.value })} /></label>
          <label>Cohort / intake label<input maxLength="80" value={form.cohort} onChange={(event) => setForm({ ...form, cohort: event.target.value })} placeholder="e.g. 2026 Intake 2" /></label>
          <label>Programme tuition (ZAR)<input required type="number" min="0" step="0.01" value={form.programCost} onChange={(event) => setForm({ ...form, programCost: event.target.value })} /></label>
          <label>Registration fee (ZAR)<input type="number" min="0" step="0.01" value={form.registrationFee} onChange={(event) => setForm({ ...form, registrationFee: event.target.value })} /></label>
          <label>Monthly instalment (ZAR)<input type="number" min="0" step="0.01" value={form.monthlyInstallment} onChange={(event) => setForm({ ...form, monthlyInstallment: event.target.value })} /></label>
          <p className="full-span field-note">
            Estimated programme duration: {formDurationMonths ? `${formDurationMonths} months` : "enter tuition and a monthly instalment to calculate"}.
            {formDurationMonths ? " Based on the monthly instalments plus one final month." : ""}
          </p>
          <label>Monthly due day<input type="number" min="1" max="28" value={form.monthlyDueDay} onChange={(event) => setForm({ ...form, monthlyDueDay: event.target.value })} /></label>
          <label>Soft-review threshold<input type="number" min="0" max="100" required value={form.softReviewThreshold} onChange={(event) => setForm({ ...form, softReviewThreshold: event.target.value })} /></label>
          <label>Payment method label<input value={form.paymentMethodLabel} onChange={(event) => setForm({ ...form, paymentMethodLabel: event.target.value })} /></label>
          <label className="checkbox-label"><input type="checkbox" checked={form.financialProofRequired} onChange={(event) => setForm({ ...form, financialProofRequired: event.target.checked })} /> Financial proof may be required</label>
          <label className="checkbox-label"><input type="checkbox" checked={form.retakeAllowed} onChange={(event) => setForm({ ...form, retakeAllowed: event.target.checked })} /> Allow an assessment retake</label>
          <label className="full-span">Payment instructions<textarea rows="3" maxLength={1000} value={form.paymentInstructions} onChange={(event) => setForm({ ...form, paymentInstructions: event.target.value })} placeholder="Add verified institute payment instructions. Do not use personal account details." /></label>
          <div className="full-span criteria-editor">
            <div><h4>Pre-review criteria</h4><p>Exactly five weighted aspects; the weights must total 100%.</p></div>
            {form.criteria.map((criterion, index) => <div className="criterion-edit-row" key={criterion.id}><input aria-label={`Criterion ${index + 1}`} required value={criterion.label} onChange={(event) => updateCriterion(index, "label", event.target.value)} /><input aria-label={`Weight ${index + 1}`} type="number" min="0" max="100" required value={criterion.weight} onChange={(event) => updateCriterion(index, "weight", event.target.value)} /><span>%</span></div>)}
            <strong>Total weighting: {form.criteria.reduce((sum, item) => sum + Number(item.weight || 0), 0)}%</strong>
          </div>
          <div className="full-span"><button type="submit" className="button button-primary">{editingProgramId ? "Update programme" : "Save programme and criteria"} <Check size={17} /></button>{editingProgramId && <button type="button" className="text-button" onClick={() => { setEditingProgramId(""); setForm({ name: "", faculty: "", cohort: "", programCost: "", registrationFee: "", monthlyInstallment: "", monthlyDueDay: "1", acceptingApplications: false, financialProofRequired: false, retakeAllowed: false, softReviewThreshold: "60", paymentMethodLabel: "Bank transfer or in-person", paymentInstructions: "", criteria: DEFAULT_SCREENING_CRITERIA }); }}>Cancel editing</button>}</div>
        </form>
      </section>
    </div>
  );
}

function AdminStageJourney({ application, activeStage, stageReviewRecords, onSelectStage }) {
  const activeIndex = STAGE_ORDER.indexOf(activeStage);
  const stagePosition = Math.max(0, activeIndex) + 1;
  const stagePercent = Math.round((stagePosition / STAGE_ORDER.length) * 100);
  const stageCopy = {
    screening: {
      icon: Search,
      heading: "Start with the applicant's submitted record",
      description: "Review the evidence, score the five configured criteria and choose the right grade-band assessment. The score guides review; it does not make an admission decision.",
    },
    affordability: {
      icon: HandCoins,
      heading: "Review the learner's fee plan",
      description: "Check the declaration and any required proof, then record the review and open assessment booking when the evidence is complete.",
    },
    assessment: {
      icon: CalendarDays,
      heading: "Coordinate the entrance assessment",
      description: "Confirm appointments and review submitted attempts. Publish the result only after the authorized assessment review is finalized.",
    },
    review: {
      icon: ClipboardList,
      heading: "Complete the application review",
      description: "Record the evidence checks and written assessment. Approved cases move to separate programme eligibility and offer decisions.",
    },
    offer: {
      icon: FileText,
      heading: "Prepare this programme's decision",
      description: "Confirm academic eligibility, resolve the linked aid request and review the fee terms. Each programme choice receives its own outcome.",
    },
    enrolled: {
      icon: GraduationCap,
      heading: "Complete the registration handoff",
      description: "The accepted offer is ready for registration. Record the handoff and share any required registration or orientation instructions.",
    },
  }[activeStage];
  const StageIcon = stageCopy.icon;

  return (
    <nav className="admin-stage-journey" aria-label="Application stage history">
      <div className="admin-stage-focus">
        <span className="admin-stage-focus-icon"><StageIcon size={25} /></span>
        <div className="admin-stage-focus-copy">
          <span className="eyebrow">CURRENT STAGE · {APPLICATION_STAGE_LABELS[activeStage]}</span>
          <strong>{stageCopy.heading}</strong>
          <p>{stageCopy.description}</p>
        </div>
        <button type="button" className="button button-outline" onClick={() => onSelectStage(activeStage)}>
          Open stage actions <ArrowRight size={15} />
        </button>
      </div>
      <div className="admin-stage-journey-heading">
        <div>
          <span className="eyebrow">APPLICATION JOURNEY</span>
          <strong>Completed steps remain available as review history</strong>
        </div>
        <div className="admin-stage-progress-summary">
          <span>Stage {stagePosition} of {STAGE_ORDER.length}</span>
          <div
            className="admin-stage-progress-track"
            role="progressbar"
            aria-label={`Application journey stage ${stagePosition} of ${STAGE_ORDER.length}`}
            aria-valuemin={1}
            aria-valuemax={STAGE_ORDER.length}
            aria-valuenow={stagePosition}
          >
            <span style={{ width: `${stagePercent}%` }} />
          </div>
          <span className="admin-stage-reference">{application.reference || application.id}</span>
        </div>
      </div>
      <ol>
        {STAGE_ORDER.map((stage, index) => {
          const current = stage === activeStage;
          const completed = index < activeIndex;
          const hasReview = stageReviewRecords.some((review) => review.stageId === stage);
          const available = current || (completed && hasReview);
          return (
            <li key={stage} className={current ? "current" : completed ? "complete" : "upcoming"}>
              <button
                type="button"
                onClick={() => onSelectStage(stage)}
                disabled={!available}
                aria-current={current ? "step" : undefined}
                title={current ? "View the current stage actions" : completed && hasReview ? "Open the read-only stage review" : "This step is not available yet"}
              >
                <span className="admin-stage-journey-marker">
                  {completed ? <Check size={17} /> : index + 1}
                </span>
                <span className="admin-stage-journey-label">
                  <strong>{APPLICATION_STAGE_LABELS[stage]}</strong>
                  <small>{current ? "Current work" : completed ? "Review history" : "Not open yet"}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function AdminApplicationProgress({ applications, programs, websiteCatalogue, offerTermsTemplate, selectedApplicationId, setSelectedApplicationId, navigationTarget, onOpenAssessmentSettings, aidRequests, user, runAction, downloadPrivateFile }) {
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [invitationFeedback, setInvitationFeedback] = useState({ applicationId: "", message: "" });
  const [ticketBusy, setTicketBusy] = useState(false);
  const [programFilter, setProgramFilter] = useState(() => (
    applications.find((item) => item.id === navigationTarget?.applicationId)?.programId || "all"
  ));
  const [stageFilter, setStageFilter] = useState(() => navigationTarget?.stageId || "screening");
  const [stageViewMode, setStageViewMode] = useState("pending");
  const [scoreDraft, setScoreDraft] = useState({ applicationId: "", values: {} });
  const [assessmentBandDraft, setAssessmentBandDraft] = useState({ applicationId: "", value: "" });
  const [assessmentFormDraft, setAssessmentFormDraft] = useState({ applicationId: "", values: {} });
  const [offerFormDraft, setOfferFormDraft] = useState({ applicationId: "", values: {} });
  const [offerSubjectDraft, setOfferSubjectDraft] = useState({ applicationId: "", values: [] });
  const [offerAidDraft, setOfferAidDraft] = useState({ applicationId: "", values: {} });
  const [offerPreviewDraft, setOfferPreviewDraft] = useState({
    applicationId: "",
    open: false,
    approved: false,
    approvedSnapshot: "",
  });
  const [offerEmailBusy, setOfferEmailBusy] = useState(false);
  const [decisionDraft, setDecisionDraft] = useState({ applicationId: "", stageId: "", internalNote: "", applicantFeedback: "" });
  const [fundingBusy, setFundingBusy] = useState(false);
  const [stageReviewBusy, setStageReviewBusy] = useState(false);
  const [bundleReconcileBusy, setBundleReconcileBusy] = useState(false);
  const [bundleReconcileFeedback, setBundleReconcileFeedback] = useState({ applicationId: "", message: "" });
  const [programmeLinkBusy, setProgrammeLinkBusy] = useState(false);
  const [awardDraft, setAwardDraft] = useState({ applicationId: "", values: {} });
  const [programmeLinkDraft, setProgrammeLinkDraft] = useState({ applicationId: "", programId: "" });
  const stageReviewHistoryState = useLiveStageReviewHistory(stageFilter);
  const stageReviewHistory = stageReviewHistoryState.items;
  const programmeOptions = useMemo(
    () => [...programs].sort((left, right) => String(left.name || "").localeCompare(String(right.name || ""))),
    [programs],
  );
  const programmeCaseCounts = useMemo(
    () => Object.fromEntries(programs.map((item) => [
      item.id,
      bundleApplicationCases(
        filterApplicationQueue(applications, programs, item.id, "all"),
        applications,
      ).length,
    ])),
    [applications, programs],
  );
  const programmeApplications = useMemo(
    () => bundleApplicationCases(
      filterApplicationQueue(applications, programs, programFilter, "all"),
      applications,
    ),
    [applications, programs, programFilter],
  );
  const queueApplications = useMemo(
    () => {
      if (stageViewMode === "reviewed" && stageFilter !== "all") {
        const reviewedIds = new Set(stageReviewHistory.map((review) => review.applicationId));
        return sortApplicationQueue(bundleApplicationCases(
          filterApplicationQueue(applications, programs, programFilter, "all")
            .filter((application) => reviewedIds.has(application.id)),
          applications,
        ));
      }
      return sortApplicationQueue(bundleApplicationCases(
        filterApplicationQueue(applications, programs, programFilter, stageFilter),
        applications,
      ));
    },
    [applications, programs, programFilter, stageFilter, stageViewMode, stageReviewHistory],
  );
  const stageCounts = useMemo(() => countApplicationQueueStages(programmeApplications), [programmeApplications]);
  const hasUnassignedApplications = applications.some((application) => isUnassignedApplication(application, programs));
  const selectedApplication = queueApplications.find((item) => item.id === selectedApplicationId)
    || queueApplications[0]
    || null;
  const navigationApplication = navigationTarget?.requestId
    ? queueApplications.find((item) => item.id === navigationTarget.applicationId) || null
    : null;
  const assessmentForm = assessmentFormDraft.applicationId === selectedApplication?.id
    ? assessmentFormDraft.values
    : { date: "", time: "", venue: "" };
  const setAssessmentForm = (values) => setAssessmentFormDraft({
    applicationId: selectedApplication?.id || "",
    values,
  });
  const offerForm = offerFormDraft.applicationId === selectedApplication?.id
    ? offerFormDraft.values
    : {
      validUntil: "",
      terms: offerTermsTemplate || DEFAULT_OFFER_TERMS,
      decision: selectedApplication?.offerDecision || "selected",
    };
  const setOfferForm = (values) => {
    setOfferFormDraft({
      applicationId: selectedApplication?.id || "",
      values,
    });
    setOfferPreviewDraft({
      applicationId: selectedApplication?.id || "",
      open: false,
      approved: false,
      approvedSnapshot: "",
    });
  };
  const historicalReview = stageViewMode === "reviewed"
    ? stageReviewHistory.find((review) => review.applicationId === selectedApplication?.id) || null
    : null;
  const activeStage = selectedApplication?.workflowStage || "screening";
  const linkedProgrammeChoices = getLinkedProgrammeChoices(selectedApplication, applications);
  const openAdminJourneyStage = (stage) => {
    if (stage === activeStage) {
      requestAnimationFrame(() => document.getElementById("admin-current-stage-workspace")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      }));
      return;
    }
    setSelectedApplicationId(selectedApplication?.id || "");
    setStageFilter(stage);
    setStageViewMode("reviewed");
  };
  const bundleStageMismatch = linkedProgrammeChoices.some((application) => application.workflowStage !== activeStage);
  const bundleReconcileCandidates = linkedProgrammeChoices.filter((application) => application.workflowStage !== "review");
  const canReconcileBundleProgress = activeStage === "review"
    && bundleReconcileCandidates.length > 0
    && bundleReconcileCandidates.every((application) => (
      STAGE_ORDER.includes(application.workflowStage)
      && STAGE_ORDER.indexOf(application.workflowStage) < STAGE_ORDER.indexOf("review")
    ));
  const assessment = useLiveDoc("applications", selectedApplication?.id, "participant", "assessment");
  useEffect(() => {
    const nextApplicationId = navigationApplication?.id || selectedApplication?.id || "";
    if (selectedApplicationId !== nextApplicationId) setSelectedApplicationId(nextApplicationId);
  }, [navigationApplication?.id, selectedApplication?.id, selectedApplicationId, setSelectedApplicationId]);
  const invitationError = invitationFeedback.applicationId === selectedApplication?.id
    ? invitationFeedback.message
    : "";
  const setInvitationError = (message) => setInvitationFeedback({
    applicationId: selectedApplication?.id || "",
    message,
  });
  const scores = scoreDraft.applicationId === selectedApplication?.id
    ? scoreDraft.values
    : selectedApplication?.screeningScores || {};
  const assessmentBand = assessmentBandDraft.applicationId === selectedApplication?.id
    ? assessmentBandDraft.value
    : selectedApplication?.assessmentDefinitionId || "";
  const program = getProgrammeForApplication(selectedApplication, programs);
  const programmeLinkId = programmeLinkDraft.applicationId === selectedApplication?.id
    ? programmeLinkDraft.programId
    : "";
  const criteria = program?.criteria?.length === 5 ? program.criteria : DEFAULT_SCREENING_CRITERIA;
  const assessmentReview = useLiveDoc("applications", selectedApplication?.id, "assessmentReview", "grade");
  const stageReviewRecords = useLiveCollection("applications", selectedApplication?.id, "stageReviews");
  const stageReviewsForCurrentStage = stageReviewRecords
    .filter((review) => review.stageId === activeStage)
    .sort((left, right) => timestampMillis(right.createdAt) - timestampMillis(left.createdAt));
  const latestStageReview = stageReviewsForCurrentStage[0] || null;
  const applicationReviewRecord = stageReviewRecords
    .filter((review) => review.stageId === "review")
    .sort((left, right) => timestampMillis(right.createdAt) - timestampMillis(left.createdAt))[0] || null;
  const applicationReviewApproved = applicationReviewRecord?.decision === "approved";
  const decisionDraftIsCurrent = decisionDraft.applicationId === selectedApplication?.id
    && decisionDraft.stageId === activeStage;
  const internalNote = decisionDraftIsCurrent
    ? decisionDraft.internalNote
    : latestStageReview?.internalNote || "";
  const applicantFeedback = decisionDraftIsCurrent
    ? decisionDraft.applicantFeedback
    : latestStageReview?.applicantFeedback || "";
  const updateDecisionDraft = (field, value) => setDecisionDraft((current) => ({
    applicationId: selectedApplication?.id || "",
    stageId: activeStage,
    internalNote: current.applicationId === selectedApplication?.id && current.stageId === activeStage
      ? current.internalNote
      : latestStageReview?.internalNote || "",
    applicantFeedback: current.applicationId === selectedApplication?.id && current.stageId === activeStage
      ? current.applicantFeedback
      : latestStageReview?.applicantFeedback || "",
    [field]: value,
  }));
  const clearDecisionDraft = () => setDecisionDraft({
    applicationId: selectedApplication?.id || "",
    stageId: activeStage,
    internalNote: "",
    applicantFeedback: "",
  });
  const isHistoricalView = stageViewMode === "reviewed";
  const finance = useLiveDoc("applications", selectedApplication?.id, "participant", "affordability");
  const offer = useLiveDoc("applications", selectedApplication?.id, "participant", "offer");
  const groupApplicationIds = new Set([
    selectedApplication?.id,
    ...linkedProgrammeChoices.map((application) => application.id),
  ].filter(Boolean));
  const linkedAidRequests = aidRequests
    .filter((request) => groupApplicationIds.has(request.applicationId))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const selectedApplicationAidRequests = linkedAidRequests
    .filter((request) => request.applicationId === selectedApplication?.id);
  const offerAidValues = offerAidDraft.applicationId === selectedApplication?.id
    ? offerAidDraft.values
    : {};
  const hasFundingInterest = Boolean(
    selectedApplication?.financialAidRequested
    || linkedProgrammeChoices.some((application) => application.financialAidRequested)
    || linkedAidRequests.length,
  );
  const fundingReady = hasFundingInterest
    && finance?.status === "submitted"
    && (!(selectedApplication?.financialProofRequired ?? program?.financialProofRequired) || Boolean(finance.proofPath));
  const reviewComplete = criteria.every((criterion) => (
    typeof scores[criterion.id] === "number" && Number.isFinite(scores[criterion.id])
  ));
  const currentScore = reviewComplete ? calculateScreeningScore(criteria, scores) : null;
  const reviewSaved = reviewComplete
    && selectedApplication?.screeningScore === currentScore
    && criteria.every((criterion) => selectedApplication?.screeningScores?.[criterion.id] === scores[criterion.id]);
  const assessmentAssigned = ASSESSMENT_BANDS.some((band) => band.id === selectedApplication?.assessmentDefinitionId)
    && assessmentBand === selectedApplication?.assessmentDefinitionId;
  const applicantEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(selectedApplication?.applicantEmail || "").trim());
  const invitationAlreadySent = selectedApplication?.invitationStatus === "sent";
  const invitationResendStage = ["screening", "affordability"].includes(selectedApplication?.workflowStage);
  const canResendInvitation = invitationAlreadySent
    && invitationResendStage
    && !selectedApplication?.applicantUid;
  const stageReviewApproved = latestStageReview?.decision === "approved";
  const invitationReady = reviewSaved && assessmentAssigned && applicantEmailValid && stageReviewApproved;
  const softReviewThreshold = Number(program?.softReviewThreshold ?? 60);
  const recommendation = reviewComplete
    ? currentScore >= softReviewThreshold
      ? "At or above the configured continuation indicator"
      : "Below the configured indicator — consider closer review"
    : "Complete all five ratings to calculate";
  const proofRequired = selectedApplication?.financialProofRequired ?? program?.financialProofRequired;
  const affordabilitySubmitted = finance?.status === "submitted";
  const affordabilityReady = affordabilitySubmitted && (!proofRequired || Boolean(finance.proofPath)) && stageReviewApproved;
  const assessmentFinal = assessmentReview?.reviewStatus === "final";
  const assessmentPassed = assessmentFinal && assessmentReview.result === "pass";
  const requestedMajorSubjects = offerSubjectDraft.applicationId === selectedApplication?.id
    ? offerSubjectDraft.values
    : [];
  const schoolSubjectSelection = getSchoolSubjectSelection(
    selectedApplication?.sourceFields || {},
    requestedMajorSubjects,
  );
  const setSelectedMajorSubjects = (values) => setOfferSubjectDraft({
    applicationId: selectedApplication?.id || "",
    values,
  });
  const offerEligibilitySummary = getOfferEligibilitySummary(
    selectedApplication,
    assessmentReview,
    program,
    websiteCatalogue,
    schoolSubjectSelection.selectedMajorSubjects,
  );
  const offerEligibilityDisplay = getOfferEligibilityDisplaySummary(
    offerEligibilitySummary,
    program,
    websiteCatalogue,
    selectedApplication,
  );
  const offerAidPlan = prepareOfferAidDecisions(selectedApplicationAidRequests, offerAidValues, program || {});
  const offerFinancialPreview = program ? calculateOfferFinancials(program, offerAidPlan.requests) : null;
  const offerAidSummary = summarizeAppliedAid(offerFinancialPreview || {});
  const offerAidDecisionSnapshot = offerAidPlan.requests.map((request) => ({
    id: request.id,
    decision: request.decision || "",
    status: request.status,
    approvedAmount: Number(request.approvedAmount) || 0,
    awardType: request.awardType || "tuition-once-off",
    approvedMonths: request.approvedMonths || null,
  }));
  const offerPaymentDetails = program ? getOfferPaymentDetails(program) : null;
  const offerPreviewRecord = offerFinancialPreview
    ? {
      ...offerForm,
      ...offerFinancialPreview,
      ...offerPaymentDetails,
      aidSummary: offerAidSummary,
      aidDecisions: offerAidDecisionSnapshot,
      eligibilitySummary: offerEligibilitySummary,
      status: "draft",
    }
    : null;
  const offerPreviewSignature = JSON.stringify({
    offer: offerPreviewRecord,
    application: selectedApplication && {
      id: selectedApplication.id,
      reference: selectedApplication.reference,
      applicantName: selectedApplication.applicantName,
      applicantEmail: selectedApplication.applicantEmail,
      programName: selectedApplication.programName,
      faculty: selectedApplication.faculty,
    },
    program: program && {
      name: program.name,
      faculty: program.faculty,
      cohort: program.cohort,
    },
  });
  const offerPreviewOpen = offerPreviewDraft.applicationId === selectedApplication?.id
    && offerPreviewDraft.open;
  const offerPreviewApproved = offerPreviewDraft.applicationId === selectedApplication?.id
    && offerPreviewDraft.approved
    && offerPreviewDraft.approvedSnapshot === offerPreviewSignature;
  const setOfferPreviewOpen = (open) => setOfferPreviewDraft({
    applicationId: selectedApplication?.id || "",
    open,
    approved: false,
    approvedSnapshot: "",
  });
  const setOfferPreviewApproved = () => setOfferPreviewDraft({
    applicationId: selectedApplication?.id || "",
    open: true,
    approved: true,
    approvedSnapshot: offerPreviewSignature,
  });
  const updateOfferAidDraft = (requestId, field, value) => {
    const currentValues = offerAidDraft.applicationId === selectedApplication?.id
      ? offerAidDraft.values
      : Object.fromEntries(selectedApplicationAidRequests.map((request) => [
        request.id,
        getOfferAidAwardDraft(request),
      ]));
    setOfferAidDraft({
      applicationId: selectedApplication?.id || "",
      values: {
        ...currentValues,
        [requestId]: {
          ...(currentValues[requestId]
            || getOfferAidAwardDraft(selectedApplicationAidRequests.find((request) => request.id === requestId) || {})),
          [field]: value,
        },
      },
    });
    setOfferPreviewDraft({
      applicationId: selectedApplication?.id || "",
      open: false,
      approved: false,
      approvedSnapshot: "",
    });
  };
  const openOfferPreview = () => {
    if (Date.parse(`${offerForm.validUntil}T23:59:59.999Z`) <= Date.now()) {
      window.alert("Choose a valid-through date later than today before previewing the offer.");
      return;
    }
    setOfferPreviewOpen(true);
  };
  const assessmentFailureDeclineReady = activeStage === "assessment"
    && assessmentFinal
    && assessmentReview.result === "fail"
    && assessment?.status === "completed"
    && !program?.retakeAllowed;
  const canRecordUnsuccessful = (activeStage === "screening" || assessmentFailureDeclineReady || (activeStage === "review" && assessmentPassed))
    && latestStageReview?.decision === "rejected";
  const assessmentBookingPending = activeStage === "assessment"
    && (!assessment
      || assessment.status === "requested"
      || (assessment.status === "retake-available" && assessment.retakeRequested));
  const assessmentOwnedByCase = !assessment?.sharedAssessmentApplicationId
    || assessment.sharedAssessmentApplicationId === selectedApplication?.id;
  const canApproveAffordability = activeStage === "affordability" && affordabilityReady;
  const offerDecisionReady = activeStage === "offer"
    && applicationReviewApproved
    && !isHistoricalView
    && offer?.status !== "presented"
    && offer?.accepted !== true
    && offer?.declined !== true;
  const offerOutcomeReady = offerDecisionReady
    && Boolean(internalNote.trim() && applicantFeedback.trim());
  const offerPreparationAllowed = offerDecisionReady
    && assessmentPassed
    && Boolean(program)
    && offerForm.decision === "selected"
    && offerEligibilitySummary.requirementAvailable
    && offerEligibilitySummary.requirementMet
    && offerEligibilitySummary.compositeScore != null
    && offerAidPlan.errors.length === 0;
  const offerPreparationGaps = getOfferPreparationGaps({
    reviewApproved: applicationReviewApproved,
    assessmentPassed,
    programAvailable: Boolean(program),
    eligibility: offerEligibilitySummary,
    schoolSubjects: schoolSubjectSelection,
    aidDecisionErrors: offerAidPlan.errors,
  });
  const offerCanPreview = offerPreparationAllowed
    && /^\d{4}-\d{2}-\d{2}$/.test(offerForm.validUntil)
    && offerForm.terms.trim().length >= 30
    && offerForm.terms.length <= 4000;
  const offerReadyToIssue = offerCanPreview
    && offerPreviewApproved
    && offerPreviewOpen;

  const linkApplicationProgramme = (event) => {
    event.preventDefault();
    const linkedProgram = programs.find((item) => item.id === programmeLinkId);
    if (!selectedApplication || !linkedProgram) {
      window.alert("Select a configured programme before linking this application.");
      return;
    }

    setProgrammeLinkBusy(true);
    return runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const programRef = doc(db, "programs", linkedProgram.id);
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      await runTransaction(db, async (transaction) => {
        const [applicationSnapshot, programSnapshot] = await Promise.all([
          transaction.get(applicationRef),
          transaction.get(programRef),
        ]);
        if (!applicationSnapshot.exists() || applicationSnapshot.data().workflowStage !== "affordability") {
          throw new Error("This case has moved from affordability. Refresh it before linking a programme.");
        }
        if (!programSnapshot.exists()) {
          throw new Error("The selected programme configuration is no longer available. Refresh and try again.");
        }
        const currentApplication = applicationSnapshot.data();
        const currentProgram = programSnapshot.data();
        if (getProgrammeForApplication(currentApplication, programs)) {
          throw new Error("This application is already linked to a configured programme. Refresh the case before continuing.");
        }

        transaction.update(applicationRef, {
          programId: linkedProgram.id,
          programName: currentProgram.name,
          faculty: currentProgram.faculty,
          cohort: currentProgram.cohort || "",
          updatedAt: serverTimestamp(),
        });
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: String(user.displayName || user.email || "Admissions administrator").slice(0, 120),
          action: "programme-linked",
          summary: `Linked this application to the configured ${currentProgram.name} programme record`,
          createdAt: serverTimestamp(),
        });
      });
      setProgrammeLinkDraft({ applicationId: "", programId: "" });
    }, "Application linked to the configured programme and pricing record.")
      .finally(() => setProgrammeLinkBusy(false));
  };

  const saveStageReview = (decision, draft, notes) => {
    if (!selectedApplication || !STAGE_REVIEW_METRICS[activeStage]) return;
    const note = String(notes?.internalNote || "").trim();
    const feedback = String(notes?.applicantFeedback || "").trim();
    const metricIds = STAGE_REVIEW_METRICS[activeStage].map(([id]) => id);
    const answersComplete = metricIds.every((id) => ["yes", "no", "na"].includes(draft.answers[id]));
    const ratingsComplete = metricIds.every((id) => Number.isInteger(draft.ratings[id]) && draft.ratings[id] >= 0 && draft.ratings[id] <= 5);
    const evaluation = String(draft.evaluation || "").trim();
    const score = metricIds.reduce((total, id) => total + draft.ratings[id], 0) / metricIds.length;
    if (!answersComplete || !ratingsComplete || evaluation.length < 40 || !note || !feedback) {
      window.alert("Complete every compliance check, every 0–5 rating, a written evaluation, an internal rationale, and applicant feedback before saving this review.");
      return;
    }
    if (decision === "approved" && (Object.values(draft.answers).some((answer) => answer === "no") || score < 3)) {
      window.alert("This stage cannot be approved while a compliance check is marked No or the average rating is below 3/5. Record a rejection/return or resolve the gaps first.");
      return;
    }
    const programId = typeof program?.id === "string" ? program.id.trim() : "";
    if (activeStage === "affordability" && !programId) {
      window.alert("This application has no priced programme link. Use Programme reconciliation to link its exact configured record, or add the programme and its pricing in Programs & criteria first.");
      return;
    }
    if (activeStage === "affordability" && finance?.status !== "submitted") {
      window.alert("The applicant's affordability declaration must be submitted before review.");
      return;
    }
    if (activeStage === "affordability"
      && (selectedApplication.financialProofRequired ?? program?.financialProofRequired)
      && !finance?.proofPath) {
      window.alert("The required financial proof must be received before an affordability determination can be saved.");
      return;
    }
    const awardValues = awardDraft.applicationId === selectedApplication.id
      ? awardDraft.values
      : Object.fromEntries(linkedAidRequests.map((request) => [request.id, getAidAwardDraft(request)]));
    setStageReviewBusy(true);
    return runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const programRef = programId ? doc(db, "programs", programId) : null;
      const aidRequestRefs = activeStage === "affordability"
        ? (await getDocs(query(
          collection(db, "financialAidRequests"),
          where("applicationId", "in", [...groupApplicationIds]),
        ))).docs.map((item) => doc(db, "financialAidRequests", item.id))
        : [];
      const stageReviewRef = doc(collection(db, "applications", selectedApplication.id, "stageReviews"));
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const adminNoteRef = doc(collection(db, "applications", selectedApplication.id, "adminNotes"));
      const feedbackTimelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const linkedReviewRecords = activeStage === "review" && decision === "approved"
        ? linkedProgrammeChoices
          .filter((application) => application.workflowStage !== "offer"
            && !["unsuccessful", "forfeited", "declined"].includes(application.workflowStage))
          .map((application) => ({
            application,
            ref: doc(db, "applications", application.id),
            reviewRef: doc(collection(db, "applications", application.id, "stageReviews")),
            timelineRef: doc(collection(db, "applications", application.id, "timeline")),
          }))
        : [];
      await runTransaction(db, async (transaction) => {
        const applicationSnapshot = await transaction.get(applicationRef);
        const linkedSnapshots = await Promise.all(linkedReviewRecords.map(({ ref }) => transaction.get(ref)));
        if (!applicationSnapshot.exists() || applicationSnapshot.data().workflowStage !== activeStage) {
          throw new Error("This case has moved to another stage. Refresh the case before saving a review.");
        }
        linkedSnapshots.forEach((snapshot) => {
          const sibling = snapshot.exists() ? snapshot.data() : null;
          if (!sibling
            || sibling.workflowStage !== "review"
            || sibling.applicationGroupId !== selectedApplication.applicationGroupId
            || !Array.isArray(sibling.relatedApplicationIds)
            || !sibling.relatedApplicationIds.includes(selectedApplication.id)) {
            throw new Error("A linked programme choice is not at application review. Refresh and reconcile the bundled case before issuing separate offers.");
          }
        });
        let reviewRequests = [];
        let programmeTuition = 0;
        let programmeRegistrationFee = 0;
        let configuredMonthlyInstallment = 0;
        if (activeStage === "affordability") {
          if (!programRef) {
            throw new Error("The programme record is unavailable. Re-link this application to a configured programme before reviewing affordability.");
          }
          const [aidSnapshots, programmeSnapshot, financeSnapshot] = await Promise.all([
            Promise.all(aidRequestRefs.map((ref) => transaction.get(ref))),
            transaction.get(programRef),
            transaction.get(doc(db, "applications", selectedApplication.id, "participant", "affordability")),
          ]);
          if (!programmeSnapshot.exists()) throw new Error("The programme pricing record is unavailable.");
          if (!financeSnapshot.exists() || financeSnapshot.data().status !== "submitted") {
            throw new Error("The applicant's affordability declaration is not submitted.");
          }
          const currentApplication = applicationSnapshot.data();
          const currentProgram = programmeSnapshot.data();
          if (currentApplication.programId !== programId || currentApplication.programName !== currentProgram.name) {
            transaction.update(applicationRef, {
              programId,
              programName: currentProgram.name,
              ...(currentProgram.faculty ? { faculty: currentProgram.faculty } : {}),
              updatedAt: serverTimestamp(),
            });
          }
          if ((currentApplication.financialProofRequired ?? currentProgram.financialProofRequired)
            && !financeSnapshot.data().proofPath) {
            throw new Error("Required affordability proof is not available on the applicant record.");
          }
          programmeTuition = Math.max(0, Number(programmeSnapshot.data().programCost) || 0);
          programmeRegistrationFee = Math.max(0, Number(programmeSnapshot.data().registrationFee) || 0);
          configuredMonthlyInstallment = Math.max(0, Number(programmeSnapshot.data().monthlyInstallment) || 0);
          if (aidSnapshots.some((item) => !item.exists())) {
            throw new Error("A financial-aid request changed during review. Refresh the application and retry.");
          }
          reviewRequests = aidSnapshots.map((item) => ({
            ...item.data(),
            id: item.id,
            ref: item.ref,
          }));
        }
        if (reviewRequests.some((request) => typeof request.ref?.path !== "string")) {
          throw new Error("A linked financial-aid request is missing its record reference. Refresh the application and retry.");
        }
        const awardDecisions = reviewRequests.map((request) => {
          const requestedAmount = Math.round((Number(request.requestedAmount) || 0) * 100);
          const value = awardValues[request.id] ?? getAidAwardDraft(request);
          const awardType = FINANCIAL_AID_TYPES.some((item) => item.id === value.type)
            ? value.type
            : "tuition-once-off";
          const amount = decision === "approved"
            ? Math.round((Number(value.amount) || 0) * 100)
            : 0;
          if (amount < 0 || amount > requestedAmount) {
            throw new Error(`The award for ${formatMoney(request.requestedAmount)} must be between zero and the amount requested.`);
          }
          const months = awardType === "monthly-tuition-support"
            ? Math.floor(Number(value.months) || 0)
            : null;
          if (amount > 0 && awardType === "monthly-tuition-support" && (months < 1 || months > 36)) {
            throw new Error("Monthly tuition support must cover between 1 and 36 months.");
          }
          return {
            ...request,
            requestedCents: requestedAmount,
            approvedCents: amount,
            awardType,
            approvedMonths: amount > 0 && awardType === "monthly-tuition-support" ? months : null,
            status: amount === 0 ? "declined" : amount === requestedAmount ? "approved" : "partially-approved",
          };
        });
        const totalRequestedCents = awardDecisions.reduce((sum, item) => sum + item.requestedCents, 0);
        const totalAwardCents = awardDecisions.reduce((sum, item) => sum + item.approvedCents, 0);
        const tuitionAwardCents = awardDecisions
          .filter((item) => item.awardType !== "registration-waiver")
          .reduce((sum, item) => sum + item.approvedCents, 0);
        const registrationAwardCents = awardDecisions
          .filter((item) => item.awardType === "registration-waiver")
          .reduce((sum, item) => sum + item.approvedCents, 0);
        if (awardDecisions.some((item) => item.approvedCents > 0 && item.awardType === "monthly-tuition-support")
          && configuredMonthlyInstallment <= 0) {
          throw new Error("Set a positive catalogue monthly instalment before approving monthly tuition support.");
        }
        if (tuitionAwardCents > Math.round(programmeTuition * 100)) {
          throw new Error("Combined awards cannot exceed the programme tuition. Reduce the award amounts and retry.");
        }
        if (registrationAwardCents > Math.round(programmeRegistrationFee * 100)) {
          throw new Error("Registration support cannot exceed the programme registration fee.");
        }
        const fundingAwardDecision = !reviewRequests.length
          ? "not-requested"
          : totalAwardCents === 0
            ? "no-award"
            : totalAwardCents >= totalRequestedCents ? "full" : "partial";
        const reviewRecord = {
          applicationId: selectedApplication.id,
          stageId: activeStage,
          reviewerUid: user.uid,
          reviewerName: user.displayName || user.email || "Admissions reviewer",
          answers: Object.fromEntries(metricIds.map((id) => [id, draft.answers[id]])),
          ratings: Object.fromEntries(metricIds.map((id) => [id, draft.ratings[id]])),
          evaluation,
          internalNote: note,
          applicantFeedback: feedback,
          decision,
          score,
          createdAt: serverTimestamp(),
          ...(activeStage === "affordability" ? {
            fundingAwardTotal: totalAwardCents / 100,
            fundingAwardDecision,
          } : {}),
        };
        transaction.set(stageReviewRef, reviewRecord);
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email,
          action: "stage-review-saved",
          summary: `${APPLICATION_STAGE_LABELS[activeStage] || humanize(activeStage)} review ${decision} · ${score.toFixed(1)}/5${activeStage === "affordability" ? ` · support ${formatMoney(totalAwardCents / 100)}` : ""}`,
          createdAt: serverTimestamp(),
        });
        transaction.set(adminNoteRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email || "Admissions reviewer",
          body: note,
          createdAt: serverTimestamp(),
        });
        transaction.set(feedbackTimelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email || "Admissions reviewer",
          action: "stage-review-feedback",
          summary: `${APPLICATION_STAGE_LABELS[activeStage] || humanize(activeStage)} review feedback: ${feedback}`,
          createdAt: serverTimestamp(),
        });
        if (activeStage === "review" && decision === "approved") {
          transaction.update(applicationRef, {
            workflowStage: "offer",
            status: "Admissions outcome under preparation",
            updatedAt: serverTimestamp(),
          });
          transaction.set(doc(collection(db, "applications", selectedApplication.id, "timeline")), {
            actorUid: user.uid,
            actorName: user.displayName || user.email || "Admissions reviewer",
            action: "application-review-approved",
            summary: "Application review approved. Admissions is preparing the programme outcome.",
            createdAt: serverTimestamp(),
          });
          linkedReviewRecords.forEach(({ application, ref, reviewRef: linkedReviewRef, timelineRef: linkedTimelineRef }) => {
            transaction.set(linkedReviewRef, { ...reviewRecord, applicationId: application.id });
            transaction.update(ref, {
              workflowStage: "offer",
              status: "Admissions outcome under preparation",
              updatedAt: serverTimestamp(),
            });
            transaction.set(linkedTimelineRef, {
              actorUid: user.uid,
              actorName: user.displayName || user.email || "Admissions reviewer",
              action: "shared-application-review-approved",
              summary: "Bundled application review approved. This programme choice is now available for separate offer preparation.",
              createdAt: serverTimestamp(),
            });
          });
        }
        awardDecisions.forEach((request) => {
          transaction.update(request.ref, {
            status: request.status,
            approvedAmount: request.approvedCents / 100,
            awardType: request.awardType,
            approvedMonths: request.approvedMonths,
            reviewedAt: serverTimestamp(),
          });
        });
      });
      if (activeStage === "review" && decision === "approved") {
        setStageFilter("offer");
        setStageViewMode("pending");
      }
      try {
        await emailApplicantStageFeedback(selectedApplication.id, activeStage, decision, feedback, user);
      } catch (emailError) {
        throw new Error(`The review was saved to the applicant's portal, but its email notification failed: ${emailError.message}`);
      }
    }, decision === "approved"
      ? `${APPLICATION_STAGE_LABELS[activeStage]} review approved and recorded.`
      : `${APPLICATION_STAGE_LABELS[activeStage]} review rejected/returned. The application remains at its current stage.`
    ).finally(() => setStageReviewBusy(false));
  };

  const saveScreening = () => {
    if (!reviewComplete) {
      setInvitationError("Score all five review criteria before saving the pre-review.");
      return;
    }
    if (!ASSESSMENT_BANDS.some((band) => band.id === assessmentBand)) {
      setInvitationError("Select the entrance assessment that matches the applicant's grade before saving the pre-review.");
      return;
    }
    setInvitationError("");
    return runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const linkedRefs = linkedProgrammeChoices
        .filter((application) => !["unsuccessful", "forfeited"].includes(application.workflowStage))
        .map((application) => ({
          application,
          ref: doc(db, "applications", application.id),
          assessmentRef: doc(db, "applications", application.id, "participant", "assessment"),
          timelineRef: doc(collection(db, "applications", application.id, "timeline")),
        }));
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      await runTransaction(db, async (transaction) => {
        const currentSnapshot = await transaction.get(applicationRef);
        const linkedSnapshots = await Promise.all(linkedRefs.map(({ ref }) => transaction.get(ref)));
        const linkedAssessmentSnapshots = await Promise.all(linkedRefs.map(({ assessmentRef }) => transaction.get(assessmentRef)));
        if (!currentSnapshot.exists() || currentSnapshot.data().workflowStage !== "screening") {
          throw new Error("This case has moved from initial screening. Refresh it before saving the review.");
        }
        linkedSnapshots.forEach((snapshot, index) => {
          const sibling = snapshot.exists() ? snapshot.data() : null;
          if (!sibling
            || sibling.applicationGroupId !== selectedApplication.applicationGroupId
            || !Array.isArray(sibling.relatedApplicationIds)
            || !sibling.relatedApplicationIds.includes(selectedApplication.id)) {
            throw new Error("A linked programme choice could not be verified. Refresh the application group before assigning the assessment.");
          }
          const siblingAssessment = linkedAssessmentSnapshots[index].exists()
            ? linkedAssessmentSnapshots[index].data()
            : null;
          if (siblingAssessment
            && ["scheduled", "completed", "retake-available"].includes(siblingAssessment.status)
            && sibling.assessmentDefinitionId !== assessmentBand) {
            throw new Error("The linked programme choice already has a different grade-band assessment. Resolve that booking before assigning a shared assessment.");
          }
        });
        transaction.update(applicationRef, {
          screeningScores: scores,
          screeningScore: currentScore,
          assessmentDefinitionId: assessmentBand,
          status: "Pre-review complete",
          updatedAt: serverTimestamp(),
        });
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email,
          action: "screening-scored",
          summary: `Soft pre-review score recorded: ${currentScore}/100`,
          createdAt: serverTimestamp(),
        });
        linkedRefs.forEach(({ ref, timelineRef: linkedTimelineRef }) => {
          transaction.update(ref, {
            assessmentDefinitionId: assessmentBand,
            screeningScores: scores,
            screeningScore: currentScore,
            updatedAt: serverTimestamp(),
          });
          transaction.set(linkedTimelineRef, {
            actorUid: user.uid,
            actorName: user.displayName || user.email,
            action: "shared-assessment-assigned",
            summary: `Grade-based entrance assessment assigned for linked programme choice: ${assessmentBand}`,
            createdAt: serverTimestamp(),
          });
        });
      });
    }, "Soft pre-review saved.", {
      onError: (error) => setInvitationError(error.message || "The review could not be saved. Retry before sending access."),
      silentError: true,
    });
  };

  const reconcileBundleProgress = () => {
    if (!selectedApplication || activeStage !== "review" || !linkedProgrammeChoices.length) return;
    if (!canReconcileBundleProgress) {
      setBundleReconcileFeedback({
        applicationId: selectedApplication.id,
        message: "This group cannot be safely reconciled at its current stage. Contact admissions before changing any choice.",
      });
      return;
    }
    const linkedChoices = linkedProgrammeChoices.filter((application) => application.workflowStage !== "review");
    if (!linkedChoices.length) return;
    if (!window.confirm(
      `Align ${linkedChoices.length} linked programme choice(s) to the shared review stage? This records an audit event, copies the shared screening score, and does not approve programme eligibility or issue offers.`,
    )) return;
    setBundleReconcileFeedback({ applicationId: selectedApplication.id, message: "" });
    setBundleReconcileBusy(true);
    return runAction(async () => {
      const sourceRef = doc(db, "applications", selectedApplication.id);
      const sourceAssessmentRef = doc(db, "applications", selectedApplication.id, "participant", "assessment");
      const sourceGradeRef = doc(db, "applications", selectedApplication.id, "assessmentReview", "grade");
      const actorName = String(user.displayName || user.email || "Admissions administrator").slice(0, 120);
      const sourceTimelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const linkedRefs = linkedChoices.map((application) => ({
        application,
        ref: doc(db, "applications", application.id),
        assessmentRef: doc(db, "applications", application.id, "participant", "assessment"),
        gradeRef: doc(db, "applications", application.id, "assessmentReview", "grade"),
        timelineRef: doc(collection(db, "applications", application.id, "timeline")),
      }));

      await runTransaction(db, async (transaction) => {
        const [sourceSnapshot, sourceAssessmentSnapshot, sourceGradeSnapshot] = await Promise.all([
          transaction.get(sourceRef),
          transaction.get(sourceAssessmentRef),
          transaction.get(sourceGradeRef),
        ]);
        const [linkedSnapshots, linkedAssessmentSnapshots, linkedGradeSnapshots] = await Promise.all([
          Promise.all(linkedRefs.map(({ ref }) => transaction.get(ref))),
          Promise.all(linkedRefs.map(({ assessmentRef }) => transaction.get(assessmentRef))),
          Promise.all(linkedRefs.map(({ gradeRef }) => transaction.get(gradeRef))),
        ]);
        if (!sourceSnapshot.exists() || sourceSnapshot.data().workflowStage !== "review") {
          throw new Error("The source application is no longer at application review. Refresh the case before reconciling.");
        }
        const source = sourceSnapshot.data();
        const sourceAssessment = sourceAssessmentSnapshot.exists() ? sourceAssessmentSnapshot.data() : null;
        const sourceGrade = sourceGradeSnapshot.exists() ? sourceGradeSnapshot.data() : null;
        if (!sourceAssessment
          || sourceAssessment.status !== "completed"
          || sourceAssessment.result !== "pass"
          || sourceAssessment.resultPublished !== true
          || !sourceGrade
          || sourceGrade.reviewStatus !== "final"
          || sourceGrade.result !== "pass") {
          throw new Error("The shared assessment must have a finalized passing result before linked choices can be reconciled to review.");
        }
        if (!source.applicationGroupId
          || !Array.isArray(source.relatedApplicationIds)
          || source.relatedApplicationIds.length > 2
          || !source.relatedApplicationIds.includes(selectedApplication.id)
          || linkedRefs.length + 1 !== source.relatedApplicationIds.length) {
          throw new Error("The linked programme-choice group could not be verified as a complete group of at most two choices.");
        }
        linkedSnapshots.forEach((snapshot, index) => {
          const sibling = snapshot.exists() ? snapshot.data() : null;
          const linked = linkedRefs[index].application;
          const linkedAssessment = linkedAssessmentSnapshots[index].exists()
            ? linkedAssessmentSnapshots[index].data()
            : null;
          const linkedGrade = linkedGradeSnapshots[index].exists()
            ? linkedGradeSnapshots[index].data()
            : null;
          const siblingProgram = programs.find((item) => item.id === sibling?.programId);
          const sourceProgram = programs.find((item) => item.id === source.programId);
          const sourceFaculty = String(sourceProgram?.faculty || source.faculty || "").trim().toLocaleLowerCase();
          const siblingFaculty = String(siblingProgram?.faculty || sibling?.faculty || "").trim().toLocaleLowerCase();
          if (!sibling
            || sibling.id === selectedApplication.id
            || sibling.applicationGroupId !== source.applicationGroupId
            || normalizeEmail(sibling.applicantEmail) !== normalizeEmail(source.applicantEmail)
            || !Array.isArray(sibling.relatedApplicationIds)
            || !sibling.relatedApplicationIds.includes(selectedApplication.id)
            || !source.relatedApplicationIds.includes(linked.id)
            || sibling.workflowStage === "offer"
            || sibling.workflowStage === "enrolled"
            || ["unsuccessful", "forfeited", "declined"].includes(sibling.workflowStage)
            || !sourceFaculty
            || siblingFaculty !== sourceFaculty) {
            throw new Error("A linked choice is not a verified, active programme in the same faculty. No records were changed.");
          }
          if (sibling.applicantUid && source.applicantUid && sibling.applicantUid !== source.applicantUid) {
            throw new Error("The linked choice belongs to a different portal account. No records were changed.");
          }
          if (sibling.assessmentDefinitionId !== source.assessmentDefinitionId
            || !linkedAssessment
            || linkedAssessment.status !== "completed"
            || linkedAssessment.result !== "pass"
            || linkedAssessment.resultPublished !== true
            || linkedAssessment.sharedAssessmentApplicationId !== selectedApplication.id
            || !linkedGrade
            || linkedGrade.reviewStatus !== "final"
            || linkedGrade.result !== "pass"
            || linkedGrade.gradeAggregate !== sourceGrade.gradeAggregate) {
            throw new Error("The linked choice's finalized shared assessment does not match this case. Contact admissions rather than overwriting assessment records.");
          }
          if (!STAGE_ORDER.includes(sibling.workflowStage)
            || STAGE_ORDER.indexOf(sibling.workflowStage) >= STAGE_ORDER.indexOf("review")) {
            throw new Error("A linked choice is not behind the shared review stage. Refresh the case before reconciling.");
          }
        });

        const reconciledChoices = linkedRefs.map(({ application }, index) => ({
          application,
          current: linkedSnapshots[index].data(),
        }));
        const reconciliationDetails = reconciledChoices.map(({ application, current }) => (
          `${String(current.programName || application.programName || "Programme").slice(0, 60)}: ${APPLICATION_STAGE_LABELS[current.workflowStage] || current.workflowStage} to review`
        )).join("; ");
        const auditSummary = `Shared bundle reconciled to review. ${reconciliationDetails}. Screening and finalized assessment progress aligned; eligibility and offers remain choice-specific.`
          .slice(0, 300);
        transaction.set(sourceTimelineRef, {
          actorUid: user.uid,
          actorName,
          action: "bundle-progress-reconciled",
          summary: auditSummary,
          createdAt: serverTimestamp(),
        });
        linkedRefs.forEach(({ application, ref, timelineRef: linkedTimelineRef }, index) => {
          const sibling = reconciledChoices[index].current;
          transaction.update(ref, {
            workflowStage: "review",
            status: "Application complete — under review",
            screeningScores: source.screeningScores || {},
            screeningScore: source.screeningScore ?? 0,
            assessmentDefinitionId: source.assessmentDefinitionId,
            ...(sibling.applicantUid || !source.applicantUid ? {} : { applicantUid: source.applicantUid }),
            updatedAt: serverTimestamp(),
          });
          transaction.set(linkedTimelineRef, {
            actorUid: user.uid,
            actorName,
            action: "bundle-progress-reconciled",
            summary: `Shared bundle reconciled: ${application.programName || "Programme"} moved from ${APPLICATION_STAGE_LABELS[sibling.workflowStage] || sibling.workflowStage} to review. Eligibility and offers remain choice-specific.`
              .slice(0, 300),
            createdAt: serverTimestamp(),
          });
        });
      });
    }, "Bundled progress reconciled with an audit record; programme eligibility and separate offers remain unchanged.", {
      onError: (error) => setBundleReconcileFeedback({
        applicationId: selectedApplication.id,
        message: error.message || "The bundled application could not be reconciled.",
      }),
      silentError: true,
    }).finally(() => setBundleReconcileBusy(false));
  };

  const sendAccessInvitation = (decision = "approved") => {
    const isResend = decision === "resend";
    setInvitationError("");
    if (isResend && !canResendInvitation) {
      setInvitationError("There is no unclaimed activation link to resend for this application. Refresh the case and verify the invitation status.");
      return;
    }
    if (!isResend && selectedApplication.workflowStage !== "screening") {
      setInvitationError("A new setup link can only be issued during initial review. This application has already advanced.");
      return;
    }
    const invitationMayBeIssued = isResend
      ? reviewSaved && assessmentAssigned && applicantEmailValid
      : invitationReady;
    if (!invitationMayBeIssued) {
      const missing = [];
      if (!reviewComplete) missing.push("complete all five review scores");
      else if (!reviewSaved) missing.push("save the current review scores");
      if (!assessmentAssigned) missing.push("assign and save the grade-matched entrance assessment");
      if (!applicantEmailValid) missing.push("confirm a valid applicant email");
      if (!isResend && !stageReviewApproved) missing.push("approve the written stage compliance review");
      setInvitationError(`Before sending access, ${missing.join(", ")}.`);
      return;
    }

    setInvitationBusy(true);
    setInvitationError("");
    return runAction(async () => {
      const response = await fetch(`${ADMISSIONS_API_URL}/send-invitation`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await user.getIdToken(true)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          applicationId: selectedApplication.id,
          decision: isResend ? undefined : decision,
          resend: isResend,
        }),
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The invitation service returned an unreadable response. Check invitation status before retrying.");
      }
      if (!response.ok) throw new Error(result.error || "The one-time access email could not be sent.");

    }, isResend
      ? "A fresh one-time activation link was emailed. The previous link has been revoked."
      : decision === "waitlisted"
      ? "Waitlist decision recorded and applicant setup link sent."
      : "One-time setup invitation sent. Applicant can now continue to affordability.", {
      onError: (error) => setInvitationError(error.message || "The invitation could not be sent. Check the applicant case and retry."),
      silentError: true,
    })
      .finally(() => setInvitationBusy(false));
  };

  const markUnsuccessful = () => {
    const note = internalNote.trim();
    const feedback = applicantFeedback.trim();
    if (!selectedApplication || !canRecordUnsuccessful) {
      window.alert("This case is not at a stage where an unsuccessful decision can be recorded.");
      return;
    }
    if (!note || !feedback) {
      window.alert("Add both a private internal rationale and applicant-visible feedback before recording this decision.");
      return;
    }
    return runAction(async () => {
      const batch = writeBatch(db);
      batch.update(doc(db, "applications", selectedApplication.id), {
        workflowStage: "unsuccessful",
        lastActiveStage: activeStage,
        status: "Application unsuccessful",
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "applications", selectedApplication.id, "adminNotes")), {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        body: note,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "applications", selectedApplication.id, "timeline")), {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "application-unsuccessful",
        summary: `Application decision: unsuccessful after ${APPLICATION_STAGE_LABELS[activeStage] || "review"}. ${feedback}`,
        createdAt: serverTimestamp(),
      });
      linkedProgrammeChoices
        .filter((linked) => linked.workflowStage !== "offer"
          && !["unsuccessful", "forfeited", "declined"].includes(linked.workflowStage))
        .forEach((linked) => {
          batch.update(doc(db, "applications", linked.id), {
            workflowStage: "unsuccessful",
            lastActiveStage: activeStage,
            status: "Application unsuccessful",
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(collection(db, "applications", linked.id, "adminNotes")), {
            actorUid: user.uid,
            actorName: user.displayName || user.email,
            body: note,
            createdAt: serverTimestamp(),
          });
          batch.set(doc(collection(db, "applications", linked.id, "timeline")), {
            actorUid: user.uid,
            actorName: user.displayName || user.email,
            action: "bundled-application-unsuccessful",
            summary: `Bundled application closed after ${APPLICATION_STAGE_LABELS[activeStage] || "review"}. ${feedback}`,
            createdAt: serverTimestamp(),
          });
        });
      await batch.commit();
      clearDecisionDraft();
    }, "Application closed with a private rationale and applicant-visible feedback.");
  };

  const continueToOfferPreparation = () => {
    if (!selectedApplication || activeStage !== "review" || !applicationReviewApproved || isHistoricalView) {
      window.alert("Only a current application with an approved review can move to offer preparation.");
      return;
    }
    if (!applicationReviewRecord?.id) {
      window.alert("The approved application review could not be verified. Refresh the case before continuing.");
      return;
    }
    return runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const reviewRef = doc(db, "applications", selectedApplication.id, "stageReviews", applicationReviewRecord.id);
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const linkedReviewRecords = linkedProgrammeChoices
        .filter((application) => application.workflowStage !== "offer"
          && !["unsuccessful", "forfeited", "declined"].includes(application.workflowStage))
        .map((application) => ({
          application,
          ref: doc(db, "applications", application.id),
          reviewRef: doc(collection(db, "applications", application.id, "stageReviews")),
          timelineRef: doc(collection(db, "applications", application.id, "timeline")),
        }));
      await runTransaction(db, async (transaction) => {
        const [applicationSnapshot, reviewSnapshot] = await Promise.all([
          transaction.get(applicationRef),
          transaction.get(reviewRef),
        ]);
        const linkedSnapshots = await Promise.all(linkedReviewRecords.map(({ ref }) => transaction.get(ref)));
        if (!applicationSnapshot.exists() || applicationSnapshot.data().workflowStage !== "review") {
          throw new Error("This case has already moved from application review. Refresh it before continuing.");
        }
        if (!reviewSnapshot.exists() || reviewSnapshot.data().decision !== "approved") {
          throw new Error("The latest application review is no longer approved. Refresh the case before continuing.");
        }
        linkedSnapshots.forEach((snapshot) => {
          const sibling = snapshot.exists() ? snapshot.data() : null;
          if (!sibling
            || sibling.workflowStage !== "review"
            || sibling.applicationGroupId !== selectedApplication.applicationGroupId
            || !Array.isArray(sibling.relatedApplicationIds)
            || !sibling.relatedApplicationIds.includes(selectedApplication.id)) {
            throw new Error("A linked programme choice is not at application review. Reconcile the bundled case before continuing.");
          }
        });
        transaction.update(applicationRef, {
          workflowStage: "offer",
          status: "Admissions outcome under preparation",
          updatedAt: serverTimestamp(),
        });
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email || "Admissions reviewer",
          action: "application-review-approved",
          summary: "Application review approved. Admissions is preparing the programme outcome.",
          createdAt: serverTimestamp(),
        });
        linkedReviewRecords.forEach(({ application, ref, reviewRef: linkedReviewRef, timelineRef: linkedTimelineRef }) => {
          transaction.set(linkedReviewRef, { ...reviewSnapshot.data(), applicationId: application.id });
          transaction.update(ref, {
            workflowStage: "offer",
            status: "Admissions outcome under preparation",
            updatedAt: serverTimestamp(),
          });
          transaction.set(linkedTimelineRef, {
            actorUid: user.uid,
            actorName: user.displayName || user.email || "Admissions reviewer",
            action: "shared-application-review-approved",
            summary: "Bundled application review approved. This programme choice is now available for separate offer preparation.",
            createdAt: serverTimestamp(),
          });
        });
      });
      setStageFilter("offer");
      setStageViewMode("pending");
    }, "Approved application moved to Offer of study preparation.");
  };

  const approveAffordability = () => {
    if (!selectedApplication || !canApproveAffordability) {
      window.alert("The affordability declaration and required proof must be received, and the written stage review must be approved before continuing.");
      return;
    }
    const note = internalNote.trim();
    const feedback = applicantFeedback.trim();
    if (!note || !feedback) {
      window.alert("Add a private review note and applicant-visible next-step feedback before approving affordability.");
      return;
    }
    const sharedAssessmentPassed = assessment?.status === "completed"
      && assessment?.result === "pass"
      && assessment?.resultPublished === true
      && assessmentReview?.reviewStatus === "final"
      && assessmentReview?.result === "pass";
    const nextStage = sharedAssessmentPassed ? "review" : "assessment";
    return runAction(async () => {
      const batch = writeBatch(db);
      batch.update(doc(db, "applications", selectedApplication.id), {
        workflowStage: nextStage,
        status: sharedAssessmentPassed
          ? "Application complete — under review"
          : "Affordability reviewed — assessment booking available",
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "applications", selectedApplication.id, "adminNotes")), {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        body: note,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "applications", selectedApplication.id, "timeline")), {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: sharedAssessmentPassed ? "affordability-approved-shared-assessment" : "affordability-approved",
        summary: `${sharedAssessmentPassed ? "Affordability reviewed. The completed shared assessment qualifies this case for application review." : "Affordability reviewed. Assessment booking is now available."} ${feedback}`,
        createdAt: serverTimestamp(),
      });
      linkedProgrammeChoices
        .filter((linked) => linked.workflowStage !== "offer"
          && !["unsuccessful", "forfeited", "declined"].includes(linked.workflowStage))
        .forEach((linked) => {
          batch.update(doc(db, "applications", linked.id), {
            workflowStage: nextStage,
            status: sharedAssessmentPassed
              ? "Application complete — under review"
              : "Affordability reviewed — assessment booking available",
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(collection(db, "applications", linked.id, "timeline")), {
            actorUid: user.uid,
            actorName: user.displayName || user.email,
            action: "shared-affordability-approved",
            summary: `Bundled affordability review approved. ${sharedAssessmentPassed ? "The completed shared assessment qualifies this case for application review." : "Assessment booking is available."}`,
            createdAt: serverTimestamp(),
          });
        });
      await batch.commit();
      clearDecisionDraft();
    }, sharedAssessmentPassed
      ? "Affordability approved. The completed shared assessment has moved this choice to application review."
      : "Affordability approved. Entrance-assessment booking is now available.");
  };

  const forwardFinancialAid = () => {
    if (!selectedApplication) return;
    setFundingBusy(true);
    return runAction(async () => {
      const response = await fetch(`${ADMISSIONS_API_URL}/financial-aid-referral`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await user.getIdToken(true)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ applicationId: selectedApplication.id }),
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The funding referral service returned an unreadable response.");
      }
      if (!response.ok) throw new Error(result.error || "The funding referral could not be completed.");
    }, "Funding profile forwarded to the foundation review sheet.")
      .finally(() => setFundingBusy(false));
  };

  const saveAssessment = async (event) => {
    event.preventDefault();
    if (!selectedApplication) return;
    if (activeStage !== "assessment") {
      window.alert("Assessment booking and grading can only be managed while the case is at the assessment stage.");
      return;
    }
    const confirmingBooking = !assessment
      || assessment.status === "requested"
      || (assessment.status === "retake-available" && assessment.retakeRequested);
    const isRetakeBooking = assessment?.status === "retake-available" && assessment.retakeRequested;
    if (!confirmingBooking) {
      window.alert("The appointment is already confirmed. Assessment results can only be reviewed after the applicant submits the test in the Assessments queue.");
      return;
    }
    if (assessment?.sharedAssessmentApplicationId
      && assessment.sharedAssessmentApplicationId !== selectedApplication.id
      && !isRetakeBooking) {
      window.alert("This programme choice shares the other choice's assessment session. Manage the booking and result from the linked assessment application.");
      return;
    }
    const assessmentValues = {
      ...assessmentForm,
      date: assessmentForm.date || assessment?.date || "",
      time: assessmentForm.time || assessment?.time || "",
      venue: assessmentForm.venue || assessment?.venue || "",
    };
    if (!assessmentValues.date || !assessmentValues.time || !assessmentValues.venue.trim()) {
      window.alert("Enter the confirmed assessment date, time and venue or proctoring details.");
      return;
    }
    await runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const assessmentRef = doc(db, "applications", selectedApplication.id, "participant", "assessment");
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const linkedRefs = isRetakeBooking ? [] : linkedProgrammeChoices
        .filter((application) => !["unsuccessful", "forfeited"].includes(application.workflowStage))
        .map((application) => ({
          application,
          ref: doc(db, "applications", application.id),
          assessmentRef: doc(db, "applications", application.id, "participant", "assessment"),
          timelineRef: doc(collection(db, "applications", application.id, "timeline")),
        }));
      await runTransaction(db, async (transaction) => {
        const currentSnapshot = await transaction.get(applicationRef);
        const linkedSnapshots = await Promise.all(linkedRefs.map(({ ref }) => transaction.get(ref)));
        const linkedAssessmentSnapshots = await Promise.all(linkedRefs.map(({ assessmentRef: ref }) => transaction.get(ref)));
        if (!currentSnapshot.exists() || currentSnapshot.data().workflowStage !== "assessment") {
          throw new Error("This case has moved from entrance assessment. Refresh it before changing the booking.");
        }
        linkedSnapshots.forEach((snapshot, index) => {
          const sibling = snapshot.exists() ? snapshot.data() : null;
          if (!sibling
            || sibling.applicationGroupId !== selectedApplication.applicationGroupId
            || !Array.isArray(sibling.relatedApplicationIds)
            || !sibling.relatedApplicationIds.includes(selectedApplication.id)) {
            throw new Error("A linked programme choice could not be verified. No assessment booking was changed.");
          }
          if (sibling.workflowStage === "unsuccessful" || sibling.workflowStage === "forfeited") return;
          if (sibling.assessmentDefinitionId !== selectedApplication.assessmentDefinitionId) {
            throw new Error("The linked programme choice has a different grade-band assignment. Resolve the assignment before booking one shared assessment.");
          }
          const siblingAssessmentSnapshot = linkedAssessmentSnapshots[index];
          const siblingAssessment = siblingAssessmentSnapshot.exists() ? siblingAssessmentSnapshot.data() : null;
          if (siblingAssessment
            && ["scheduled", "completed", "retake-available"].includes(siblingAssessment.status)
            && siblingAssessment.sharedAssessmentApplicationId !== selectedApplication.id) {
            throw new Error("A separate assessment already exists for the linked programme choice. Contact admissions to reconcile it before creating another ticket.");
          }
        });
        transaction.set(assessmentRef, {
          mode: assessment?.mode || "in-person",
          date: assessmentValues.date,
          time: assessmentValues.time,
          venue: assessmentValues.venue,
          status: "scheduled",
          sharedAssessmentApplicationId: selectedApplication.id,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        }, { merge: true });
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email,
          action: isRetakeBooking ? "assessment-retake-scheduled" : "assessment-scheduled",
          summary: isRetakeBooking ? "Assessment retake booking confirmed" : "Shared grade-based assessment booking confirmed",
          createdAt: serverTimestamp(),
        });
        linkedRefs.forEach(({ application, assessmentRef: linkedAssessmentRef, timelineRef: linkedTimelineRef }, index) => {
          const siblingSnapshot = linkedSnapshots[index];
          const sibling = siblingSnapshot.data();
          if (["unsuccessful", "forfeited"].includes(sibling.workflowStage)) return;
          transaction.set(linkedAssessmentRef, {
            mode: assessment?.mode || "in-person",
            date: assessmentValues.date,
            time: assessmentValues.time,
            venue: assessmentValues.venue,
            status: "scheduled",
            sharedAssessmentApplicationId: selectedApplication.id,
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          }, { merge: true });
          transaction.set(linkedTimelineRef, {
            actorUid: user.uid,
            actorName: user.displayName || user.email,
            action: "shared-assessment-scheduled",
            summary: `Shared grade-based assessment booking confirmed for ${application.programName || "linked programme choice"}`,
            createdAt: serverTimestamp(),
          });
        });
      });
      await requestAssessmentAction("issue", { applicationId: selectedApplication.id }, user);
    }, "Assessment booking confirmed and access instructions emailed.");
  };

  const resendAssessmentTicket = () => {
    if (!selectedApplication) return;
    if (activeStage !== "assessment" || assessment?.status !== "scheduled") {
      window.alert("A ticket can only be issued or resent for a confirmed assessment booking.");
      return;
    }
    setTicketBusy(true);
    return runAction(
      () => requestAssessmentAction("issue", {
        applicationId: assessment?.sharedAssessmentApplicationId || selectedApplication.id,
      }, user),
      "The assessment ticket and QR code were emailed to the applicant.",
    ).finally(() => setTicketBusy(false));
  };

  const finalizeAssessmentResult = () => {
    if (assessmentReview?.reviewStatus === "draft") {
      onOpenAssessmentSettings(selectedApplication.id);
      return;
    }
    if (activeStage !== "assessment") {
      window.alert("A result can only be finalized while the application is at the assessment stage.");
      return;
    }
    if (assessment?.sharedAssessmentApplicationId
      && assessment.sharedAssessmentApplicationId !== selectedApplication.id) {
      window.alert("This programme choice shares the linked application's assessment. Finalize the result from the application that owns the assessment session.");
      return;
    }
    if (!assessmentReview || assessmentReview.reviewStatus !== "draft") {
      window.alert("Save a private assessment result draft before finalizing it.");
      return;
    }
    if (!stageReviewApproved) {
      window.alert("Approve the written assessment-stage compliance review before finalizing the result.");
      return;
    }
    return runAction(async () => {
      const finalStatus = assessmentReview.result === "fail" && program?.retakeAllowed
        ? "retake-available"
        : "completed";
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const reviewRef = doc(db, "applications", selectedApplication.id, "assessmentReview", "grade");
      const assessmentRef = doc(db, "applications", selectedApplication.id, "participant", "assessment");
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const linkedRefs = linkedProgrammeChoices
        .filter((application) => !["unsuccessful", "forfeited", "offer", "enrolled"].includes(application.workflowStage))
        .map((application) => ({
          application,
          ref: doc(db, "applications", application.id),
          assessmentRef: doc(db, "applications", application.id, "participant", "assessment"),
          reviewRef: doc(db, "applications", application.id, "assessmentReview", "grade"),
          timelineRef: doc(collection(db, "applications", application.id, "timeline")),
        }));
      await runTransaction(db, async (transaction) => {
        const [applicationSnapshot, reviewSnapshot, assessmentSnapshot] = await Promise.all([
          transaction.get(applicationRef),
          transaction.get(reviewRef),
          transaction.get(assessmentRef),
        ]);
        const [linkedSnapshots, linkedAssessmentSnapshots, linkedReviewSnapshots] = await Promise.all([
          Promise.all(linkedRefs.map(({ ref }) => transaction.get(ref))),
          Promise.all(linkedRefs.map(({ assessmentRef: ref }) => transaction.get(ref))),
          Promise.all(linkedRefs.map(({ reviewRef: ref }) => transaction.get(ref))),
        ]);
        if (!applicationSnapshot.exists() || applicationSnapshot.data().workflowStage !== "assessment") {
          throw new Error("This case has moved from entrance assessment. Refresh it before finalizing a result.");
        }
        if (!reviewSnapshot.exists()
          || reviewSnapshot.data().reviewStatus !== "draft"
          || reviewSnapshot.data().result !== assessmentReview.result
          || reviewSnapshot.data().gradeAggregate !== assessmentReview.gradeAggregate) {
          throw new Error("The assessment draft changed. Refresh the case before finalizing it.");
        }
        if (!assessmentSnapshot.exists()) throw new Error("The assessment booking record is missing.");
        const currentAssessment = assessmentSnapshot.data();
        if (currentAssessment.sharedAssessmentApplicationId
          && currentAssessment.sharedAssessmentApplicationId !== selectedApplication.id) {
          throw new Error("This assessment belongs to the linked programme choice. Finalize it from its owning application.");
        }
        transaction.update(reviewRef, {
          reviewStatus: "final",
          finalizedBy: user.uid,
          finalizedAt: serverTimestamp(),
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        transaction.set(assessmentRef, {
          status: finalStatus,
          gradeAggregate: assessmentReview.gradeAggregate,
          result: assessmentReview.result,
          resultPublished: true,
          completedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
          sharedAssessmentApplicationId: selectedApplication.id,
        }, { merge: true });
        if (assessmentReview.result === "pass") {
          transaction.update(applicationRef, {
            workflowStage: "review",
            status: "Application complete — under review",
            updatedAt: serverTimestamp(),
          });
        }
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email,
          action: "assessment-result-finalized",
          summary: `Assessment result finalized and disclosed: ${assessmentReview.result}`,
          createdAt: serverTimestamp(),
        });

        linkedRefs.forEach(({ application: linkedApplication, ref, assessmentRef: linkedAssessmentRef, reviewRef: linkedReviewRef, timelineRef: linkedTimelineRef }, index) => {
          const siblingSnapshot = linkedSnapshots[index];
          const sibling = siblingSnapshot.exists() ? siblingSnapshot.data() : null;
          if (!sibling
            || sibling.applicationGroupId !== selectedApplication.applicationGroupId
            || !Array.isArray(sibling.relatedApplicationIds)
            || !sibling.relatedApplicationIds.includes(selectedApplication.id)) {
            throw new Error("A linked programme choice could not be verified. No shared assessment result was finalized.");
          }
          if (sibling.workflowStage === "unsuccessful" || sibling.workflowStage === "forfeited") return;
          if (sibling.assessmentDefinitionId !== selectedApplication.assessmentDefinitionId) {
            throw new Error("A linked programme choice has a different grade-band assignment. Resolve it before finalizing the shared result.");
          }
          const siblingAssessmentSnapshot = linkedAssessmentSnapshots[index];
          const siblingAssessment = siblingAssessmentSnapshot.exists() ? siblingAssessmentSnapshot.data() : {};
          if (siblingAssessment.sharedAssessmentApplicationId
            && siblingAssessment.sharedAssessmentApplicationId !== selectedApplication.id) {
            throw new Error("A linked programme choice has a different assessment session. Resolve it before finalizing a shared result.");
          }
          const siblingReviewSnapshot = linkedReviewSnapshots[index];
          if (siblingReviewSnapshot.exists()
            && siblingReviewSnapshot.data().reviewStatus === "final"
            && (siblingReviewSnapshot.data().result !== assessmentReview.result
              || siblingReviewSnapshot.data().gradeAggregate !== assessmentReview.gradeAggregate)) {
            throw new Error("A linked programme choice already has a conflicting finalized grade. Contact admissions before continuing.");
          }
          const siblingProgram = programs.find((item) => item.id === sibling.programId);
          const siblingFinalStatus = assessmentReview.result === "fail" && siblingProgram?.retakeAllowed
            ? "retake-available"
            : "completed";
          transaction.set(linkedReviewRef, {
            gradeAggregate: assessmentReview.gradeAggregate,
            result: assessmentReview.result,
            reviewStatus: "final",
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
            finalizedBy: user.uid,
            finalizedAt: serverTimestamp(),
          });
          transaction.set(linkedAssessmentRef, {
            ...siblingAssessment,
            mode: siblingAssessment.mode || currentAssessment.mode || "in-person",
            date: siblingAssessment.date || currentAssessment.date || "",
            time: siblingAssessment.time || currentAssessment.time || "",
            venue: siblingAssessment.venue || currentAssessment.venue || "",
            status: siblingFinalStatus,
            gradeAggregate: assessmentReview.gradeAggregate,
            result: assessmentReview.result,
            resultPublished: true,
            completedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
            sharedAssessmentApplicationId: selectedApplication.id,
          });
          if (assessmentReview.result === "pass" && sibling.workflowStage === "assessment") {
            transaction.update(ref, {
              workflowStage: "review",
              status: "Application complete — under review",
              updatedAt: serverTimestamp(),
            });
          }
          transaction.set(linkedTimelineRef, {
            actorUid: user.uid,
            actorName: user.displayName || user.email,
            action: "shared-assessment-result-finalized",
            summary: `Shared grade-based assessment result finalized and disclosed: ${assessmentReview.result} · ${linkedApplication.programName || "linked programme choice"}`,
            createdAt: serverTimestamp(),
          });
        });
      });
    }, "Assessment grade finalized and disclosed to the applicant.");
  };

  const presentOffer = (event) => {
    event.preventDefault();
    if (activeStage !== "offer" || !assessmentPassed || !applicationReviewApproved) {
      window.alert("A selected offer requires an approved application review and a finalized passing entrance assessment.");
      return;
    }
    if (!program) {
      window.alert("Select a valid programme record before issuing an offer.");
      return;
    }
    if (offerForm.decision === "selected" && offerAidPlan.errors.length > 0) {
      window.alert(offerAidPlan.errors.join(" "));
      return;
    }
    if (offerForm.decision === "selected" && !offerReadyToIssue) {
      window.alert("Review and approve the current offer preview, including its valid-through date, before issuing it.");
      return;
    }
    if (offer?.status === "presented" || offer?.accepted || offer?.declined) {
      window.alert("This offer has already been presented or answered. Do not overwrite its decision record.");
      return;
    }
    if (offerForm.decision !== "selected") {
      if (!offerDecisionReady) {
        window.alert("Complete the written review and rationale before recording an offer outcome.");
        return;
      }
      return recordOfferOutcome(offerForm.decision);
    }
    if (!offerEligibilitySummary.requirementAvailable || !offerEligibilitySummary.requirementMet) {
      window.alert("The applicant's grade and programme requirement must be verified before issuing a selected offer.");
      return;
    }
    if (!offerPreviewApproved) {
      window.alert("Review and approve the four-page offer document before issuing it.");
      return;
    }
    if (offerForm.terms.trim().length < 30 || offerForm.terms.length > 4000) {
      window.alert("Offer terms must contain between 30 and 4,000 characters.");
      return;
    }
    return runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const programRef = doc(db, "programs", program.id);
      const offerRef = doc(db, "applications", selectedApplication.id, "participant", "offer");
      const assessmentRef = doc(db, "applications", selectedApplication.id, "participant", "assessment");
      const assessmentReviewRef = doc(db, "applications", selectedApplication.id, "assessmentReview", "grade");
      const aidRequestsQuery = query(
        collection(db, "financialAidRequests"),
        where("applicationId", "==", selectedApplication.id),
      );
      const stageReviewsQuery = query(
        collection(db, "applications", selectedApplication.id, "stageReviews"),
        where("stageId", "==", "review"),
      );
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const [aidRequestsQuerySnapshot, stageReviewsQuerySnapshot] = await Promise.all([
        getDocs(aidRequestsQuery),
        getDocs(stageReviewsQuery),
      ]);
      const aidRequestRefs = aidRequestsQuerySnapshot.docs.map((item) => doc(db, "financialAidRequests", item.id));
      const stageReviewRefs = stageReviewsQuerySnapshot.docs.map((item) => item.ref);

      await runTransaction(db, async (transaction) => {
        const [
          applicationSnapshot,
          programSnapshot,
          offerSnapshot,
          assessmentSnapshot,
          assessmentReviewSnapshot,
          aidRequestSnapshots,
          stageReviewSnapshots,
        ] = await Promise.all([
          transaction.get(applicationRef),
          transaction.get(programRef),
          transaction.get(offerRef),
          transaction.get(assessmentRef),
          transaction.get(assessmentReviewRef),
          Promise.all(aidRequestRefs.map((ref) => transaction.get(ref))),
          Promise.all(stageReviewRefs.map((ref) => transaction.get(ref))),
        ]);
        if (!applicationSnapshot.exists() || applicationSnapshot.data().workflowStage !== "offer") {
          throw new Error("This case has moved from offer preparation. Refresh it before issuing an offer.");
        }
        if (!programSnapshot.exists()) {
          throw new Error("The programme pricing record is unavailable. Refresh the case before issuing an offer.");
        }
        const latestReview = stageReviewSnapshots
          .filter((item) => item.exists())
          .map((item) => item.data())
          .sort((left, right) => timestampMillis(right.createdAt) - timestampMillis(left.createdAt))[0];
        if (latestReview?.decision !== "approved") {
          throw new Error("The latest written review for this stage must be approved before an offer can be issued.");
        }
        const assessment = assessmentSnapshot.exists() ? assessmentSnapshot.data() : null;
        const assessmentReview = assessmentReviewSnapshot.exists() ? assessmentReviewSnapshot.data() : null;
        if (assessment?.status !== "completed"
          || assessment?.result !== "pass"
          || assessmentReview?.reviewStatus !== "final"
          || assessmentReview?.result !== "pass") {
          throw new Error("A finalized, passing entrance assessment is required before an offer can be issued.");
        }
        if (offerSnapshot.exists()
          && (offerSnapshot.data().status === "presented"
            || offerSnapshot.data().accepted === true
            || offerSnapshot.data().declined === true)) {
          throw new Error("This offer has already been presented or answered. Do not overwrite its decision record.");
        }

        if (aidRequestSnapshots.some((item) => !item.exists())) {
          throw new Error("A financial-aid request changed while preparing this offer. Refresh the application and retry.");
        }
        const currentProgram = programSnapshot.data();
        const currentApplication = applicationSnapshot.data();
        const currentAidRequests = aidRequestSnapshots.map((item) => ({
          id: item.id,
          ...item.data(),
        })).sort((left, right) => String(left.id).localeCompare(String(right.id)));
        if (currentAidRequests.some((request) => request.applicationId !== selectedApplication.id)) {
          throw new Error("A financial-aid request is linked to a different programme choice. Refresh the case before issuing an offer.");
        }
        const currentAidPlan = prepareOfferAidDecisions(currentAidRequests, offerAidValues, currentProgram);
        if (currentAidPlan.errors.length > 0) {
          throw new Error(currentAidPlan.errors.join(" "));
        }
        const offerFinancials = calculateOfferFinancials(currentProgram, currentAidPlan.requests);
        const aidSummary = summarizeAppliedAid(offerFinancials);
        const paymentDetails = getOfferPaymentDetails(currentProgram);
        const currentSchoolSubjects = getSchoolSubjectSelection(
          currentApplication.sourceFields || {},
          schoolSubjectSelection.selectedMajorSubjects,
        );
        const eligibilitySummary = getOfferEligibilitySummary(
          { ...selectedApplication, ...currentApplication },
          assessmentReview,
          currentProgram,
          websiteCatalogue,
          currentSchoolSubjects.selectedMajorSubjects,
        );
        if (!eligibilitySummary.requirementAvailable
          || !eligibilitySummary.requirementMet
          || eligibilitySummary.compositeScore == null) {
          throw new Error("The applicant must meet the published grade requirement and have a complete school-and-assessment composite before an offer can be issued.");
        }
        const currentPreviewSignature = JSON.stringify({
          offer: {
            ...offerForm,
            ...offerFinancials,
            ...paymentDetails,
            aidSummary,
            aidDecisions: currentAidPlan.requests.map((request) => ({
              id: request.id,
              decision: request.decision || "",
              status: request.status,
              approvedAmount: Number(request.approvedAmount) || 0,
              awardType: request.awardType || "tuition-once-off",
              approvedMonths: request.approvedMonths || null,
            })),
            eligibilitySummary,
            status: "draft",
          },
          application: {
            id: selectedApplication.id,
            reference: currentApplication.reference,
            applicantName: currentApplication.applicantName,
            applicantEmail: currentApplication.applicantEmail,
            programName: currentApplication.programName,
            faculty: currentApplication.faculty,
          },
          program: {
            name: currentProgram.name,
            faculty: currentProgram.faculty,
            cohort: currentProgram.cohort,
          },
        });
        if (currentPreviewSignature !== offerPreviewSignature) {
          throw new Error("Offer details changed after preview approval. Refresh, review the updated document, and approve it again.");
        }
        currentAidPlan.requests.forEach((request) => {
          const requestRef = doc(db, "financialAidRequests", request.id);
          transaction.update(requestRef, {
            status: request.status,
            approvedAmount: request.approvedAmount,
            awardType: request.awardType,
            approvedMonths: request.approvedMonths,
            reviewedAt: serverTimestamp(),
          });
        });
        transaction.set(offerRef, {
          validUntil: offerForm.validUntil,
          terms: offerForm.terms.trim(),
          ...offerFinancials,
          registrationPaid: offerFinancials.registrationFee === 0,
          ...paymentDetails,
          aidSummary,
          eligibilitySummary,
          offerDecision: "selected",
          offerEmailStatus: "pending",
          status: "presented",
          presentedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        transaction.update(applicationRef, {
          workflowStage: "offer",
          lastActiveStage: "offer",
          status: "Offer of study issued",
          offerDecision: "selected",
          offerDecisionAt: serverTimestamp(),
          offerDecisionBy: user.uid,
          updatedAt: serverTimestamp(),
        });
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email,
          action: "offer-presented",
          summary: "Offer of study issued to applicant",
          createdAt: serverTimestamp(),
        });
      });
      const emailResult = await requestOfferEmail(selectedApplication.id, user);
      if (emailResult.emailWarning) window.alert(emailResult.emailWarning);
    }, "Offer issued and emailed to applicant.");
  };

  const recordOfferOutcome = (decision) => {
    if (!["waitlisted", "rejected"].includes(decision)) return;
    if (!selectedApplication || !offerOutcomeReady) {
      window.alert("Add an internal rationale and applicant-facing feedback before recording this offer outcome.");
      return;
    }
    return runAction(async () => {
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const reviewRef = applicationReviewRecord?.id
        ? doc(db, "applications", selectedApplication.id, "stageReviews", applicationReviewRecord.id)
        : null;
      const timelineRef = doc(collection(db, "applications", selectedApplication.id, "timeline"));
      const adminNoteRef = doc(collection(db, "applications", selectedApplication.id, "adminNotes"));
      await runTransaction(db, async (transaction) => {
        const [applicationSnapshot, reviewSnapshot] = await Promise.all([
          transaction.get(applicationRef),
          reviewRef ? transaction.get(reviewRef) : Promise.resolve(null),
        ]);
        if (!applicationSnapshot.exists() || applicationSnapshot.data().workflowStage !== "offer") {
          throw new Error("This case has moved from offer preparation. Refresh it before recording the outcome.");
        }
        if (!reviewSnapshot?.exists() || reviewSnapshot.data().decision !== "approved") {
          throw new Error("The application review is no longer approved. Refresh the case before recording the outcome.");
        }
        transaction.update(applicationRef, {
          ...(decision === "rejected" ? { workflowStage: "unsuccessful" } : {}),
          lastActiveStage: "offer",
          status: decision === "waitlisted" ? "Offer waitlisted" : "Offer rejected",
          offerDecision: decision,
          offerDecisionAt: serverTimestamp(),
          offerDecisionBy: user.uid,
          offerDecisionFeedback: applicantFeedback.trim(),
          ...(decision === "rejected" ? { offerOutcomeEmailStatus: "pending" } : {}),
          updatedAt: serverTimestamp(),
        });
        transaction.set(adminNoteRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email || "Admissions reviewer",
          body: internalNote.trim(),
          createdAt: serverTimestamp(),
        });
        transaction.set(timelineRef, {
          actorUid: user.uid,
          actorName: user.displayName || user.email,
          action: decision === "waitlisted" ? "offer-waitlisted" : "offer-rejected",
          summary: decision === "waitlisted"
            ? `Applicant placed on the offer waitlist. ${applicantFeedback.trim()}`
            : `Applicant application rejected at offer preparation. ${applicantFeedback.trim()}`,
          createdAt: serverTimestamp(),
        });
      });
      if (decision === "rejected") {
        const emailResult = await requestOfferRejectionEmail(selectedApplication.id, false, user);
        if (emailResult.alreadySent) {
          throw new Error("The rejection outcome is recorded and a rejection email was already sent.");
        }
      }
    }, decision === "waitlisted" ? "Offer waitlist decision recorded." : "Offer rejection recorded.");
  };

  const sendOfferEmail = () => {
    if (!selectedApplication || offer?.status !== "presented") return;
    setOfferEmailBusy(true);
    return runAction(async () => {
      const emailResult = await requestOfferEmail(selectedApplication.id, user);
      if (emailResult.emailWarning) window.alert(emailResult.emailWarning);
    }, "Offer email sent to applicant.")
      .finally(() => setOfferEmailBusy(false));
  };

  const beginRegistration = () => {
    if (activeStage !== "offer" || offer?.accepted !== true || !applicationReviewApproved) {
      window.alert("Confirm the applicant's accepted offer before starting the registration handoff.");
      return;
    }
    return runAction(async () => {
      const batch = writeBatch(db);
      batch.update(doc(db, "applications", selectedApplication.id), {
        workflowStage: "enrolled",
        status: "Registration in progress",
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(collection(db, "applications", selectedApplication.id, "timeline")), {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "registration-handoff-started",
        summary: "Admissions has recorded the registration handoff. Registration and orientation details will be communicated separately.",
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    }, "Registration handoff recorded.");
  };

  const offerDeclined = activeStage === "offer" && offer?.declined === true;
  const terminalWorkflow = ["unsuccessful", "forfeited"].includes(activeStage) || offerDeclined;
  const stageFilterLabel = APPLICATION_QUEUE_STAGES.find((item) => item.id === stageFilter)?.label || "All stages";
  const offerManagementPanel = (
    <section className="panel case-offer-card" id="offer-management">
      <PanelHeading
        eyebrow={offer?.status === "presented" ? "OFFER RECORD" : "OFFER MANAGEMENT"}
        title={offer?.status === "presented" ? "Issued offer of study" : "Prepare an offer of study"}
      />
      {offer?.status === "presented" ? (
        <div className="offer-issued-summary">
          <div className={offer.accepted ? "success-callout" : "case-reconciliation-note"} role="status">
            {offer.accepted
              ? `Applicant accepted this offer on ${formatDate(offer.acceptedAt)}.`
              : offer.declined
                ? `Applicant declined this offer on ${formatDate(offer.declinedAt)}.`
                : `Offer issued on ${formatDate(offer.presentedAt)}. Waiting for the applicant's response.`}
          </div>
          <div className="offer-email-status-row">
            <Readback label="Offer email delivery" value={humanize(offer.offerEmailStatus || "pending")} />
            {!offer.accepted && !offer.declined && (
              <button
                type="button"
                className="button button-outline"
                onClick={sendOfferEmail}
                disabled={offerEmailBusy}
              >
                <Send size={15} /> {offerEmailBusy ? "Sending…" : offer.offerEmailStatus === "sent" ? "Resend offer email" : "Send offer email"}
              </button>
            )}
          </div>
          <div className="readback-grid offer-cost-grid">
            <Readback label="Programme tuition" value={formatMoney(offer.totalProgramCost)} />
            {Number(offer.approvedSupportAmount) > 0 && <Readback label="Tuition support" value={`−${formatMoney(offer.approvedSupportAmount)}`} />}
            {Number(offer.monthlySupportAmount) > 0 && <Readback label="Monthly tuition support" value={`${formatMoney(offer.monthlySupportAmount)} across ${offer.monthlySupportMonths || 0} month(s)`} />}
            <Readback label="Net tuition payable" value={formatMoney(offer.netTuition ?? offer.totalProgramCost)} />
            {Number(offer.registrationWaiverAmount) > 0 && <Readback label="Registration discount / waiver" value={`−${formatMoney(offer.registrationWaiverAmount)}`} />}
            {Number(offer.grossRegistrationFee) > Number(offer.registrationFee) && <Readback label="Registration fee before support" value={formatMoney(offer.grossRegistrationFee)} />}
            <Readback label="Registration fee" value={formatMoney(offer.registrationFee)} />
            <Readback label="Maximum monthly instalment" value={formatMoney(offer.monthlyInstallment)} />
            <Readback label="Total payable" value={formatMoney(offer.totalPayable)} />
            {offer.durationMonths && <Readback label="Instalment term" value={`${offer.durationMonths} months · final instalment ${formatMoney(offer.finalInstallment)}`} />}
            <Readback label="Offer valid until" value={formatDate(offer.validUntil)} />
            <Readback label="Terms & conditions" value={offer.terms} />
          </div>
          {Array.isArray(offer.paymentSchedule) && offer.paymentSchedule.length > 0 && <details className="offer-payment-schedule"><summary>View monthly payment schedule</summary><div className="table-scroll"><table><thead><tr><th>Month</th><th>Tuition before aid</th><th>Monthly support</th><th>Amount due</th></tr></thead><tbody>{offer.paymentSchedule.map((installment) => <tr key={installment.month}><td>{installment.month}</td><td>{formatMoney(installment.grossAmount)}</td><td>{formatMoney(installment.supportAmount)}</td><td>{formatMoney(installment.amount)}</td></tr>)}</tbody></table></div></details>}
        </div>
      ) : (
        <form className="form-stack" onSubmit={presentOffer}>
          <OfferEligibilityAnalysis
            program={program}
            eligibility={offerEligibilityDisplay}
            schoolSubjects={schoolSubjectSelection}
            selectedMajorSubjects={schoolSubjectSelection.selectedMajorSubjects}
            onMajorSubjectsChange={setSelectedMajorSubjects}
            financialAidRequested={selectedApplication?.financialAidRequested === true}
            assessmentReview={assessmentReview}
            reviewApproved={applicationReviewApproved}
            assessmentPassed={assessmentPassed}
            aidRequests={offerAidPlan.requests}
            aidDraft={offerAidValues}
            onAidDraftChange={updateOfferAidDraft}
            canEditAid={offerDecisionReady && offerForm.decision === "selected"}
            aidDecisionErrors={offerAidPlan.errors}
            aidSummary={offerAidSummary}
          />
          <label>Offer outcome
            <select
              value={offerForm.decision}
              disabled={!offerDecisionReady}
              onChange={(event) => setOfferForm({ ...offerForm, decision: event.target.value })}
            >
              <option value="selected">Selected · prepare formal offer</option>
              <option value="waitlisted">Waitlisted · no offer email</option>
              <option value="rejected">Rejected · email applicant</option>
            </select>
          </label>
          {offerForm.decision !== "selected" ? (
            <div className="case-reconciliation-note" role="status">
              {offerForm.decision === "waitlisted"
                ? "This records a waitlist outcome only. It does not create an offer document or send the selected-offer email."
                : "This records a rejected outcome, closes this programme choice, and sends the applicant a programme-specific rejection notice. It does not create an offer document."}
              <StageDecisionFields
                internalNote={internalNote}
                applicantFeedback={applicantFeedback}
                updateDecisionDraft={updateDecisionDraft}
                applicationId={selectedApplication?.id}
                disabled={!offerDecisionReady}
              />
              <button
                type="button"
                className="button button-outline top-space"
                disabled={!offerOutcomeReady}
                onClick={() => recordOfferOutcome(offerForm.decision)}
              >
                Record {offerForm.decision} outcome
              </button>
            </div>
          ) : (
            <>
          <div className="readback-grid offer-cost-grid">
            <Readback label="Programme tuition · catalogue" value={program ? formatMoney(program.programCost) : "Unavailable"} />
            <Readback label="Registration fee · catalogue" value={program ? formatMoney(program.registrationFee) : "Unavailable"} />
            <Readback label="Monthly instalment · catalogue" value={program ? formatMoney(program.monthlyInstallment) : "Unavailable"} />
          </div>
          {offerFinancialPreview && <div className="case-reconciliation-note" role="status">
            <strong>Provisional offer calculation</strong>
            <span>Tuition support {formatMoney(offerFinancialPreview.approvedSupportAmount)} · registration support {formatMoney(offerFinancialPreview.registrationWaiverAmount)} · total payable {formatMoney(offerFinancialPreview.totalPayable)}.</span>
            {offerFinancialPreview.paymentSchedule.length > 0 && <span>Maximum monthly amount due: {formatMoney(offerFinancialPreview.monthlyInstallment)} over {offerFinancialPreview.durationMonths} month(s); the offer will include each month’s support-adjusted amount.</span>}
            <small>Each aid decision is saved atomically with the selected offer; pending requests must be resolved first.</small>
          </div>}
          {!program && <p className="notice notice-error">Offer pricing is unavailable until this application is linked to a programme record.</p>}
          {!offerPreparationAllowed && <p className="case-reconciliation-note" role="status">
            A selected offer cannot be issued yet. Missing or unmet checks: {offerPreparationGaps.join("; ") || "offer preview approval"}. Waitlist and rejection outcomes remain available. Catalogue prices are read-only.
          </p>}
          <fieldset className="offer-form-fields" disabled={!offerPreparationAllowed}>
            <label>Offer valid until<input type="date" required min={new Date().toISOString().slice(0, 10)} value={offerForm.validUntil} onChange={(event) => setOfferForm({ ...offerForm, validUntil: event.target.value })} /></label>
            <label>Terms & conditions<textarea rows="8" required minLength={30} maxLength={4000} value={offerForm.terms} onChange={(event) => setOfferForm({ ...offerForm, terms: event.target.value })} /></label>
          </fieldset>
          <div className="inline-actions">
            <button type="button" className="button button-outline" disabled={!offerCanPreview} onClick={openOfferPreview}>
              <FileText size={15} /> {offerPreviewApproved ? "Reopen offer preview" : "Preview offer document"}
            </button>
            <button className="button button-primary" type="submit" disabled={!offerReadyToIssue}>Issue offer to applicant <Send size={16} /></button>
          </div>
          {offerPreviewOpen && offerPreviewRecord && (
            <OfferDocumentView
              offer={offerPreviewRecord}
              application={selectedApplication}
              program={program}
              eligibilitySummary={offerEligibilitySummary}
              isPreview
              previewApproved={offerPreviewApproved}
              onApprovePreview={setOfferPreviewApproved}
            />
          )}
            </>
          )}
        </form>
      )}
    </section>
  );

  return (
    <div className="page-stack application-progress-page">
      <div className="page-intro">
        <div>
          <p className="eyebrow">ADMISSIONS WORKSPACE</p>
          <h2>Application progress</h2>
          <p>Select a programme and application stage to open a focused work queue, then choose a current case or a prior review.</p>
        </div>
        <span className="count-pill">{queueApplications.length} in queue · {applications.length} total</span>
      </div>
      <section className="panel case-selector">
        <div className="case-selector-heading">
          <div>
            <p className="eyebrow">WORK QUEUE</p>
            <h3>Filter applications</h3>
          </div>
          <p className="muted">Programme filters include the full Programs & criteria catalogue, even when a programme has no applications yet.</p>
        </div>
        <div className="case-selector-fields">
          <label htmlFor="application-program-filter">Programme
            <select id="application-program-filter" value={programFilter} onChange={(event) => setProgramFilter(event.target.value)}>
              <option value="all">All programmes</option>
              {programmeOptions.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name} · {programmeCaseCounts[item.id] || 0}
                </option>
              ))}
              {hasUnassignedApplications && <option value="unassigned">Unassigned / unmatched programme</option>}
            </select>
          </label>
          <div className="case-queue-summary" aria-live="polite">
            <strong>{queueApplications.length}</strong>
            <span>{queueApplications.length === 1 ? "case" : "cases"} · {stageFilterLabel}</span>
          </div>
        </div>
        <div className="application-stage-filter">
          <span className="application-stage-filter-label">Application stage</span>
          <div className="application-stage-filter-options" role="group" aria-label="Filter by application stage">
            {APPLICATION_QUEUE_STAGES.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`stage-filter-button ${stageFilter === item.id ? "active" : ""}`}
                aria-pressed={stageFilter === item.id}
                onClick={() => {
                  setStageFilter(item.id);
                  setStageViewMode("pending");
                }}
              >
                <span>{item.label}</span>
                <strong>{stageCounts[item.id] || 0}</strong>
              </button>
            ))}
          </div>
        </div>
      </section>
      <section className="panel case-queue-panel">
        <div className="case-queue-toolbar">
          <PanelHeading
            eyebrow={`${queueApplications.length} ${stageViewMode === "reviewed" ? "REVIEWED" : "CURRENT"} CASE${queueApplications.length === 1 ? "" : "S"}`}
            title={stageFilter === "all" ? "Applications in this queue" : `${stageFilterLabel} workspace`}
          />
          {stageFilter !== "all" && (
            <div className="case-history-toggle" role="group" aria-label="Select current or reviewed applications">
              <button type="button" className={stageViewMode === "pending" ? "active" : ""} aria-pressed={stageViewMode === "pending"} onClick={() => setStageViewMode("pending")}>Current applications</button>
              <button type="button" className={stageViewMode === "reviewed" ? "active" : ""} aria-pressed={stageViewMode === "reviewed"} onClick={() => setStageViewMode("reviewed")}>Reviewed records</button>
            </div>
          )}
        </div>
        {stageReviewHistoryState.error && <div className="case-action-error" role="alert">{stageReviewHistoryState.error}</div>}
        {queueApplications.length ? (
          <div className="case-queue-table">
            <div className="case-queue-columns" aria-hidden="true">
              <span>Application ID</span><span>Surname</span><span>Name</span><span>Programme</span>
            </div>
            {queueApplications.map((application) => {
              const { firstName, surname } = getApplicantNameParts(application);
              const applicationProgram = programs.find((item) => item.id === application.programId)
                || programs.find((item) => !application.programId
                  && String(item.name || "").trim().toLowerCase() === String(application.programName || "").trim().toLowerCase());
              return (
                <button
                  type="button"
                  key={application.id}
                  className={`case-queue-item ${selectedApplication?.id === application.id ? "selected" : ""}`}
                  aria-pressed={selectedApplication?.id === application.id}
                  aria-label={`Open application ${application.id}, ${surname || "surname not recorded"}, ${firstName || application.applicantName || "name not recorded"}, ${application.programName || applicationProgram?.name || "programme not assigned"}`}
                  onClick={() => setSelectedApplicationId(application.id)}
                >
                  <span className="case-queue-cell case-queue-id" data-label="Application ID">{application.id}</span>
                  <span className="case-queue-cell" data-label="Surname">{surname || "—"}</span>
                  <span className="case-queue-cell" data-label="Name">
                    {firstName || application.applicantName || application.applicantEmail || "Unnamed applicant"}
                    {application.applicantEmail && <small>{application.applicantEmail}</small>}
                  </span>
                  <span className="case-queue-cell" data-label="Programme">{application.programName || applicationProgram?.name || "Unassigned programme"}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={ClipboardList}
            title={applications.length ? "No cases match these filters" : "No application records"}
            body={applications.length ? "Choose another programme or stage to see its cases." : "Use Sync website applications or add an applicant record to populate this queue."}
          />
        )}
      </section>
      {selectedApplication && isHistoricalView ? (
        <HistoricalStageReviewView
          application={selectedApplication}
          stageId={stageFilter}
          review={historicalReview}
        />
      ) : selectedApplication && (
        <>
          <section className="panel case-summary">
            <div className="case-header">
              <div>
                <p className="eyebrow">APPLICATION {selectedApplication.id}</p>
                <h3>{selectedApplication.applicantName || selectedApplication.applicantEmail || "Unnamed applicant"}</h3>
                <p>{selectedApplication.applicantEmail} · {selectedApplication.programName}{selectedApplication.cohort ? ` · ${selectedApplication.cohort}` : ""}</p>
              </div>
              <div className="case-statuses">
                <span className={`status-pill ${terminalWorkflow ? "status-neutral" : "status-pending"}`}>
                  {offerDeclined ? "Offer declined" : APPLICATION_STAGE_LABELS[activeStage] || "Initial screening"}
                </span>
              </div>
            </div>
            {terminalWorkflow && <p className="case-terminal-status" role="status">This application is closed.</p>}
            <ProgrammeChoicesNotice application={selectedApplication} choices={linkedProgrammeChoices} />
            {STAGE_ORDER.includes(activeStage) && (
              <AdminStageJourney
                application={selectedApplication}
                activeStage={activeStage}
                stageReviewRecords={stageReviewRecords}
                onSelectStage={openAdminJourneyStage}
              />
            )}
            {bundleStageMismatch && (
              <div className="case-reconciliation-note bundle-progress-mismatch" role="status">
                <strong>Bundled choices are at different workflow stages.</strong>
                {[selectedApplication, ...linkedProgrammeChoices].map((choice) => (
                  <span key={choice.id}>{choice.programName || "Programme"} · {APPLICATION_STAGE_LABELS[choice.workflowStage] || "Initial screening"}</span>
                ))}
                <span>Shared screening and assessment progress should move together. Programme eligibility is still reviewed separately when each offer is prepared.</span>
                {activeStage === "review" && (
                  <button
                    className="button button-outline"
                    type="button"
                    onClick={reconcileBundleProgress}
                    disabled={bundleReconcileBusy || !canReconcileBundleProgress}
                  >
                    {bundleReconcileBusy ? "Reconciling..." : "Reconcile shared progress"}
                  </button>
                )}
                {bundleReconcileFeedback.applicationId === selectedApplication.id && bundleReconcileFeedback.message && (
                  <span className="case-action-error" role="alert">{bundleReconcileFeedback.message}</span>
                )}
              </div>
            )}
          </section>
          {activeStage === "affordability" && !program && (
            <section className="panel">
              <PanelHeading eyebrow="PROGRAMME RECONCILIATION" title="Link this case to configured pricing" />
              <div className="case-reconciliation-note" role="status">
                <strong>No configured programme matches this application.</strong>
                <span>Website programme: {selectedApplication.programName || "not recorded"}{selectedApplication.faculty ? ` · ${selectedApplication.faculty}` : ""}.</span>
                <span>{programs.length
                  ? "If its programme and pricing record already exists, select that exact record below. Linking does not change its configured fees."
                  : "Add the programme and its pricing in Programs & criteria first, then return here to link it."}</span>
              </div>
              {programs.length > 0 && (
                <form className="form-grid top-space" onSubmit={linkApplicationProgramme}>
                  <label className="full-span">Configured programme and fees
                    <select
                      value={programmeLinkId}
                      onChange={(event) => setProgrammeLinkDraft({
                        applicationId: selectedApplication.id,
                        programId: event.target.value,
                      })}
                      required
                    >
                      <option value="">Select the matching configured programme</option>
                      {programmeOptions.map((item) => (
                        <option value={item.id} key={item.id}>
                          {item.name} · {item.faculty} · tuition {formatMoney(item.programCost)} · registration {formatMoney(item.registrationFee)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="full-span">
                    <button className="button button-primary" type="submit" disabled={!programmeLinkId || programmeLinkBusy || stageReviewBusy}>
                      Link programme and pricing <Check size={16} />
                    </button>
                    <p className="field-note">For linked programme choices, reconcile each application case against its own configured programme record.</p>
                  </div>
                </form>
              )}
            </section>
          )}
          {activeStage === "screening" && (
            <section className="panel case-review-card">
              <PanelHeading eyebrow="INITIAL SCREENING" title="Five-aspect eligibility check" />
              <div className="soft-note"><CircleHelp size={17} /> This score is decision support only. It must not automatically reject or approve an applicant.</div>
              <label className="assessment-assignment" htmlFor="assessment-assignment">Entrance assessment
                <select
                  id="assessment-assignment"
                  value={assessmentBand}
                  onChange={(event) => {
                    setInvitationError("");
                    setAssessmentBandDraft({ applicationId: selectedApplication.id, value: event.target.value });
                  }}
                  disabled={activeStage !== "screening"}
                  aria-describedby="assessment-assignment-help"
                >
                  <option value="">Select the assessment for this learner's grade</option>
                  {ASSESSMENT_BANDS.map((band) => <option value={band.id} key={band.id}>{band.label}</option>)}
                </select>
                <small id="assessment-assignment-help">Choose the assessment that matches the learner's current grade. Save this assignment with the review before issuing access.</small>
              </label>
              <div className="score-list" role="group" aria-label="Five pre-review criteria">
                {criteria.map((criterion) => (
                  <label className="score-row" key={criterion.id}>
                    <span>{criterion.label}<small>{criterion.weight}% weight</small></span>
                    <select
                      value={scores[criterion.id] ?? ""}
                      aria-label={`${criterion.label} rating`}
                      onChange={(event) => {
                        setInvitationError("");
                        setScoreDraft({
                          applicationId: selectedApplication.id,
                          values: { ...scores, [criterion.id]: event.target.value === "" ? "" : Number(event.target.value) },
                        });
                      }}
                      disabled={activeStage !== "screening"}
                    >
                      <option value="">Not scored</option>
                      {[0, 1, 2, 3, 4, 5].map((score) => <option value={score} key={score}>{score} / 5</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div className="score-result" aria-live="polite">
                <span>Weighted pre-review rating<br /><small>{recommendation} · threshold {softReviewThreshold}</small></span>
                <strong>{currentScore ?? "—"}<small>/100</small></strong>
              </div>
              <div className="review-save-row">
                {activeStage === "screening" ? (
                  <>
                    <button type="button" className="button button-outline" onClick={saveScreening}>Save review and assessment <Check size={16} /></button>
                    <span className={reviewSaved && assessmentAssigned ? "save-state ready" : "save-state"}>
                      {reviewSaved && assessmentAssigned ? "Saved and ready for decision" : "Unsaved changes or missing assignment"}
                    </span>
                  </>
                ) : (
                  <span className="case-reconciliation-note" role="note">This screening record is read-only after the case advances.</span>
                )}
              </div>
            </section>
          )}
          {["assessment", "affordability"].includes(activeStage) && (
            <div className="content-grid case-followup-grid">
            {activeStage === "assessment" && (
              <section className="panel case-assessment-card">
              <PanelHeading eyebrow="ASSESSMENT MANAGEMENT" title="Booking and access" />
              <div className="soft-note"><CalendarDays size={17} /> Applicant booking: {humanize(assessment?.status || "Not scheduled")}{assessment?.date ? ` · ${formatDate(assessment.date)} ${assessment.time || ""}` : ""}</div>
              {assessment?.sharedAssessmentApplicationId && assessment.sharedAssessmentApplicationId !== selectedApplication.id && <div className="info-callout"><CheckCircle2 size={17} /> This is a shared assessment for both programme choices. Booking and result changes are managed from application {assessment.sharedAssessmentApplicationId}.</div>}
              {assessment?.status === "scheduled" && (
                <button type="button" className="button button-outline top-space" onClick={resendAssessmentTicket} disabled={ticketBusy || !assessmentOwnedByCase}>
                  {ticketBusy ? "Sending ticket..." : "Send / resend QR assessment ticket"} <Send size={15} />
                </button>
              )}
              {assessmentReview && (
                <div className="soft-note top-space">
                  <ShieldCheck size={17} />
                  {assessmentReview.reviewStatus === "final"
                    ? `Result finalized: ${humanize(assessmentReview.result)} · ${assessmentReview.gradeAggregate}`
                    : `Private mark draft: ${humanize(assessmentReview.result)} · ${assessmentReview.gradeAggregate}. Not visible to the applicant.`}
                </div>
              )}
              {assessmentBookingPending && assessmentOwnedByCase ? (
                <>
                  <p className="field-note">Confirming this appointment sends the applicant their secure assessment email. Do not enter an outcome here; result review is available only after the applicant submits the test.</p>
                  <form className="form-stack" onSubmit={saveAssessment}>
                    <fieldset className="assessment-form-fields">
                      <label>Confirmed appointment date<input type="date" value={assessmentForm.date || assessment?.date || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, date: event.target.value })} required /></label>
                      <label>Time<input type="time" value={assessmentForm.time || assessment?.time || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, time: event.target.value })} required /></label>
                      <label>Venue or online session details<input value={assessmentForm.venue || assessment?.venue || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, venue: event.target.value })} maxLength={200} required /></label>
                    </fieldset>
                    <button className="button button-primary" type="submit" disabled={!assessmentOwnedByCase}>
                      {assessment?.status === "retake-available" ? "Confirm retake & email access link" : "Confirm booking & email access link"} <Send size={16} />
                    </button>
                  </form>
                </>
              ) : (
                <div className="assessment-booking-followup">
                  <p className="case-reconciliation-note" role="status">
                    {assessment?.status === "scheduled"
                      ? "Booking is confirmed. The applicant can receive the assessment link now; grade and pass/fail review must wait until a submitted attempt is available."
                      : assessment?.status === "retake-available"
                        ? "A retake is available. The applicant must request it before a new booking can be confirmed."
                          : "Open assessment settings to inspect this applicant's test booking, attempts and review history."}
                  </p>
                  {["scheduled", "completed", "retake-available"].includes(assessment?.status) && assessmentOwnedByCase && (
                    <button type="button" className="button button-outline" onClick={() => onOpenAssessmentSettings(selectedApplication.id)}>
                      Open assessment settings <Settings2 size={16} />
                    </button>
                  )}
                </div>
              )}
              </section>
            )}
            {activeStage === "affordability" && (
              <section className="panel case-affordability-card">
              <PanelHeading eyebrow="APPLICANT DECLARATION" title="Affordability review" />
              {finance ? (
                <>
                  <div className="readback-grid">
                    <Readback label="Affordability" value={humanize(finance.affordability)} />
                    <Readback label="Fee responsibility" value={finance.responsibleParty} />
                    <Readback label="Preferred payment option" value={humanize(finance.preferredMethod)} />
                    <Readback label="Monthly capacity" value={formatMoney(finance.monthlyCapacity)} />
                    <Readback label="Applicant notes" value={finance.notes} />
                  </div>
                  {finance.proofPath && <button type="button" className="button button-outline top-space" onClick={() => downloadPrivateFile(finance.proofPath, finance.proofFileName)}><ArrowDownToLine size={16} /> Download proof</button>}
                  {hasFundingInterest && (
                    <div className="funding-referral-panel">
                      <div className="soft-note"><HandCoins size={17} /> {selectedApplication.fundingReferral?.status === "forwarded" ? `Forwarded to ${selectedApplication.fundingReferral.sheetName} on ${formatDate(selectedApplication.fundingReferral.forwardedAt)}.` : "Funding handoff requires a submitted affordability declaration and any programme-required proof."}</div>
                      {linkedAidRequests.map((request) => <p className="page-footnote" key={request.id}>Applicant funding request: {formatMoney(request.requestedAmount)} · {request.reason}</p>)}
                      {selectedApplication.fundingReferral?.status !== "forwarded" && <button type="button" className="button button-outline" onClick={forwardFinancialAid} disabled={!fundingReady || fundingBusy}>{fundingBusy ? "Forwarding..." : "Forward to funding department"} <ArrowRight size={16} /></button>}
                      {!fundingReady && selectedApplication.fundingReferral?.status !== "forwarded" && <p className="field-note">Waiting for the applicant’s affordability declaration, financial-aid interest, and required evidence.</p>}
                    </div>
                  )}
                </>
              ) : <p className="muted">The applicant has not submitted an affordability declaration.</p>}
              <label className="checkbox-label case-proof-setting"><input type="checkbox" checked={Boolean(selectedApplication.financialProofRequired ?? program?.financialProofRequired)} disabled={!["screening", "affordability"].includes(activeStage)} onChange={(event) => runAction(async () => {
                await updateDoc(doc(db, "applications", selectedApplication.id), {
                  financialProofRequired: event.target.checked,
                  updatedAt: serverTimestamp(),
                });
                await addTimelineEvent({
                  applicationId: selectedApplication.id,
                  actorUid: user.uid,
                  actorName: user.displayName || user.email,
                  action: "proof-requirement-updated",
                  summary: `Financial proof ${event.target.checked ? "required" : "not required"} for this applicant`,
                });
              }, "Applicant proof requirement updated.")} /> Require proof for this application</label>
              </section>
            )}
            </div>
          )}
          {STAGE_REVIEW_METRICS[activeStage] && (
            <StageReviewMetrics
              key={`${selectedApplication.id}:${activeStage}:${latestStageReview?.id || "new"}`}
              stage={activeStage}
              program={program}
              financialAidRequested={selectedApplication.financialAidRequested === true}
              review={latestStageReview}
              aidRequests={linkedAidRequests}
              internalNote={internalNote}
              applicantFeedback={applicantFeedback}
              updateDecisionDraft={updateDecisionDraft}
              awardDraft={awardDraft.applicationId === selectedApplication.id ? awardDraft.values : null}
              onAwardChange={(requestId, field, value) => setAwardDraft((current) => ({
                applicationId: selectedApplication.id,
                values: {
                  ...(current.applicationId === selectedApplication.id
                    ? current.values
                    : Object.fromEntries(linkedAidRequests.map((request) => [request.id, getAidAwardDraft(request)]))),
                  [requestId]: {
                    ...(current.applicationId === selectedApplication.id
                      ? current.values[requestId] || getAidAwardDraft(linkedAidRequests.find((request) => request.id === requestId) || {})
                      : getAidAwardDraft(linkedAidRequests.find((request) => request.id === requestId) || {})),
                    [field]: value,
                  },
                },
              }))}
              busy={stageReviewBusy}
              onSave={saveStageReview}
            />
          )}
          {!terminalWorkflow && <section className="panel stage-action-panel" id="admin-current-stage-workspace" tabIndex="-1">
            <PanelHeading eyebrow="FINAL DECISION" title={`${APPLICATION_STAGE_LABELS[activeStage] || "Application"} next step`} />
            <p className="field-note">{activeStage === "offer"
              ? "Review the programme eligibility analysis, assessment, and aid record before recording an outcome. A selected offer remains gated by every required check."
              : activeStage === "review" && applicationReviewApproved
                ? "The application review is approved. Continue to the dedicated Offer of study stage to review eligibility and record the programme outcome."
                : "Complete and save the criteria, checklist, written evaluation, and rationale above before taking a stage action."}</p>
            {invitationError && <div className="case-action-error" role="alert" aria-live="assertive"><strong>Action not completed</strong><span>{invitationError}</span></div>}
            {invitationAlreadySent && activeStage === "screening" && !selectedApplication.applicantUid && (
              <div className="case-reconciliation-note" role="status">
                The earlier invitation was recorded, but the case remained in pre-review. Resending will revoke the earlier link and advance the case to affordability.
              </div>
            )}
            {activeStage === "screening" && (
              selectedApplication.applicantUid ? (
                <p className="case-reconciliation-note" role="status">This applicant has already activated portal access.</p>
              ) : canResendInvitation ? (
                <div className="review-decision-actions">
                  <button type="button" className="button button-primary full-button" onClick={() => sendAccessInvitation("resend")} disabled={invitationBusy || !reviewSaved || !assessmentAssigned || !applicantEmailValid || !stageReviewApproved}>
                    {invitationBusy ? "Sending fresh link..." : "Resend activation link"} <ArrowRight size={16} />
                  </button>
                  <p className="field-note">A fresh 72-hour link will be sent; the prior link is revoked.</p>
                </div>
              ) : (
                <div className="review-decision-actions">
                  <button type="button" className="button button-primary full-button" onClick={() => sendAccessInvitation("approved")} disabled={invitationBusy || !invitationReady}>
                    {invitationBusy ? "Sending invitation..." : "Approve & email setup link"} <ArrowRight size={16} />
                  </button>
                  <button type="button" className="button button-outline full-button" onClick={() => sendAccessInvitation("waitlisted")} disabled={invitationBusy || !invitationReady}>
                    Waitlist & email setup link <ArrowRight size={16} />
                  </button>
                  {canRecordUnsuccessful && <button type="button" className="button button-outline full-button" onClick={markUnsuccessful} disabled={!internalNote.trim() || !applicantFeedback.trim()}>Mark application unsuccessful</button>}
                </div>
              )
            )}
            {activeStage === "affordability" && (
              <div className="review-decision-actions">
                <button type="button" className="button button-primary full-button" onClick={approveAffordability} disabled={!canApproveAffordability || !internalNote.trim() || !applicantFeedback.trim()}>
                  Approve affordability & open assessment booking <ArrowRight size={16} />
                </button>
                {canRecordUnsuccessful && <button type="button" className="button button-outline full-button" onClick={markUnsuccessful} disabled={!internalNote.trim() || !applicantFeedback.trim()}>Mark application unsuccessful</button>}
                {!affordabilitySubmitted && <p className="field-note">The learner must submit their declaration before this stage can be approved or declined.</p>}
                {affordabilitySubmitted && proofRequired && !finance?.proofPath && <p className="field-note">Required proof is missing; review cannot be approved yet.</p>}
              </div>
            )}
            {activeStage === "assessment" && (
              <div className="review-decision-actions">
                {assessmentReview?.reviewStatus === "draft" && <button type="button" className="button button-primary full-button" onClick={finalizeAssessmentResult}>Review submitted attempt <ArrowRight size={16} /></button>}
                {assessmentFailureDeclineReady && <button type="button" className="button button-outline full-button" onClick={markUnsuccessful} disabled={!canRecordUnsuccessful || !internalNote.trim() || !applicantFeedback.trim()}>Close unsuccessful assessment</button>}
                {assessment?.status === "retake-available" && <p className="case-reconciliation-note">The programme allows a retake. Keep this case in assessment while the learner decides whether to request it.</p>}
              </div>
            )}
            {activeStage === "review" && (
              <div className="review-decision-actions">
                {applicationReviewApproved && <button type="button" className="button button-primary full-button" onClick={continueToOfferPreparation} disabled={isHistoricalView}>
                  Continue to Offer of study <ArrowRight size={16} />
                </button>}
                <button type="button" className="button button-outline full-button" onClick={markUnsuccessful} disabled={!canRecordUnsuccessful || !internalNote.trim() || !applicantFeedback.trim()}>
                  Mark application unsuccessful
                </button>
              </div>
            )}
            {activeStage === "offer" && (
              <div className="review-decision-actions">
                <div className="case-reconciliation-note" role="status">
                  {offer?.accepted
                    ? "The learner accepted this offer. Record the registration handoff; this action does not send a registration email."
                    : offer?.declined
                      ? "The learner declined this offer. Other programme choices remain active."
                      : offer?.status === "presented"
                        ? "Waiting for the learner to accept or decline. This decision belongs to the applicant."
                        : selectedApplication?.offerDecision === "waitlisted"
                          ? "This application is waitlisted. Revisit the outcome only when admissions has a new decision."
                          : "Review the eligibility analysis and record a selected offer, waitlist, or rejection outcome."}
                </div>
                {offer?.accepted && (
                  <button type="button" className="button button-primary full-button" onClick={beginRegistration}>
                    Record registration handoff <ArrowRight size={16} />
                  </button>
                )}
              </div>
            )}
            {activeStage === "enrolled" && <p className="case-reconciliation-note">The offer was accepted. Continue the registration and orientation process through the institution's existing process.</p>}
            {terminalWorkflow && <p className="case-reconciliation-note">This case is closed; review its private notes and activity trail for the decision record.</p>}
          </section>}
          {activeStage === "offer" && offerManagementPanel}
        </>
      )}
    </div>
  );
}

function OfferEligibilityAnalysis({
  program,
  eligibility,
  schoolSubjects,
  selectedMajorSubjects,
  onMajorSubjectsChange,
  financialAidRequested,
  assessmentReview,
  reviewApproved,
  assessmentPassed,
  aidRequests,
  aidDraft,
  onAidDraftChange,
  canEditAid,
  aidDecisionErrors,
  aidSummary,
}) {
  const schoolRecordsComplete = eligibility.schoolRecords.length === 5 && eligibility.schoolScore != null;
  const majorSelectionComplete = selectedMajorSubjects.length === 3;
  const coreSubjectsComplete = schoolSubjects.hasEnglish && schoolSubjects.hasMathematics;
  const assessmentSectionsComplete = eligibility.assessmentSections.length === 3 && eligibility.assessmentScore != null;
  const checks = [
    { label: "Application review signed off", complete: reviewApproved },
    { label: "Entrance assessment finalized with a pass", complete: assessmentPassed },
    { label: "Published programme grade requirement met", complete: eligibility.requirementAvailable && eligibility.requirementMet },
    { label: "English and Mathematics / Maths Literacy available", complete: coreSubjectsComplete },
    { label: "Three declared major subjects selected", complete: majorSelectionComplete },
    { label: "Five selected school results calculated", complete: schoolRecordsComplete },
    { label: "Three scored entrance-assessment sections available", complete: assessmentSectionsComplete },
    { label: "Composite score calculated", complete: eligibility.compositeScore != null },
  ];
  const aidHasApprovedRequest = aidRequests.some((request) => (
    ["approved", "partially-approved"].includes(request.status)
    && Number(request.approvedAmount ?? (request.status === "approved" ? request.requestedAmount : 0)) > 0
  ));
  const gradeBand = eligibility.requiredGrade == null
    ? "Not published"
    : `Grades ${eligibility.requiredGrade}${eligibility.maximumGrade == null ? "+" : `–${eligibility.maximumGrade}`}`;
  const assessmentDecision = assessmentReview?.result
    ? `${humanize(assessmentReview.result)} · ${humanize(assessmentReview.reviewStatus || "not finalized")}`
    : "No finalized result";

  return (
    <section className="offer-eligibility-analysis" aria-label="Offer eligibility analysis">
      <header>
        <div>
          <span className="eyebrow">ADMINISTRATIVE REVIEW</span>
          <h3>Programme eligibility &amp; score analysis</h3>
        </div>
        <span className="case-reconciliation-note">{eligibility.requirementSource}</span>
      </header>
      <div className="readback-grid offer-cost-grid">
        <Readback label="Programme" value={eligibility.programmeName || program?.name || "Unavailable"} />
        <Readback label="Faculty" value={eligibility.facultyName || program?.faculty || "Not recorded"} />
        <Readback label="Published grade band" value={gradeBand} />
        <Readback label="Applicant grade" value={eligibility.currentGrade == null ? "Not available" : `Grade ${eligibility.currentGrade}`} />
        <Readback label="Assessment decision" value={assessmentDecision} />
      </div>
      <div className="offer-score-calculations">
        <article>
          <span>School mark</span>
          <strong>{eligibility.schoolScore == null ? "Incomplete" : `${eligibility.schoolScore.toFixed(2)} / 100`}</strong>
          <small>{schoolRecordsComplete ? "English + Maths/MATLit + selected 3 majors ÷ 5" : `Core subjects plus 3 selected majors · ${selectedMajorSubjects.length}/3 selected`}</small>
        </article>
        <article>
          <span>Entrance assessment</span>
          <strong>{eligibility.assessmentScore == null ? "Incomplete" : `${eligibility.assessmentScore.toFixed(2)} / 100`}</strong>
          <small>{assessmentSectionsComplete ? "Sum of three section scores ÷ 3" : `Requires 3 scored sections; found ${eligibility.assessmentSections.length}`}</small>
        </article>
        <article>
          <span>Composite</span>
          <strong>{eligibility.compositeScore == null ? "Not calculated" : `${eligibility.compositeScore.toFixed(2)} / 100`}</strong>
          <small>(School mark + assessment mark) ÷ 2</small>
        </article>
      </div>
      <fieldset className="offer-major-subjects">
        <legend>Select three additional declared major subjects</legend>
        <p>English and Mathematics/Maths Literacy are included automatically. Choose exactly three other subjects from the applicant’s submitted learning record.</p>
        <div className="offer-core-subjects">
          <span className={schoolSubjects.hasEnglish ? "available" : "missing"}>{schoolSubjects.hasEnglish ? "✓" : "!"} English {schoolSubjects.englishRecord?.learningArea || "not found"}</span>
          <span className={schoolSubjects.hasMathematics ? "available" : "missing"}>{schoolSubjects.hasMathematics ? "✓" : "!"} Mathematics / Maths Literacy {schoolSubjects.mathematicsRecord?.learningArea || "not found"}</span>
        </div>
        {schoolSubjects.majorCandidates.length ? (
          <div className="offer-major-options">
            {schoolSubjects.majorCandidates.map((subject) => {
              const checked = selectedMajorSubjects.includes(subject.learningArea);
              return (
                <label key={`${subject.learningArea}-${subject.result}`} className={checked ? "selected" : ""}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={schoolSubjects.majorCandidates.length === 3 || (!checked && selectedMajorSubjects.length >= 3)}
                    onChange={(event) => onMajorSubjectsChange(
                      event.target.checked
                        ? [...selectedMajorSubjects, subject.learningArea]
                        : selectedMajorSubjects.filter((name) => name !== subject.learningArea),
                    )}
                  />
                  <span>{subject.learningArea}</span>
                  <strong>{subject.result}%</strong>
                </label>
              );
            })}
          </div>
        ) : <div className="case-reconciliation-note">No additional valid subjects were found in the submitted learning record.</div>}
        <small className="field-note">
          {schoolSubjects.hasEnglish && schoolSubjects.hasMathematics
            ? `${selectedMajorSubjects.length} of 3 additional subjects selected. The school score and composite update from the five included results.`
            : "The submitted learning record must include English and Mathematics or Maths Literacy before the five-area calculation can be completed."}
        </small>
      </fieldset>
      <div className="offer-eligibility-tables">
        <div className="table-scroll">
          <table>
            <thead><tr><th>School learning area</th><th>Result</th></tr></thead>
            <tbody>
              {eligibility.schoolRecords.length
                ? eligibility.schoolRecords.map((record, index) => <tr key={`${record.learningArea}-${index}`}><td>{record.learningArea}</td><td>{record.result}%</td></tr>)
                : <tr><td colSpan="2">No valid school results were received.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Entrance assessment section</th><th>Score</th></tr></thead>
            <tbody>
              {eligibility.assessmentSections.length
                ? eligibility.assessmentSections.map((section) => <tr key={section.title}><td>{section.title}</td><td>{section.percentage}%</td></tr>)
                : <tr><td colSpan="2">No finalized section scores are available.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="offer-eligibility-checks">
        <h4>Decision readiness</h4>
        <ul>
          {checks.map((check) => <li key={check.label} data-complete={check.complete ? "true" : "false"}>
            <span aria-hidden="true">{check.complete ? "✓" : "!"}</span>
            <span>{check.label}</span>
            <strong>{check.complete ? "Ready" : "Missing"}</strong>
          </li>)}
        </ul>
      </div>
      <div className="offer-aid-review">
        <h4>Financial-aid award record</h4>
        <p>Resolve each formal request here. Aid decisions are committed together with the selected offer, so the offer and its financial snapshot cannot disagree.</p>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Decision</th><th>Award type</th><th>Approved amount</th><th>Months</th><th>Request status</th></tr></thead>
            <tbody>{aidRequests.length ? aidRequests.map((request) => {
              const draft = aidDraft[request.id] || getOfferAidAwardDraft(request);
              const decision = draft.decision || "";
              return <tr key={request.id}>
                <td>
                  <select
                    aria-label={`Offer-stage decision for aid request ${request.id}`}
                    value={decision}
                    disabled={!canEditAid}
                    onChange={(event) => onAidDraftChange(request.id, "decision", event.target.value)}
                  >
                    <option value="">Choose decision</option>
                    <option value="approve">Approve support</option>
                    <option value="decline">Decline request</option>
                  </select>
                </td>
                <td>
                  <select
                    aria-label={`Award type for aid request ${request.id}`}
                    value={draft.type}
                    disabled={!canEditAid || decision !== "approve"}
                    onChange={(event) => onAidDraftChange(request.id, "type", event.target.value)}
                  >
                    {FINANCIAL_AID_TYPES.map((type) => <option value={type.id} key={type.id}>{type.label}</option>)}
                  </select>
                </td>
                <td>
                  <label className="aid-award-input">
                    <span className="sr-only">Approved amount for aid request {request.id}</span>
                    <input
                      type="number"
                      min="0"
                      max={request.requestedAmount}
                      step="0.01"
                      value={draft.amount}
                      disabled={!canEditAid || decision !== "approve"}
                      onChange={(event) => onAidDraftChange(request.id, "amount", event.target.value)}
                    />
                  </label>
                  <small>Requested {formatMoney(request.requestedAmount)}</small>
                </td>
                <td>{draft.type === "monthly-tuition-support" ? (
                  <label className="aid-award-input">
                    <span className="sr-only">Support duration in months for aid request {request.id}</span>
                    <input
                      type="number"
                      min="1"
                      max="36"
                      step="1"
                      value={draft.months}
                      disabled={!canEditAid || decision !== "approve"}
                      onChange={(event) => onAidDraftChange(request.id, "months", event.target.value)}
                    />
                  </label>
                ) : "—"}</td>
                <td>{humanize(request.status || "pending")}<small>{request.reason}</small></td>
              </tr>;
            }) : (
              <tr>
                <td colSpan="5">{financialAidRequested
                  ? "Interest recorded, but no formal amount request is linked to this programme choice."
                  : "No formal financial-aid request is linked to this programme choice."}</td>
              </tr>
            )}</tbody>
          </table>
        </div>
        {aidDecisionErrors.length > 0 && <ul className="offer-aid-errors" aria-label="Financial-aid decision requirements">
          {aidDecisionErrors.map((error) => <li key={error}>{error}</li>)}
        </ul>}
        {aidHasApprovedRequest && aidSummary.length > 0
          ? <p className="case-reconciliation-note">The approved amounts above will be deducted from the matching tuition or registration balance when the offer is issued.</p>
          : aidRequests.length > 0 && <p className="case-reconciliation-note">Pending requests are not included in the offer calculation; each must be approved or declined before issue.</p>}
      </div>
    </section>
  );
}

function StageDecisionFields({ internalNote, applicantFeedback, updateDecisionDraft, applicationId, disabled = false }) {
  const suffix = String(applicationId || "").replace(/[^A-Za-z0-9_-]/g, "-");
  return (
    <div className="stage-decision-fields">
      <label htmlFor={`case-internal-note-${suffix}`}>
        Internal rationale <span className="optional">· private to admissions</span>
        <textarea
          id={`case-internal-note-${suffix}`}
          rows="3"
          maxLength={1200}
          disabled={disabled}
          value={internalNote}
          onChange={(event) => updateDecisionDraft("internalNote", event.target.value)}
          placeholder="Record the evidence reviewed and the reason for this decision."
        />
      </label>
      <label htmlFor={`case-applicant-feedback-${suffix}`}>
        Feedback to applicant <span className="optional">· visible in their application activity</span>
        <textarea
          id={`case-applicant-feedback-${suffix}`}
          rows="3"
          maxLength={240}
          disabled={disabled}
          value={applicantFeedback}
          onChange={(event) => updateDecisionDraft("applicantFeedback", event.target.value)}
          placeholder="Explain the outcome or the next action in clear, respectful language."
        />
      </label>
    </div>
  );
}

function StageReviewMetrics({
  stage,
  program,
  financialAidRequested,
  review,
  aidRequests,
  internalNote,
  applicantFeedback,
  updateDecisionDraft,
  awardDraft,
  onAwardChange,
  busy,
  onSave,
}) {
  const metricRows = STAGE_REVIEW_METRICS[stage] || [];
  const [draft, setDraft] = useState({
    answers: review?.answers || {},
    ratings: review?.ratings || {},
    evaluation: review?.evaluation || "",
  });

  const scoreCount = metricRows.filter(([id]) => Number.isInteger(draft.ratings[id])).length;
  const score = metricRows.length
    ? metricRows.reduce((total, [id]) => total + (Number(draft.ratings[id]) || 0), 0) / metricRows.length
    : 0;
  const answersComplete = metricRows.every(([id]) => ["yes", "no", "na"].includes(draft.answers[id]));
  const ratingsComplete = scoreCount === metricRows.length;
  const evaluationComplete = draft.evaluation.trim().length >= 40;
  const reviewPublished = Boolean(review?.applicantFeedback?.trim());
  const hasComplianceGap = Object.values(draft.answers).some((answer) => answer === "no");
  const initialAward = (request) => ({
    ...getAidAwardDraft(request),
    ...(awardDraft?.[request.id] || {}),
  });
  const tuitionAwardTotal = aidRequests.reduce((sum, request) => {
    const award = initialAward(request);
    return award.type === "registration-waiver" ? sum : sum + (Number(award.amount) || 0);
  }, 0);
  const registrationAwardTotal = aidRequests.reduce((sum, request) => {
    const award = initialAward(request);
    return award.type === "registration-waiver" ? sum + (Number(award.amount) || 0) : sum;
  }, 0);
  const awardTotal = tuitionAwardTotal + registrationAwardTotal;
  const awardExceedsTuition = tuitionAwardTotal > (Number(program?.programCost) || 0);
  const awardExceedsRegistration = registrationAwardTotal > (Number(program?.registrationFee) || 0);
  const notesComplete = Boolean(internalNote.trim() && applicantFeedback.trim());
  const readyToReview = answersComplete && ratingsComplete && evaluationComplete && notesComplete;
  const decisionLabel = review?.decision === "approved" ? "Approved" : review?.decision === "rejected" ? "Rejected / returned" : "Not reviewed";

  return (
    <section className="panel stage-review-metrics">
      <div className="stage-review-heading">
        <div>
          <p className="eyebrow">CURRENT STAGE REVIEW</p>
          <h3>{APPLICATION_STAGE_LABELS[stage]} compliance review</h3>
          <p>{reviewPublished ? "This review and its feedback have been shared with the applicant and are now read-only." : review ? "The latest review is prefilled and can be revised until its feedback is shared with the applicant." : "Complete the evidence checks, score each criterion, and record a written evaluation before approving or returning this stage."}</p>
        </div>
        <span className={`status-pill ${review?.decision === "approved" ? "status-approved" : review?.decision === "rejected" ? "status-neutral" : "status-pending"}`}>
          {decisionLabel}{review ? ` · ${Number(review.score).toFixed(1)}/5` : ""}
        </span>
      </div>
      <div className="stage-review-table">
        <div className="stage-review-table-head"><span>Compliance check</span><span>Evidence result</span><span>Rating · 0–5</span></div>
        {metricRows.map(([id, label]) => (
          <div className="stage-review-metric-row" key={id}>
            <strong>{label}</strong>
            <select
              aria-label={`${label} evidence result`}
              disabled={reviewPublished}
              value={draft.answers[id] || ""}
              onChange={(event) => setDraft((current) => ({ ...current, answers: { ...current.answers, [id]: event.target.value } }))}
            >
              <option value="">Select</option><option value="yes">Yes</option><option value="no">No</option><option value="na">N/A</option>
            </select>
            <select
              aria-label={`${label} rating`}
              disabled={reviewPublished}
              value={draft.ratings[id] ?? ""}
              onChange={(event) => setDraft((current) => ({ ...current, ratings: { ...current.ratings, [id]: event.target.value === "" ? "" : Number(event.target.value) } }))}
            >
              <option value="">Not scored</option>
              {[0, 1, 2, 3, 4, 5].map((rating) => <option value={rating} key={rating}>{rating} / 5</option>)}
            </select>
          </div>
        ))}
      </div>
      <div className="stage-review-score" aria-live="polite">
        <span>Review score</span><strong>{ratingsComplete ? `${score.toFixed(1)} / 5` : `${scoreCount} / ${metricRows.length} rated`}</strong>
        <small>{hasComplianceGap ? "At least one compliance gap is marked No; approval is blocked." : score < 3 && ratingsComplete ? "Average score is below the 3/5 approval minimum." : "Approval requires all checks, all scores and a written evaluation."}</small>
      </div>
      <label className="stage-review-evaluation">Written evaluation · required · minimum 40 characters
        <textarea
          required
          minLength={40}
          maxLength={2000}
          rows="5"
          disabled={reviewPublished}
          value={draft.evaluation}
          onChange={(event) => setDraft((current) => ({ ...current, evaluation: event.target.value }))}
          placeholder="Describe the evidence reviewed, regulatory or institutional criteria applied, identified gaps, and why this stage should be approved or returned."
        />
        <small>{draft.evaluation.trim().length}/2000 characters</small>
      </label>
      <StageDecisionFields
        internalNote={internalNote}
        applicantFeedback={applicantFeedback}
        updateDecisionDraft={updateDecisionDraft}
        applicationId={`${stage}-review`}
        disabled={reviewPublished}
      />
      {stage === "affordability" && (
        <div className="stage-award-panel">
          <div>
            <p className="eyebrow">FUNDING DETERMINATION</p>
            <h4>Requested support and approved amount</h4>
            <p className="field-note">Awards remain provisional until the learner passes the entrance assessment and receives an offer. One-off and monthly support apply to tuition; registration discounts are capped separately. A zero award does not reject the application.</p>
          </div>
          {aidRequests.length ? (
            <>
              <div className="stage-award-list">
                {aidRequests.map((request) => (
                  <label className="stage-award-row" key={request.id}>
                    <span><strong>Requested {formatMoney(request.requestedAmount)}</strong><small>{request.reason}</small></span>
                    <select
                      value={initialAward(request).type}
                      disabled={reviewPublished}
                      aria-label={`Award type for request ${request.id}`}
                      onChange={(event) => onAwardChange(request.id, "type", event.target.value)}
                    >
                      {FINANCIAL_AID_TYPES.map((type) => <option value={type.id} key={type.id}>{type.label}</option>)}
                    </select>
                    <input
                      type="number"
                      min="0"
                      max={request.requestedAmount}
                      step="0.01"
                      disabled={reviewPublished}
                      value={initialAward(request).amount}
                      aria-label={`Approved total support for request ${request.id}`}
                      onChange={(event) => onAwardChange(request.id, "amount", event.target.value)}
                    />
                    {initialAward(request).type === "monthly-tuition-support" && <label className="award-month-count">Months
                      <input
                        type="number"
                        min="1"
                        max="36"
                        step="1"
                        disabled={reviewPublished}
                        value={initialAward(request).months}
                        aria-label={`Monthly support duration for request ${request.id}`}
                        onChange={(event) => onAwardChange(request.id, "months", event.target.value)}
                      />
                    </label>}
                  </label>
                ))}
              </div>
              <div className="stage-award-total">
                <span>Tuition support {formatMoney(tuitionAwardTotal)} / {formatMoney(program?.programCost)} · Registration support {formatMoney(registrationAwardTotal)} / {formatMoney(program?.registrationFee)}</span>
                <strong>{formatMoney(awardTotal)}</strong>
              </div>
              {awardExceedsTuition && <p className="case-action-error" role="alert">Combined awards cannot exceed catalogue tuition.</p>}
              {awardExceedsRegistration && <p className="case-action-error" role="alert">Registration support cannot exceed the catalogue registration fee.</p>}
            </>
          ) : (
            <p className="case-reconciliation-note">{financialAidRequested
              ? "The applicant requested financial-aid contact on the website application. No formal amount-and-reason request is linked yet; invite them to submit one in the Financial Aid tab. Any offer will use full catalogue fees unless an award is recorded."
              : "No funding request is linked to this programme application. Unless a later approved award is recorded, the offer will use full catalogue fees."}</p>
          )}
        </div>
      )}
      <div className="stage-review-footer">
        <div>
          {review && <p className="page-footnote">Last review by {review.reviewerName || "Admissions"} · {formatDate(review.createdAt)}. {reviewPublished ? "Applicant feedback has been shared; this record is locked." : "The saved draft can still be revised before sharing feedback."}</p>}
          {stage === "affordability" && <p className="page-footnote">The offer calculation snapshots each support type, caps tuition and registration separately, and applies monthly tuition credits to the scheduled instalments.</p>}
        </div>
        <div className="inline-actions">
          <button type="button" className="button button-outline" disabled={busy || reviewPublished || !readyToReview || (stage === "affordability" && (awardExceedsTuition || awardExceedsRegistration))} onClick={() => onSave("rejected", draft, { internalNote, applicantFeedback })}>
            {busy ? "Saving review…" : "Reject / return stage"}
          </button>
          <button type="button" className="button button-primary" disabled={busy || reviewPublished || !readyToReview || hasComplianceGap || score < 3 || (stage === "affordability" && (awardExceedsTuition || awardExceedsRegistration))} onClick={() => onSave("approved", draft, { internalNote, applicantFeedback })}>
            {busy ? "Saving review…" : "Approve stage review"} <Check size={16} />
          </button>
        </div>
      </div>
      {stage === "affordability" && (
        <div className="info-callout"><ShieldCheck size={17} /> The affordability review determines whether support is approved and at what amount. It does not decide admission or mark an applicant unsuccessful. An applicant must accept the fees and terms shown in their offer before any payment is due.</div>
      )}
    </section>
  );
}

function HistoricalStageReviewView({ application, stageId, review }) {
  const metrics = STAGE_REVIEW_METRICS[stageId] || [];
  return (
    <section className="panel historical-stage-review">
      <div className="stage-review-heading">
        <div>
          <p className="eyebrow">READ-ONLY REVIEW HISTORY · {APPLICATION_STAGE_LABELS[stageId]}</p>
          <h3>{application.applicantName || application.applicantEmail}</h3>
          <p>{application.id} · {application.programName || "Programme"} · {application.applicantEmail}</p>
        </div>
        <span className={`status-pill ${review?.decision === "approved" ? "status-approved" : "status-neutral"}`}>{review?.decision === "approved" ? "Approved" : "Rejected / returned"}</span>
      </div>
      {review ? (
        <>
          <div className="stage-review-score"><span>Recorded review score</span><strong>{Number(review.score).toFixed(1)} / 5</strong><small>{review.reviewerName} · {formatDate(review.createdAt)}{stageId === "affordability" ? ` · support award ${formatMoney(review.fundingAwardTotal)}` : ""}</small></div>
          <div className="stage-review-table">
            <div className="stage-review-table-head"><span>Compliance check</span><span>Evidence result</span><span>Rating</span></div>
            {metrics.map(([id, label]) => <div className="stage-review-metric-row" key={id}><strong>{label}</strong><span>{review.answers?.[id] === "na" ? "N/A" : humanize(review.answers?.[id] || "Not recorded")}</span><span>{review.ratings?.[id] ?? "—"} / 5</span></div>)}
          </div>
          <div className="historical-evaluation"><strong>Written evaluation</strong><p>{review.evaluation}</p></div>
          {review.internalNote && <div className="historical-evaluation"><strong>Internal rationale</strong><p>{review.internalNote}</p></div>}
          {review.applicantFeedback && <div className="historical-evaluation"><strong>Feedback sent to applicant</strong><p>{review.applicantFeedback}</p></div>}
          {stageId === "affordability" && <p className="case-reconciliation-note">A declined or zero support award did not decline the applicant. Any offer still requires the learner to accept its full, explicitly disclosed payable amount.</p>}
        </>
      ) : <p className="muted">No review record was found for this stage. Refresh the history queue.</p>}
    </section>
  );
}

function AdminClosedOutcomes({ applications, programs, onOpenApplicationStage, runAction }) {
  const [search, setSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState("all");
  const [emailBusyId, setEmailBusyId] = useState("");
  const closedApplications = applications.filter((application) => isClosedOutcome(application));
  const filteredApplications = closedApplications.filter((application) => {
    const outcome = getClosedOutcomeLabel(application);
    const programme = getProgrammeForApplication(application, programs);
    const matchesOutcome = outcomeFilter === "all" || outcome === outcomeFilter;
    const searchValue = [
      application.id,
      application.programName,
      programme?.name,
      application.cohort,
      programme?.cohort,
      outcome,
    ].join(" ").toLocaleLowerCase();
    return matchesOutcome && searchValue.includes(search.trim().toLocaleLowerCase());
  });
  const exportRows = getClosedOutcomeExportRows(filteredApplications, programs);
  const exportCsv = () => {
    const headers = ["Case ID", "Programme", "Cohort", "Outcome", "Last updated"];
    const csv = [headers, ...exportRows.map((row) => [
      row.caseId,
      row.programme,
      row.cohort,
      row.outcome,
      row.lastUpdated,
    ])]
      .map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `azania-closed-outcomes-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const sendRejectionEmail = (application) => {
    const resend = application.offerOutcomeEmailStatus === "sent";
    if (resend && !window.confirm("Resend the rejection notice to the applicant?")) return;
    setEmailBusyId(application.id);
    return runAction(async () => {
      const result = await requestOfferRejectionEmail(application.id, resend);
      if (result.alreadySent) throw new Error("A rejection email has already been sent. No duplicate was sent.");
    }, resend ? "Rejection email resent." : "Rejection email sent.")
      .finally(() => setEmailBusyId(""));
  };
  const outcomeCounts = {
    unsuccessful: closedApplications.filter((application) => getClosedOutcomeLabel(application) === "Unsuccessful").length,
    declined: closedApplications.filter((application) => getClosedOutcomeLabel(application) === "Offer declined").length,
    forfeited: closedApplications.filter((application) => getClosedOutcomeLabel(application) === "Forfeited").length,
  };

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">READ-ONLY CASE REGISTER</p><h2>Closed outcomes</h2><p>Search finalized unsuccessful, declined and forfeited programme choices. This archive does not reopen or edit closed admissions decisions.</p></div><button type="button" className="button button-outline" onClick={exportCsv} disabled={!exportRows.length}><ArrowDownToLine size={16} /> Export filtered register</button></div>
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Closed programme choices" value={String(closedApplications.length)} icon={FileCheck2} tone="blue" />
        <StatCard label="Unsuccessful" value={String(outcomeCounts.unsuccessful)} icon={X} tone="gold" />
        <StatCard label="Offer declined" value={String(outcomeCounts.declined)} icon={ArrowLeft} tone="lavender" />
        <StatCard label="Forfeited alternatives" value={String(outcomeCounts.forfeited)} icon={CheckCircle2} tone="green" />
      </div>
      <section className="panel table-panel">
        <div className="table-toolbar">
          <PanelHeading eyebrow="FINALIZED DISPOSITIONS" title={`${filteredApplications.length} of ${closedApplications.length} cases`} />
          <div className="inline-actions">
            <label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Case ID, programme or cohort" aria-label="Search closed outcomes" /></label>
            <label className="search-field"><span className="sr-only">Filter closed outcomes</span><select value={outcomeFilter} onChange={(event) => setOutcomeFilter(event.target.value)}><option value="all">All outcomes</option><option value="Unsuccessful">Unsuccessful</option><option value="Offer declined">Offer declined</option><option value="Forfeited">Forfeited</option></select></label>
          </div>
        </div>
        <div className="table-scroll"><table><thead><tr><th>Application ID</th><th>Programme</th><th>Cohort</th><th>Outcome</th><th>Last updated</th><th>Record / applicant email</th></tr></thead><tbody>
          {filteredApplications.map((application) => {
            const programme = getProgrammeForApplication(application, programs);
            return <tr key={application.id}>
              <td><strong>{application.id}</strong></td>
              <td>{programme?.name || application.programName || "Unlinked programme"}</td>
              <td>{application.cohort || programme?.cohort || "—"}</td>
              <td><span className="status-pill status-neutral">{getClosedOutcomeLabel(application)}</span></td>
              <td>{formatDate(application.updatedAt)}</td>
              <td>
                <button type="button" className="table-link" onClick={() => onOpenApplicationStage(application.id, "closed")}>View case <ArrowRight size={13} /></button>
                {application.offerDecision === "rejected" && (
                  <div className="closed-outcome-email">
                    <span className={`status-pill status-${statusClass(application.offerOutcomeEmailStatus || "pending")}`}>
                      {humanize(application.offerOutcomeEmailStatus || "email not sent")}
                    </span>
                    <button
                      type="button"
                      className="mini-action approve"
                      onClick={() => sendRejectionEmail(application)}
                      disabled={emailBusyId === application.id || application.offerOutcomeEmailStatus === "sending"}
                    >
                      {emailBusyId === application.id
                        ? "Sending…"
                        : application.offerOutcomeEmailStatus === "sent"
                          ? "Resend rejection email"
                          : application.offerOutcomeEmailStatus === "sending"
                            ? "Email in progress"
                            : "Send rejection email"}
                    </button>
                  </div>
                )}
              </td>
            </tr>;
          })}
          {!filteredApplications.length && <tr><td colSpan="6" className="empty-table">{closedApplications.length ? "No closed outcomes match these filters." : "No finalized outcomes have been recorded."}</td></tr>}
        </tbody></table></div>
      </section>
      <p className="page-footnote">The CSV export is intentionally limited to case ID, programme, cohort, outcome and last-updated date. It excludes names, email addresses, source form fields, reviewer notes, assessment responses and private documents.</p>
    </div>
  );
}

function AdminRegistration({ applications, programs, onOpenApplicationStage, user, runAction }) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [pathwayDraft, setPathwayDraft] = useState({ applicationId: "", values: null });
  const registrationCases = useMemo(() => applications
    .filter((application) => application.workflowStage === "enrolled")
    .filter((application) => [
      application.id,
      application.applicantName,
      application.applicantEmail,
      application.programName,
      application.status,
    ].some((value) => String(value || "").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))), [applications, search]);
  const activeCount = applications.filter((application) => application.workflowStage === "enrolled").length;
  const stageCounts = countApplicationQueueStages(applications);
  const selectedApplication = registrationCases.find((application) => application.id === selectedId)
    || registrationCases[0]
    || null;
  const pathwayValues = selectedApplication && pathwayDraft.applicationId === selectedApplication.id
    ? pathwayDraft.values
    : selectedApplication
      ? Object.fromEntries(REGISTRATION_PATHWAY_STEPS.map(({ id }) => {
        const saved = selectedApplication.registrationPathway?.[id] || {};
        return [id, {
          status: ["confirmed", "not-required"].includes(saved.status) ? saved.status : "pending",
          programmeOrReason: saved.programmeOrReason || "",
        }];
      }))
      : null;

  const pathwayReady = isRegistrationPathwayReady(selectedApplication?.registrationPathway);
  const confirmedCount = REGISTRATION_PATHWAY_STEPS.filter(({ id }) => (
    ["confirmed", "not-required"].includes(pathwayValues?.[id]?.status)
  )).length;
  const savePathway = async (event) => {
    event.preventDefault();
    if (!selectedApplication || !pathwayValues) return;
    await runAction(async () => {
      const incompleteEntry = REGISTRATION_PATHWAY_STEPS.find(({ id }) => (
        pathwayValues[id]?.status !== "pending" && !pathwayValues[id]?.programmeOrReason?.trim()
      ));
      if (incompleteEntry) {
        throw new Error(`Add the programme name or not-required reason for ${incompleteEntry.label.toLocaleLowerCase()}.`);
      }
      const registrationPathway = Object.fromEntries(REGISTRATION_PATHWAY_STEPS.map(({ id }) => {
        const entry = pathwayValues[id];
        return [id, {
          status: entry.status,
          programmeOrReason: entry.programmeOrReason.trim(),
          confirmedBy: entry.status === "pending" ? "" : user.uid,
          confirmedAt: entry.status === "pending" ? null : serverTimestamp(),
        }];
      }));
      const pathwayComplete = isRegistrationPathwayReady(registrationPathway);
      await updateDoc(doc(db, "applications", selectedApplication.id), {
        registrationPathway,
        ...(!pathwayComplete ? { lmsAccessEnabled: false, rewardsCenterEnabled: false } : {}),
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: selectedApplication.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "registration-pathway-confirmed",
        summary: "Admissions updated the required programme pathway confirmations.",
      });
    }, "Registration pathway saved.");
  };

  const setFeatureAccess = (field, enabled) => runAction(async () => {
    if (!selectedApplication) throw new Error("Select an active registration case first.");
    if (enabled && !isRegistrationPathwayReady(selectedApplication.registrationPathway)) {
      throw new Error("Confirm each pathway component or explicitly mark it not required before unlocking learner access.");
    }
    await updateDoc(doc(db, "applications", selectedApplication.id), {
      [field]: enabled,
      updatedAt: serverTimestamp(),
    });
    await addTimelineEvent({
      applicationId: selectedApplication.id,
      actorUid: user.uid,
      actorName: user.displayName || user.email,
      action: field === "lmsAccessEnabled" ? "lms-access-updated" : "rewards-access-updated",
      summary: `${field === "lmsAccessEnabled" ? "e-Skolo" : "Rewards Center"} access ${enabled ? "unlocked" : "locked"} by admissions.`,
    });
  }, `${field === "lmsAccessEnabled" ? "e-Skolo" : "Rewards Center"} access ${enabled ? "unlocked" : "locked"}.`);

  return (
    <div className="page-stack registration-admin-page">
      <div className="page-intro">
        <div>
          <p className="eyebrow">ENROLMENT HANDOFF</p>
          <h2>Registration</h2>
          <p>Verify the learner’s programme pathway before enabling LMS or rewards access. Each programme choice keeps its own auditable readiness record.</p>
        </div>
        <span className="count-pill">{activeCount} in progress</span>
      </div>
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Registration in progress" value={String(activeCount)} icon={BadgeCheck} tone="green" />
        <StatCard label="Applications at offer stage" value={String(stageCounts.offer)} icon={Activity} tone="gold" />
        <StatCard label="Closed admission cases" value={String(stageCounts.closed)} icon={CheckCircle2} tone="blue" />
        <StatCard label="LMS / rewards" value="Admin-unlocked" icon={LockKeyhole} tone="lavender" />
      </div>
      <section className="panel table-panel">
        <div className="table-toolbar">
          <PanelHeading eyebrow="ACTIVE REGISTRATION CASES" title={`${registrationCases.length} of ${activeCount} registrations`} />
          <label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search learner or programme" aria-label="Search registration cases" /></label>
        </div>
        <div className="table-scroll"><table><thead><tr><th>Learner</th><th>Programme</th><th>Cohort</th><th>Pathway readiness</th><th>Registration status</th><th>Case</th></tr></thead><tbody>
          {registrationCases.map((application) => {
            const ready = isRegistrationPathwayReady(application.registrationPathway);
            return (
              <tr key={application.id} className={selectedId === application.id ? "registration-row-selected" : ""}>
                <td><strong>{application.applicantName || "Name not provided"}</strong><small>{application.applicantEmail || application.id}</small></td>
                <td>{application.programName || programs.find((program) => program.id === application.programId)?.name || "Programme to be matched"}</td>
                <td>{cohortForApplication(application, programs) || "—"}</td>
                <td><span className={`status-pill ${ready ? "status-approved" : "status-neutral"}`}>{ready ? "Ready for access" : "Pathway incomplete"}</span></td>
                <td><span className={`status-pill status-${statusClass(application.status)}`}>{humanize(application.status || "Registration in progress")}</span></td>
                <td>
                  <button type="button" className="table-link" onClick={() => setSelectedId(application.id)} aria-pressed={selectedId === application.id}>Manage pathway <ArrowRight size={13} /></button>
                  <button type="button" className="table-link" onClick={() => onOpenApplicationStage(application.id, "enrolled")}>Open application <ExternalLink size={13} /></button>
                </td>
              </tr>
            );
          })}
          {!registrationCases.length && <tr><td colSpan="6" className="empty-table">{activeCount ? "No registration cases match this search." : "No accepted offers have entered registration yet."}</td></tr>}
        </tbody></table></div>
      </section>
      {selectedApplication && pathwayValues && (
        <section className="panel registration-pathway-panel">
          <div className="registration-pathway-heading">
            <div>
              <p className="eyebrow">PATHWAY CHECK · {selectedApplication.id}</p>
              <h3>{selectedApplication.applicantName || selectedApplication.applicantEmail}</h3>
              <p>{selectedApplication.programName} · {confirmedCount} of {REGISTRATION_PATHWAY_STEPS.length} components complete</p>
            </div>
            <span className={`status-pill ${pathwayReady ? "status-approved" : "status-neutral"}`}>{pathwayReady ? "Access may be unlocked" : "Access remains locked"}</span>
          </div>
          <form className="registration-pathway-form" onSubmit={savePathway}>
            {REGISTRATION_PATHWAY_STEPS.map(({ id, label }, index) => (
              <fieldset className="registration-pathway-step" key={id}>
                <legend><span>{index + 1}</span>{label}</legend>
                <label>Status
                  <select
                    value={pathwayValues[id].status}
                    onChange={(event) => setPathwayDraft((current) => {
                      const values = current.applicationId === selectedApplication.id
                        ? current.values
                        : pathwayValues;
                      return {
                        applicationId: selectedApplication.id,
                        values: {
                          ...values,
                          [id]: { ...values[id], status: event.target.value },
                        },
                      };
                    })}
                  >
                    <option value="pending">Awaiting confirmation</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="not-required">Not required for this learner</option>
                  </select>
                </label>
                <label>{pathwayValues[id].status === "not-required" ? "Reason" : "Programme / pathway"}
                  <input
                    value={pathwayValues[id].programmeOrReason}
                    onChange={(event) => setPathwayDraft((current) => {
                      const values = current.applicationId === selectedApplication.id
                        ? current.values
                        : pathwayValues;
                      return {
                        applicationId: selectedApplication.id,
                        values: {
                          ...values,
                          [id]: { ...values[id], programmeOrReason: event.target.value },
                        },
                      };
                    })}
                    maxLength={160}
                    placeholder={pathwayValues[id].status === "not-required" ? "Explain why it does not apply" : "Record the relevant programme"}
                  />
                </label>
              </fieldset>
            ))}
            <div className="registration-pathway-actions">
              <button type="submit" className="button button-primary">Save pathway confirmations <Check size={16} /></button>
              <p className="field-note">A confirmation or a reasoned “not required” decision is recorded with the staff member and timestamp.</p>
            </div>
          </form>
          <div className="registration-access-controls">
            <div>
              <p className="eyebrow">LEARNER ACCESS</p>
              <h4>Unlock registration-only tabs</h4>
              <p>Both controls stay off until the saved pathway is complete and the case is in Registration.</p>
            </div>
            <label className="registration-access-toggle">
              <input
                type="checkbox"
                checked={selectedApplication.lmsAccessEnabled === true}
                disabled={!pathwayReady && selectedApplication.lmsAccessEnabled !== true}
                onChange={(event) => setFeatureAccess("lmsAccessEnabled", event.target.checked)}
              />
              <span><strong>e-Skolo learning link</strong><small>{selectedApplication.lmsAccessEnabled ? "Unlocked for this learner" : "Locked"}</small></span>
            </label>
            <label className="registration-access-toggle">
              <input
                type="checkbox"
                checked={selectedApplication.rewardsCenterEnabled === true}
                disabled={!pathwayReady && selectedApplication.rewardsCenterEnabled !== true}
                onChange={(event) => setFeatureAccess("rewardsCenterEnabled", event.target.checked)}
              />
              <span><strong>Rewards Center</strong><small>{selectedApplication.rewardsCenterEnabled ? "Unlocked for this learner" : "Locked"}</small></span>
            </label>
          </div>
          <div className="registration-integration-note" role="note">
            <strong>Credential email / SSO provisioning is not connected yet.</strong>
            <span>This panel records readiness and controls the learner navigation. It does not create an e-Skolo account or send credentials; the LMS-side provisioning and single-sign-on callback must be connected before that final automation can run.</span>
          </div>
        </section>
      )}
      <p className="page-footnote">Registration remains the handoff source of truth. Pathway decisions, access changes and follow-up integrations are recorded against the relevant application case.</p>
    </div>
  );
}

function AdminPayments({ payments, applications, user, runAction, downloadPrivateFile }) {
  const updatePayment = (payment, status) => runAction(async () => {
    if (!["verified", "rejected"].includes(status)) throw new Error("Choose a supported payment review decision.");
    if (!payment.applicationId) throw new Error("This payment is not linked to an application and cannot be reviewed.");
    const paymentRef = doc(db, "payments", payment.id);
    const applicationRef = doc(db, "applications", payment.applicationId);
    const offerRef = doc(db, "applications", payment.applicationId, "participant", "offer");
    const timelineRef = doc(collection(db, "applications", payment.applicationId, "timeline"));
    await runTransaction(db, async (transaction) => {
      const [paymentSnapshot, applicationSnapshot, offerSnapshot] = await Promise.all([
        transaction.get(paymentRef),
        transaction.get(applicationRef),
        transaction.get(offerRef),
      ]);
      if (!paymentSnapshot.exists() || paymentSnapshot.data().status !== "submitted") {
        throw new Error("This payment was already reviewed. Refresh the queue before making another decision.");
      }
      if (!applicationSnapshot.exists()) throw new Error("The linked application no longer exists.");
      const paymentData = paymentSnapshot.data();
      let registrationMarkedCovered = false;
      if (status === "verified") {
        if (!offerSnapshot.exists()) throw new Error("The linked offer no longer exists.");
        const offerData = offerSnapshot.data();
        const registrationFee = Number(offerData.registrationFee) || 0;
        const explicitRegistrationPayment = ["registration", "registration-and-first-tuition"].includes(paymentData.paymentPurpose);
        const legacyRegistrationPayment = !paymentData.paymentPurpose
          && offerData.registrationPaid !== true
          && registrationFee > 0
          && Number(paymentData.amount) >= registrationFee;
        registrationMarkedCovered = explicitRegistrationPayment || legacyRegistrationPayment;
        if (registrationMarkedCovered) {
          if (offerData.registrationPaid === true) {
            throw new Error("The registration fee is already marked as covered. Reject this duplicate payment or refresh the queue.");
          }
          let minimumRegistrationPayment = registrationFee;
          if (paymentData.paymentPurpose === "registration-and-first-tuition") {
            const firstInstallment = Array.isArray(offerData.paymentSchedule) && offerData.paymentSchedule.length
              ? Number(offerData.paymentSchedule[0]?.amount) || 0
              : Number(offerData.monthlyInstallment) || 0;
            minimumRegistrationPayment += firstInstallment;
          }
          if (registrationFee <= 0 || Number(paymentData.amount) < minimumRegistrationPayment) {
            throw new Error("The submitted payment does not cover the required upfront amount. Reject it or ask the applicant to resubmit.");
          }
          transaction.update(offerRef, {
            registrationPaid: true,
            registrationPaidAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      transaction.update(paymentRef, {
        status,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      transaction.set(timelineRef, {
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: `payment-${status}`,
        summary: registrationMarkedCovered
          ? `Payment ${formatMoney(paymentData.amount)} verified; registration marked covered`
          : `Payment ${formatMoney(paymentData.amount)} marked ${status}`,
        createdAt: serverTimestamp(),
      });
    });
  }, `Payment marked ${status}.`);
  const submitted = payments.filter((payment) => payment.status === "submitted");
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">FEE OPERATIONS</p><h2>Payment verification</h2><p>Verify submitted transactions before applicant balances are updated.</p></div><span className="count-pill">{submitted.length} awaiting verification</span></div>
      <section className="panel table-panel"><PanelHeading eyebrow="ALL PAYMENT RECORDS" title={`${payments.length} submissions`} /><div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Amount</th><th>Method / reference</th><th>Submitted</th><th>Proof</th><th>Status / action</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td><strong>{applications.find((item) => item.id === payment.applicationId)?.applicantName || payment.applicantEmail}</strong><small>{payment.applicantEmail}</small></td><td>{formatMoney(payment.amount)}</td><td>{humanize(payment.method)}<small>{payment.reference}</small></td><td>{formatDate(payment.createdAt)}</td><td>{payment.proofPath ? <button type="button" className="table-link" onClick={() => downloadPrivateFile(payment.proofPath, payment.proofFileName)}><ArrowDownToLine size={13} /> Download</button> : "—"}</td><td>{payment.status === "submitted" ? <div className="inline-actions"><button type="button" className="mini-action approve" onClick={() => updatePayment(payment, "verified")}>Verify</button><button type="button" className="mini-action reject" onClick={() => updatePayment(payment, "rejected")}>Reject</button></div> : <span className={`status-pill status-${statusClass(payment.status)}`}>{humanize(payment.status)}</span>}</td></tr>)}{!payments.length && <tr><td colSpan="6" className="empty-table">No payment submissions yet.</td></tr>}</tbody></table></div></section>
    </div>
  );
}

function AdminAidRequests({ requests, applications, runAction, onOpenApplicationStage }) {
  const [awardDrafts, setAwardDrafts] = useState({});
  const formalRequestApplicationIds = new Set(requests.map((request) => request.applicationId));
  const interestedApplications = applications.filter((application) => (
    application.financialAidRequested === true && !formalRequestApplicationIds.has(application.id)
  ));
  const recordAward = (request) => {
    const application = applications.find((item) => item.id === request.applicationId);
    if (!application || application.workflowStage !== "affordability") {
      window.alert("Financial aid awards can only be changed during the application's affordability stage.");
      return;
    }
    const draft = { ...getAidAwardDraft(request), ...(awardDrafts[request.id] || {}) };
    const approvedAmount = Math.round((Number(draft.amount) || 0) * 100) / 100;
    const awardType = FINANCIAL_AID_TYPES.some((item) => item.id === draft.type)
      ? draft.type
      : "tuition-once-off";
    const approvedMonths = awardType === "monthly-tuition-support"
      ? Math.floor(Number(draft.months) || 0)
      : null;
    if (approvedAmount < 0 || approvedAmount > Number(request.requestedAmount)) {
      window.alert("The approved amount must be between zero and the amount requested.");
      return;
    }
    if (approvedAmount > 0 && awardType === "monthly-tuition-support" && (approvedMonths < 1 || approvedMonths > 36)) {
      window.alert("Monthly tuition support must cover between 1 and 36 months.");
      return;
    }
    return runAction(async () => {
      const aidQuery = query(collection(db, "financialAidRequests"), where("applicationId", "==", request.applicationId));
      const aidQuerySnapshot = await getDocs(aidQuery);
      const aidRequestRefs = aidQuerySnapshot.docs.map((item) => doc(db, "financialAidRequests", item.id));
      await runTransaction(db, async (transaction) => {
        const [aidSnapshots, applicationSnapshot] = await Promise.all([
          Promise.all(aidRequestRefs.map((ref) => transaction.get(ref))),
          transaction.get(doc(db, "applications", request.applicationId)),
        ]);
        if (!applicationSnapshot.exists()) throw new Error("The linked application no longer exists.");
        const application = applicationSnapshot.data();
        if (application.workflowStage !== "affordability") {
          throw new Error("The application has left affordability. Its provisional award is now locked.");
        }
        const programRef = doc(db, "programs", application.programId);
        const programSnapshot = await transaction.get(programRef);
        if (!programSnapshot.exists()) throw new Error("Configure the linked programme and its tuition before approving financial support.");
        if (approvedAmount > 0
          && awardType === "monthly-tuition-support"
          && Number(programSnapshot.data().monthlyInstallment) <= 0) {
          throw new Error("Set a positive catalogue monthly instalment before approving monthly tuition support.");
        }
        if (aidSnapshots.some((item) => !item.exists())) {
          throw new Error("A financial-aid request changed during review. Refresh and retry.");
        }
        const currentRequest = aidSnapshots.find((item) => item.id === request.id);
        if (!currentRequest) throw new Error("This financial aid request no longer exists.");
        const currentRequestAmount = Number(currentRequest.data().requestedAmount) || 0;
        if (approvedAmount > currentRequestAmount) throw new Error("The request amount changed. Refresh and review the current request.");
        const otherAwards = aidSnapshots
          .filter((item) => item.id !== request.id && ["approved", "partially-approved"].includes(item.data().status))
          .filter((item) => (item.data().awardType || "tuition-once-off") !== "registration-waiver")
          .reduce((sum, item) => sum + Number(item.data().approvedAmount ?? item.data().requestedAmount), 0);
        const otherRegistrationAwards = aidSnapshots
          .filter((item) => item.id !== request.id
            && ["approved", "partially-approved"].includes(item.data().status)
            && item.data().awardType === "registration-waiver")
          .reduce((sum, item) => sum + Number(item.data().approvedAmount ?? item.data().requestedAmount), 0);
        if (awardType === "registration-waiver") {
          if (otherRegistrationAwards + approvedAmount > Number(programSnapshot.data().registrationFee || 0)) {
            throw new Error("Combined registration support cannot exceed the linked programme's registration fee.");
          }
        } else if (otherAwards + approvedAmount > Number(programSnapshot.data().programCost || 0)) {
          throw new Error("Combined tuition support cannot exceed the linked programme's catalogue tuition.");
        }
        const currentStatus = approvedAmount === 0
          ? "declined"
          : approvedAmount === currentRequestAmount ? "approved" : "partially-approved";
        transaction.update(currentRequest.ref, {
          status: currentStatus,
          approvedAmount,
          awardType,
          approvedMonths: approvedAmount > 0 && awardType === "monthly-tuition-support" ? approvedMonths : null,
          reviewedAt: serverTimestamp(),
        });
        transaction.set(doc(collection(db, "applications", request.applicationId, "timeline")), {
          actorUid: auth.currentUser.uid,
          actorName: auth.currentUser.displayName || auth.currentUser.email,
          action: "financial-aid-decision",
          summary: `Provisional ${awardType} award ${currentStatus}: ${formatMoney(approvedAmount)} of ${formatMoney(currentRequestAmount)} requested`,
          createdAt: serverTimestamp(),
        });
      });
    }, `${formatMoney(approvedAmount)} provisional support recorded.`);
  };
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">LEARNER SUPPORT</p><h2>Financial aid requests</h2><p>Record provisional support during affordability review. At offer stage, finalize each request together with the formal offer and its fee calculation.</p></div></div>
      {interestedApplications.length > 0 && <section className="panel table-panel">
        <PanelHeading eyebrow="INITIAL APPLICATION INTEREST" title="Applicants requesting financial-aid contact" />
        <p className="muted">These applicants asked to be contacted about support on the website application. This is not a formal amount request, so no award can be recorded until the learner submits one in the portal.</p>
        <div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Programme</th><th>Application stage</th><th>Status</th></tr></thead><tbody>
          {interestedApplications.map((application) => <tr key={application.id}>
            <td>{application.applicantName}<small>{application.applicantEmail}</small><small>{application.id}</small></td>
            <td>{application.programName || "Programme to be confirmed"}</td>
            <td>{APPLICATION_STAGE_LABELS[application.workflowStage] || humanize(application.workflowStage || "screening")}</td>
            <td><span className="status-pill status-pending">Contact requested</span></td>
          </tr>)}
        </tbody></table></div>
      </section>}
      <section className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Applicant / programme</th><th>Requested</th><th>Award type</th><th>Approved total</th><th>Months</th><th>Reason</th><th>Decision</th></tr></thead><tbody>{requests.map((request) => {
        const draft = { ...getAidAwardDraft(request), ...(awardDrafts[request.id] || {}) };
        const application = applications.find((item) => item.id === request.applicationId);
        const isEditable = application?.workflowStage === "affordability";
        const isOfferStage = application?.workflowStage === "offer";
        return <tr key={request.id}>
          <td>{request.applicantEmail}<small>{application?.programName || request.applicationId}</small><small>{request.applicationId}</small></td>
          <td>{formatMoney(request.requestedAmount)}</td>
          <td><select value={draft.type} disabled={!isEditable} aria-label={`Award type for ${request.applicantEmail}`} onChange={(event) => setAwardDrafts((current) => ({ ...current, [request.id]: { ...draft, type: event.target.value } }))}>{FINANCIAL_AID_TYPES.map((type) => <option value={type.id} key={type.id}>{type.label}</option>)}</select></td>
          <td><label className="aid-award-input"><span className="sr-only">Approved total for {request.applicantEmail}</span><input type="number" min="0" max={request.requestedAmount} step="0.01" disabled={!isEditable} value={draft.amount} onChange={(event) => setAwardDrafts((current) => ({ ...current, [request.id]: { ...draft, amount: event.target.value } }))} /></label></td>
          <td>{draft.type === "monthly-tuition-support" ? <label className="aid-award-input"><span className="sr-only">Support duration in months for {request.applicantEmail}</span><input type="number" min="1" max="36" step="1" disabled={!isEditable} value={draft.months} onChange={(event) => setAwardDrafts((current) => ({ ...current, [request.id]: { ...draft, months: event.target.value } }))} /></label> : "—"}</td>
          <td className="reason-cell">{request.reason}</td>
          <td><span className={`status-pill status-${statusClass(request.status)}`}>{humanize(request.status)}</span><small>{isEditable ? "Provisional" : isOfferStage ? "Finalize with offer" : "Locked after affordability"}</small>{isEditable
            ? <button type="button" className="mini-action approve" onClick={() => recordAward(request)}>Save provisional award</button>
            : isOfferStage && <button type="button" className="mini-action approve" onClick={() => onOpenApplicationStage(request.applicationId, "offer")}>Review in offer</button>}</td>
        </tr>;
      })}{!requests.length && <tr><td colSpan="7" className="empty-table">No aid requests to review.</td></tr>}</tbody></table></div></section>
    </div>
  );
}

function AdminSupportQueue({ tickets, user, runAction, navigationTarget }) {
  const [selectedId, setSelectedId] = useState(
    navigationTarget?.kind === "ticket" ? navigationTarget.recordId : "",
  );
  const selected = tickets.find((ticket) => ticket.id === selectedId);
  const replies = useLiveCollection("supportTickets", selectedId, "replies");
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");
  const myRatings = tickets.filter((ticket) => ticket.assignedAdminUid === user.uid && Number.isInteger(ticket.rating));
  const averageRating = myRatings.length
    ? (myRatings.reduce((sum, ticket) => sum + ticket.rating, 0) / myRatings.length).toFixed(1)
    : "—";
  const teamStandings = Object.values(tickets.reduce((standing, ticket) => {
    if (!ticket.assignedAdminUid || !Number.isInteger(ticket.rating)) return standing;
    const current = standing[ticket.assignedAdminUid] || {
      uid: ticket.assignedAdminUid,
      name: ticket.assignedAdminName || "Admissions team",
      total: 0,
      count: 0,
    };
    current.total += ticket.rating;
    current.count += 1;
    standing[ticket.assignedAdminUid] = current;
    return standing;
  }, {})).map((item) => ({ ...item, average: item.total / item.count }))
    .sort((left, right) => right.average - left.average || right.count - left.count);
  const claimTicket = () => runAction(async () => {
    await requestSupport("claim", { ticketId: selected.id }, user);
  }, "Ticket claimed. You now own the response and resolution.");
  const replyToTicket = async (event) => {
    event.preventDefault();
    if (!selected || !message.trim()) return;
    await runAction(async () => {
      const result = await requestSupport("adminReply", {
        ticketId: selected.id,
        message: message.trim(),
      }, user);
      setMessage("");
      setActionError(result.emailWarning || "");
      if (result.emailWarning) throw new Error(result.emailWarning);
    }, "Reply sent to applicant.");
  };
  const closeTicket = () => runAction(async () => {
    const result = await requestSupport("close", { ticketId: selected.id }, user);
    setActionError(result.emailWarning || "");
    if (result.emailWarning) throw new Error(result.emailWarning);
  }, "Ticket resolved. The applicant has been emailed a secure follow-up and rating link.");
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">LEARNER SERVICES</p><h2>Support queue</h2><p>Claim a request before responding. Website requests from Lisakhanya and myAPI portal requests share this queue.</p></div><span className="count-pill">{tickets.filter(isTicketOpen).length} open</span></div>
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Tickets assigned to you" value={String(tickets.filter((ticket) => ticket.assignedAdminUid === user.uid).length)} icon={TicketCheck} tone="green" />
        <StatCard label="Resolved tickets rated" value={String(myRatings.length)} icon={Star} tone="gold" />
        <StatCard label="Your support standing" value={myRatings.length ? `${averageRating}/5` : "Not rated yet"} icon={BadgeCheck} tone="blue" />
        <StatCard label="Team queue" value={String(tickets.filter((ticket) => !ticket.assignedAdminUid && ticket.status !== "closed").length)} icon={Users} tone="lavender" />
      </div>
      <section className="panel">
        <PanelHeading eyebrow="RESOLVED-CASE FEEDBACK" title="Administrator support standing" />
        {teamStandings.length ? <div className="support-standing-list">{teamStandings.map((standing) => <div className="support-standing-row" key={standing.uid}><span><strong>{standing.name}</strong><small>{standing.count} rated {standing.count === 1 ? "ticket" : "tickets"}</small></span><b>{standing.average.toFixed(1)} / 5</b></div>)}</div> : <p className="muted">Ratings will appear after assigned administrators resolve tickets and applicants submit feedback.</p>}
      </section>
      <div className="content-grid support-grid">
        <section className="panel">
          <PanelHeading eyebrow="INCOMING REQUESTS" title="Ticket queue" />
          {tickets.length ? (
            <div className="ticket-list">
              {tickets.map((ticket) => (
                <button
                  type="button"
                  className={`ticket-row ${selectedId === ticket.id ? "selected" : ""}`}
                  key={ticket.id}
                  onClick={() => { setSelectedId(ticket.id); setActionError(""); }}
                >
                  <span>
                    <strong>{ticket.subject}</strong>
                    <small>{ticket.applicantName || ticket.applicantEmail} · {ticket.source === "website" ? "Lisakhanya · Website" : "Admissions portal"} · {formatDate(ticket.createdAt)}</small>
                  </span>
                  <span className={`status-pill status-${statusClass(ticket.status)}`}>{humanize(ticket.status)}</span>
                </button>
              ))}
            </div>
          ) : <p className="muted">The support queue is empty.</p>}
        </section>
        {selected ? (
          <section className="panel">
            <PanelHeading eyebrow={selected.applicantEmail} title={selected.subject} />
            <div className="ticket-assignment">
              <span>{selected.assignedAdminUid ? `Claimed by ${selected.assignedAdminName || "an administrator"}` : "Unclaimed · first come, first served"}{selected.applicationId ? ` · ${selected.programName || "Application"} #${selected.applicationId}` : ""}</span>
              {!selected.assignedAdminUid ? <button type="button" className="button button-outline" onClick={claimTicket}>Claim ticket <Check size={15} /></button>
                : selected.assignedAdminUid === user.uid ? <span className="status-pill status-approved">Assigned to you</span>
                  : <span className="status-pill status-pending">Assigned to another admin</span>}
            </div>
            <SupportConversation ticket={selected} replies={replies} isAdminViewer viewerUid={user.uid} />
            {actionError && <p className="notice notice-error" role="alert">{actionError}</p>}
            {selected.assignedAdminUid === user.uid && selected.status !== "closed" && (
              <form className="reply-form" onSubmit={replyToTicket}>
                <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Reply to applicant..." required maxLength={1200} />
                <button className="button button-primary" type="submit"><Send size={16} /> Email reply</button>
              </form>
            )}
            {selected.assignedAdminUid === user.uid && selected.status !== "closed" && <button type="button" className="button button-outline top-space" onClick={closeTicket}>Mark resolved <Check size={16} /></button>}
            {selected.assignedAdminUid === user.uid && selected.status === "closed" && <p className="page-footnote">Applicant rating: {selected.rating ? `${selected.rating}/5${selected.ratingComment ? ` · ${selected.ratingComment}` : ""}` : "Awaiting applicant rating."}</p>}
          </section>
        ) : (
          <section className="panel"><EmptyState icon={Headphones} title="Choose a ticket" body="Select a support request to review and respond." /></section>
        )}
      </div>
    </div>
  );
}

function ApplicationTimeline({ application, affordability, assessment, offer }) {
  if (["unsuccessful", "forfeited"].includes(application.workflowStage)) {
    return <div className="soft-note"><CircleHelp size={17} /> {application.workflowStage === "forfeited" ? "This programme choice closed after another offer was accepted." : "This application has reached a final unsuccessful decision."}</div>;
  }
  const stageIndex = Math.max(0, STAGE_ORDER.indexOf(application.workflowStage || "screening"));
  return (
    <div className="journey-list">
      {STAGE_ORDER.map((stage, index) => (
        <div className={`journey-item ${index < stageIndex ? "complete" : ""} ${index === stageIndex ? "current" : ""}`} key={stage}>
          <span className="journey-node">{index < stageIndex ? <Check size={13} /> : index + 1}</span>
          <div><strong>{APPLICATION_STAGE_LABELS[stage]}</strong><p>{stageDescription(stage, index, stageIndex, application, affordability, assessment, offer)}</p></div>
          <span className="journey-state">{index < stageIndex
            ? "Complete"
            : index === stageIndex && stage === "assessment" && assessment?.status === "scheduled"
              ? "Scheduled"
              : index === stageIndex && stage === "assessment" && assessment?.status === "retake-available"
                ? assessment.retakeRequested ? "Retake requested" : "Retake available"
              : index === stageIndex && stage === "assessment" && assessment?.status === "requested"
                ? "Awaiting confirmation"
                : index === stageIndex && stage === "assessment" && ["submitted", "completed"].includes(assessment?.status)
                  ? "Submitted · awaiting feedback"
            : index === stageIndex && stage === "affordability" && affordability?.status === "submitted"
              ? "Submitted · awaiting review"
              : index === stageIndex && stage === "affordability"
                ? "Action needed"
                : index === stageIndex ? "Current" : "Upcoming"}</span>
        </div>
      ))}
    </div>
  );
}

function timelineCategory(event) {
  const value = `${event.action || ""} ${event.summary || ""}`.toLowerCase();
  if (/decision|review|offer|outcome|screening|affordability/.test(value)) return "decisions";
  if (/booking|assessment|schedule|retake|appointment/.test(value)) return "bookings";
  if (/message|email|feedback|support|invitation/.test(value)) return "messages";
  return "decisions";
}

function TimelineEvents({ events, filter = "all" }) {
  const sorted = [...events].sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));
  const visible = filter === "all"
    ? sorted
    : sorted.filter((event) => timelineCategory(event) === filter);
  if (!visible.length) return <p className="muted">No activity matches this filter yet.</p>;
  return <div className="event-list">{visible.slice(0, 12).map((event) => <div className="event-row" key={event.id}><span className="event-marker"><Activity size={14} /></span><div><strong>{event.summary || event.action}</strong><p>{event.actorName || "Admissions"} · {formatDate(event.createdAt)}</p></div></div>)}</div>;
}

function PaymentTable({ payments, downloadPrivateFile }) {
  return <div className="table-scroll"><table><thead><tr><th>Description</th><th>Method / reference</th><th>Date</th><th>Amount</th><th>Proof</th><th>Status</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td>{payment.description}</td><td>{humanize(payment.method)}<small>{payment.reference}</small></td><td>{formatDate(payment.createdAt)}</td><td>{formatMoney(payment.amount)}</td><td>{payment.proofPath ? <button type="button" className="table-link" onClick={() => downloadPrivateFile(payment.proofPath, payment.proofFileName)}><ArrowDownToLine size={13} /> Download</button> : "—"}</td><td><span className={`status-pill status-${statusClass(payment.status)}`}>{humanize(payment.status)}</span></td></tr>)}{!payments.length && <tr><td colSpan="6" className="empty-table">No payments have been submitted.</td></tr>}</tbody></table></div>;
}

function useLiveDoc(collectionName, parentId, childCollection, childId) {
  const [snapshotState, setSnapshotState] = useState({ key: "", value: null });
  const key = `${collectionName}:${parentId || ""}:${childCollection}:${childId}`;
  useEffect(() => {
    if (!parentId) return undefined;
    return onSnapshot(doc(db, collectionName, parentId, childCollection, childId), (snapshot) => {
      setSnapshotState({
        key,
        value: snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null,
      });
    }, (error) => console.error(error));
  }, [collectionName, parentId, childCollection, childId, key]);
  return snapshotState.key === key ? snapshotState.value : null;
}

function useLiveCollection(parentCollection, parentId, childCollection) {
  const [snapshotState, setSnapshotState] = useState({ key: "", items: [] });
  const key = `${parentCollection}:${parentId || ""}:${childCollection}`;
  useEffect(() => {
    if (!parentId) return undefined;
    return onSnapshot(collection(db, parentCollection, parentId, childCollection), (snapshot) => {
      setSnapshotState({
        key,
        items: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
      });
    }, (error) => console.error(error));
  }, [parentCollection, parentId, childCollection, key]);
  return snapshotState.key === key ? snapshotState.items : [];
}

function useApplicantTimelineEvents(applications, user, isAdmin) {
  const applicationIds = useMemo(() => (
    !user || isAdmin
      ? []
      : [...new Set(applications
        .filter((application) => application.applicantUid === user.uid)
        .map((application) => application.id))]
  ), [applications, isAdmin, user]);
  const key = JSON.stringify(applicationIds);
  const [snapshotState, setSnapshotState] = useState({ key: "", events: [] });
  useEffect(() => {
    if (!applicationIds.length) return undefined;
    const eventsByApplication = new Map();
    const unsubscribers = applicationIds.map((applicationId) => onSnapshot(
      collection(db, "applications", applicationId, "timeline"),
      (snapshot) => {
        eventsByApplication.set(applicationId, snapshot.docs.map((item) => ({
          id: item.id,
          applicationId,
          ...item.data(),
        })));
        setSnapshotState({ key, events: [...eventsByApplication.values()].flat() });
      },
      (error) => console.error("Applicant notifications could not be loaded", error),
    ));
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [applicationIds, key]);
  return snapshotState.key === key ? snapshotState.events : [];
}

function useLiveStageReviewHistory(stageId) {
  const [snapshotState, setSnapshotState] = useState({ stageId: "", items: [], error: "" });
  useEffect(() => {
    if (!STAGE_ORDER.includes(stageId)) {
      return undefined;
    }
    const stageReviewsQuery = query(
      collectionGroup(db, "stageReviews"),
      where("stageId", "==", stageId),
    );
    return onSnapshot(stageReviewsQuery, (snapshot) => {
      setSnapshotState({
        stageId,
        items: snapshot.docs
          .map((item) => ({
            ...item.data(),
            id: item.id,
            applicationId: item.ref.parent.parent?.id || "",
          }))
          .sort((left, right) => timestampMillis(right.createdAt) - timestampMillis(left.createdAt)),
        error: "",
      });
    }, (error) => {
      console.error("Stage review history could not be loaded", error);
      setSnapshotState({ stageId, items: [], error: error.message || "Stage review history could not be loaded." });
    });
  }, [stageId]);
  return snapshotState.stageId === stageId ? snapshotState : { stageId, items: [], error: "" };
}

function AdminSetupScreen({ user }) {
  const [form, setForm] = useState({
    fullName: user.displayName || "",
    province: "",
    city: "",
    office: "",
  });
  const [acknowledged, setAcknowledged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const saveSetup = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await user.getIdToken(true);
      await setDoc(doc(db, "adminProfiles", user.uid), {
        uid: user.uid,
        email: user.email,
        fullName: form.fullName.trim(),
        province: form.province,
        city: form.city.trim(),
        office: form.office.trim(),
        accessAcknowledged: true,
        acknowledgementVersion: ADMIN_ACKNOWLEDGEMENT_VERSION,
        acknowledgedAt: serverTimestamp(),
        setupComplete: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (saveError) {
      setError(saveError.message || "Your admin profile could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="login-shell admin-setup-shell">
      <section className="admin-setup-card">
        <span className="login-icon"><ShieldCheck size={23} /></span>
        <p className="eyebrow">ADMINISTRATOR ACCOUNT SETUP</p>
        <h1>Complete your staff profile</h1>
        <p className="admin-setup-intro">
          Complete this profile before opening the admissions workspace. Your role and account email are managed separately.
        </p>
        <form className="admin-setup-form" onSubmit={saveSetup}>
          <label>
            Full name
            <input
              type="text"
              maxLength={120}
              autoComplete="name"
              value={form.fullName}
              onChange={(event) => setForm({ ...form, fullName: event.target.value })}
              required
            />
          </label>
          <label>
            Work email
            <input type="email" value={user.email || ""} readOnly />
          </label>
          <label>
            Province
            <select
              value={form.province}
              onChange={(event) => setForm({ ...form, province: event.target.value })}
              required
            >
              <option value="">Select province</option>
              {[
                "Eastern Cape", "Free State", "Gauteng", "KwaZulu-Natal",
                "Limpopo", "Mpumalanga", "Northern Cape", "North West", "Western Cape",
              ].map((province) => <option key={province} value={province}>{province}</option>)}
            </select>
          </label>
          <label>
            City or town
            <input
              type="text"
              maxLength={100}
              autoComplete="address-level2"
              value={form.city}
              onChange={(event) => setForm({ ...form, city: event.target.value })}
              required
            />
          </label>
          <label className="admin-office-field">
            Office or campus
            <input
              type="text"
              maxLength={120}
              value={form.office}
              onChange={(event) => setForm({ ...form, office: event.target.value })}
              placeholder="Office, campus or team"
              required
            />
          </label>
          <section className="admin-acknowledgement" aria-labelledby="admin-acknowledgement-title">
            <h2 id="admin-acknowledgement-title">Admin access & data-handling acknowledgement</h2>
            <p>As an admissions administrator, I acknowledge that I will:</p>
            <ul>
              <li>Access applicant information only for authorized admissions duties and on a need-to-know basis.</li>
              <li>Keep personal and financial records confidential and use approved institute systems and channels.</li>
              <li>Protect my account, keep case notes accurate, and promptly report suspected data exposure or account compromise.</li>
              <li>Use screening scores as guidance only; admission decisions remain subject to consistent criteria and human review.</li>
            </ul>
            <label className="admin-acknowledgement-check">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
                required
              />
              <span>I have read and acknowledge these access and data-handling requirements.</span>
            </label>
          </section>
          {error && <p className="form-error admin-setup-error" role="alert">{error}</p>}
          <button type="submit" className="button button-primary admin-setup-submit" disabled={saving || !acknowledged}>
            {saving ? "Saving profile..." : "Save profile and continue"}
            {!saving && <ArrowRight size={17} />}
          </button>
        </form>
      </section>
    </main>
  );
}

function VerifyEmailScreen({ user, busy, onResend, onSignOut }) {
  const [verified, setVerified] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(10);
  const [verificationError, setVerificationError] = useState("");

  useEffect(() => {
    if (verified) {
      const countdown = window.setInterval(() => {
        setSecondsRemaining((remaining) => Math.max(remaining - 1, 0));
      }, 1000);
      const redirect = window.setTimeout(() => window.location.replace("/"), 10000);
      return () => {
        window.clearInterval(countdown);
        window.clearTimeout(redirect);
      };
    }

    let active = true;
    let checking = false;
    const checkVerification = async () => {
      if (checking) return;
      checking = true;
      try {
        await reload(user);
        if (user.emailVerified) {
          await user.getIdToken(true);
          if (active) {
            setVerificationError("");
            setVerified(true);
          }
        }
      } catch (error) {
        if (active) setVerificationError(error.message || "Email verification status could not be refreshed.");
      } finally {
        checking = false;
      }
    };

    checkVerification();
    const poll = window.setInterval(checkVerification, 2500);
    return () => {
      active = false;
      window.clearInterval(poll);
    };
  }, [user, verified]);

  return (
    <main className="login-shell">
      <section className="verify-card">
        <span className="login-icon"><ShieldCheck size={23} /></span>
        <p className="eyebrow">ONE QUICK SECURITY STEP</p>
        <h1>{verified ? "Email verified" : "Verify your email"}</h1>
        <p>{verified
          ? `Your email is verified. Redirecting to the admissions portal in ${secondsRemaining} seconds.`
          : <>We sent a verification link to <strong>{user.email}</strong>. This page will continue automatically after you verify.</>}</p>
        {verificationError && <p className="form-error" role="alert">{verificationError}</p>}
        {verified
          ? <button type="button" className="button button-primary" onClick={() => window.location.replace("/")}>Continue to admissions now <ArrowRight size={17} /></button>
          : <>
            <button type="button" className="button button-primary" onClick={onResend} disabled={busy}>Resend verification email <ArrowRight size={17} /></button>
            <button type="button" className="text-button" onClick={onSignOut}>Back to sign in</button>
          </>}
      </section>
    </main>
  );
}

function AccessDeniedScreen({ email, onSignOut }) {
  return (
    <main className="login-shell">
      <section className="verify-card">
        <span className="login-icon"><ShieldCheck size={23} /></span>
        <p className="eyebrow">MYAPI ADMISSIONS</p>
        <h1>Access is invitation-only</h1>
        <p>Your sign-in for <strong>{email}</strong> is valid, but no admissions profile is linked to it. Use the one-time setup link sent by admissions or contact the team for assistance.</p>
        <button type="button" className="button button-primary" onClick={onSignOut}>Return to sign in</button>
      </section>
    </main>
  );
}

function StatCard({ label, value, icon: Icon, tone, onClick, title = "" }) {
  const IconComponent = Icon;
  const className = `stat-card tone-${tone}${onClick ? " stat-card-action" : ""}`;
  const content = <><span className="stat-icon"><IconComponent size={19} /></span><span className="stat-label">{label}</span><strong>{value}</strong>{onClick && <span className="stat-card-hint">Open queue <ArrowRight size={13} /></span>}</>;
  return onClick
    ? <button type="button" className={className} onClick={onClick} title={title || value}>{content}</button>
    : <div className={className} title={title || value}>{content}</div>;
}

function PanelHeading({ eyebrow, title, action, onAction }) {
  return <div className="panel-heading"><div><p className="eyebrow">{eyebrow}</p><h3>{title}</h3></div>{action && <button type="button" className="text-link" onClick={onAction}>{action}<ArrowRight size={15} /></button>}</div>;
}

function SectionTitle({ number, title, status }) {
  return <div className="section-title"><span>{number}</span><div><h4>{title}</h4></div><span className="section-status">{status}</span></div>;
}

function Readback({ label, value }) {
  return <div className="readback"><span>{label}</span><strong>{value || "Not provided"}</strong></div>;
}

function QueueLine({ icon: Icon, label, value, onClick }) {
  const IconComponent = Icon;
  const content = <><span className="queue-icon"><IconComponent size={17} /></span><span>{label}</span><strong>{value}</strong>{onClick && <ArrowRight className="queue-arrow" size={14} />}</>;
  return onClick
    ? <button type="button" className="queue-line queue-line-action" onClick={onClick}>{content}</button>
    : <div className="queue-line">{content}</div>;
}

function Avatar({ src, name, large = false }) {
  const [imageUrl, setImageUrl] = useState(src?.startsWith("drive:") ? "" : src);
  useEffect(() => {
    if (!src?.startsWith("drive:")) {
      setImageUrl(src || "");
      return undefined;
    }
    let objectUrl;
    let active = true;
    const loadImage = async () => {
      try {
        const response = await fetch(`${ADMISSIONS_API_URL}/files`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${await auth.currentUser.getIdToken()}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ action: "download", fileId: src.slice("drive:".length) }),
        });
        if (!response.ok) throw new Error("The profile image could not be loaded.");
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (active) setImageUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      } catch {
        if (active) setImageUrl("");
      }
    };
    loadImage();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);
  return <span className={`avatar ${large ? "avatar-large" : ""}`}>{imageUrl ? <img src={imageUrl} alt="" /> : (name || "A").trim().charAt(0).toUpperCase()}</span>;
}

function EmptyState({ icon: Icon, title, body }) {
  const IconComponent = Icon;
  return <div className="empty-state"><span><IconComponent size={24} /></span><h3>{title}</h3><p>{body}</p></div>;
}

function LoadingScreen({ label }) {
  return <div className="loading-screen"><LoaderCircle size={34} className="spin" /><span>{label}</span></div>;
}

function stageDescription(stage, index, currentIndex, application, affordability, assessment, offer) {
  if (index < currentIndex) {
    if (stage === "screening") return "Complete. Your initial review is finished. Next: continue with your affordability declaration.";
    if (stage === "affordability") return "Complete. Admissions has reviewed your fee plan. Next: complete your entrance assessment.";
    if (stage === "assessment") return "Complete. Your assessment was submitted. Next: admissions will review your application and email a decision.";
    if (stage === "review") return "Complete. Admissions has signed off your application review and is finalizing the programme outcome.";
    if (stage === "offer") return offer?.accepted
      ? "Complete. Your offer is accepted. Next: watch for registration and orientation instructions."
      : "Complete. Your offer response is recorded.";
    return "Complete. Review the activity history for updates.";
  }
  if (index > currentIndex) return "This step will become available when the current step is complete.";
  if (stage === "screening") return "Admissions is completing an initial, human-reviewed pre-screen.";
  if (stage === "affordability" && affordability?.status === "submitted") {
    return "Your declaration is saved. Admissions will review it and open the entrance-assessment step when ready; no fee is due before an accepted offer.";
  }
  if (stage === "affordability") return "Share how you plan to manage programme fees and payments.";
  if (stage === "assessment" && assessment?.status === "scheduled") {
    return `Scheduled for ${formatDate(assessment.date)} at ${assessment.time || "the confirmed time"}${assessment.mode === "online" ? ". Use the secure email link to confirm your details and begin when ready; the timer starts at Begin test." : ` at ${assessment.venue || "the confirmed venue"}.`}`;
  }
  if (stage === "assessment" && assessment?.status === "requested") {
    return `Booking requested for ${formatDate(assessment.date)} at ${assessment.time || "your preferred time"}. Admissions will confirm the appointment and email any access details.`;
  }
  if (stage === "assessment" && assessment?.status === "retake-available") {
    return assessment.retakeRequested
      ? "Your retake request is recorded. Admissions will confirm the new booking and email the access details."
      : "A retake is available. Request it in My Applications so admissions can confirm a new booking.";
  }
  if (stage === "assessment" && assessment?.status === "completed") {
    return "Assessment submitted. Admissions is reviewing the result and will update your application.";
  }
  if (stage === "assessment" && assessment?.status === "submitted") {
    return "Assessment submitted. Admissions is reviewing your responses and will return the final section feedback and next step.";
  }
  if (stage === "assessment") return "Choose an assessment time. After confirmation, your appointment and secure access details will appear here.";
  if (stage === "review") return "Your completed application is with the admissions team.";
  if (stage === "offer") {
    if (application.offer?.accepted) return "Offer accepted. Registration information will follow.";
    if (application.offerDecision === "waitlisted") return "No formal offer has been issued. Admissions will contact you if your standing changes.";
    if (application.offer?.status === "presented") return "A formal offer is ready. Review its terms before accepting or declining.";
    return "Admissions is finalizing your programme outcome. If an offer is approved, its official terms will appear here.";
  }
  return "Await your registration and orientation communication.";
}

function humanize(value = "") {
  return String(value)
    .replaceAll("-", " ")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusClass(value = "") {
  const normalized = value.toLowerCase();
  if (["approved", "verified", "accepted", "completed", "enrolled", "closed"].includes(normalized)) return "approved";
  if (["rejected", "declined", "failed"].includes(normalized)) return "rejected";
  if (["open", "submitted", "in-progress", "requested", "presented"].includes(normalized)) return "pending";
  return "neutral";
}

function timestampMillis(value) {
  if (!value) return 0;
  return value?.toDate ? value.toDate().getTime() : new Date(value).getTime() || 0;
}

function authMessage(error) {
  if (error.code === "auth/popup-blocked") return "Your browser blocked the sign-in popup. Allow popups and try again.";
  if (error.code === "auth/operation-not-allowed") return "This sign-in method is not enabled for the Firebase project yet. Enable it in Firebase Authentication settings.";
  if (error.code === "auth/unauthorized-domain") return "This website domain is not authorized in Firebase Authentication settings.";
  if (error.code === "auth/email-already-in-use") return "An account already uses this email. Sign in instead.";
  if (error.code === "auth/invalid-credential") return "Email or password is not correct.";
  if (error.code === "auth/weak-password") return "Choose a password with at least six characters.";
  return error.message || "Could not complete sign-in. Please try again.";
}

export default PortalApp;
