import { addDoc, collection, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase";

export const APPLICATION_STAGES = [
  "screening",
  "affordability",
  "assessment",
  "review",
  "offer",
  "enrolled",
];

export const APPLICATION_STAGE_LABELS = {
  screening: "Initial screening",
  affordability: "Affordability declaration",
  assessment: "Entrance assessment",
  review: "Application review",
  offer: "Offer of study",
  enrolled: "Registration",
};

export const DEFAULT_SCREENING_CRITERIA = [
  { id: "eligibility", label: "Eligibility alignment", weight: 20 },
  { id: "academic", label: "Academic readiness", weight: 20 },
  { id: "motivation", label: "Motivation and goals", weight: 20 },
  { id: "documents", label: "Application completeness", weight: 20 },
  { id: "affordability", label: "Affordability readiness", weight: 20 },
];

export const FAQS = [
  {
    question: "Why can I not see my application?",
    answer:
      "Sign in with the same verified email address used on your website application. If it still does not appear, send the admissions team a support ticket.",
  },
  {
    question: "When does an application move to the next step?",
    answer:
      "The admissions team reviews each step and updates your timeline. Your next action appears on the dashboard when it is available.",
  },
  {
    question: "How do I make a payment?",
    answer:
      "Use the payment instructions shown for your programme, then submit the payment reference in Payments. The balance changes after the team verifies the payment.",
  },
  {
    question: "Can I change my personal details?",
    answer:
      "Details linked to your application are read-only. You can update your profile summary and picture in Profile; request other corrections through Help.",
  },
];

export const normalizeEmail = (email = "") => email.trim().toLowerCase();

export const formatMoney = (value = 0) =>
  new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

export const formatDate = (value) => {
  if (!value) return "Not set";
  const date = value?.toDate ? value.toDate() : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not set";
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
};

export const stageProgress = (stage) => {
  const index = Math.max(0, APPLICATION_STAGES.indexOf(stage));
  return Math.round(((index + 1) / APPLICATION_STAGES.length) * 100);
};

export const calculateScreeningScore = (criteria, scores) => {
  const totalWeight = criteria.reduce((sum, item) => sum + Number(item.weight || 0), 0);
  if (!totalWeight) return 0;
  const weightedScore = criteria.reduce((sum, item) => {
    const score = Math.max(0, Math.min(5, Number(scores?.[item.id] || 0)));
    return sum + score * Number(item.weight || 0);
  }, 0);
  return Math.round((weightedScore / (totalWeight * 5)) * 100);
};

export const getNextDueDate = (dueDay = 1) => {
  const today = new Date();
  const day = Math.max(1, Math.min(28, Number(dueDay) || 1));
  const dueDate = new Date(today.getFullYear(), today.getMonth(), day);
  if (dueDate < today) dueDate.setMonth(dueDate.getMonth() + 1);
  return dueDate;
};

export const getTotalProgramCost = (application, program) => {
  const offerCost = Number(application?.offer?.totalProgramCost);
  if (offerCost > 0) return offerCost;
  return Number(program?.programCost || 0) + Number(program?.registrationFee || 0);
};

export const addTimelineEvent = async ({
  applicationId,
  actorUid,
  actorName,
  action,
  summary,
}) =>
  addDoc(collection(db, "applications", applicationId, "timeline"), {
    actorUid,
    actorName,
    action,
    summary,
    createdAt: serverTimestamp(),
  });

export const downloadStatement = ({ application, payments, totalCost }) => {
  const verifiedPayments = payments.filter((payment) => payment.status === "verified");
  const paid = verifiedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const rows = [
    ["Azania Paragon Institute — Fee Statement"],
    ["Applicant", application.applicantName || ""],
    ["Programme", application.programName || ""],
    ["Statement date", new Date().toLocaleDateString("en-ZA")],
    [],
    ["Description", "Date", "Reference", "Status", "Amount (ZAR)"],
    ...payments.map((payment) => [
      payment.description || "Payment",
      formatDate(payment.createdAt),
      payment.reference || "",
      payment.status || "submitted",
      Number(payment.amount || 0).toFixed(2),
    ]),
    [],
    ["Programme cost", "", "", "", Number(totalCost || 0).toFixed(2)],
    ["Verified payments", "", "", "", paid.toFixed(2)],
    ["Outstanding balance", "", "", "", Math.max(0, Number(totalCost || 0) - paid).toFixed(2)],
  ];
  const csv = rows
    .map((row) =>
      row
        .map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`)
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `azania-statement-${application.id}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
