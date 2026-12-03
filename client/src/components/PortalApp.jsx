import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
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
  ArrowRight,
  BadgeCheck,
  BookOpen,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FileText,
  GraduationCap,
  HandCoins,
  Headphones,
  LayoutDashboard,
  LoaderCircle,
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
  APPLICATION_STAGES,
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
import { getProgramDurationMonths } from "../lib/programDuration";

const PARTICIPANT_TABS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "applications", label: "My Applications", icon: ClipboardList },
  { id: "payments", label: "Payments", icon: Wallet },
  { id: "aid", label: "Financial Aid", icon: HandCoins },
  { id: "help", label: "Help & support", icon: Headphones },
  { id: "profile", label: "Profile", icon: UserRound },
];

const ADMIN_TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "applicants", label: "Applicants", icon: Users },
  { id: "programs", label: "Programs & criteria", icon: Settings2 },
  { id: "applications", label: "Application progress", icon: ClipboardList },
  { id: "payments", label: "Payments", icon: CreditCard },
  { id: "aid", label: "Financial aid", icon: HandCoins },
  { id: "support", label: "Support queue", icon: TicketCheck },
  { id: "profile", label: "Profile", icon: UserRound },
];

const STAGE_ORDER = ["screening", "affordability", "assessment", "review", "offer", "enrolled"];
const ADMISSIONS_API_URL = "https://azania-paragon.vercel.app/api/admissions";
const SUPPORT_API_URL = "https://azania-paragon.vercel.app/api/support/tickets";
const DRIVE_FILE_LIMIT = 3 * 1024 * 1024;
const ADMIN_ACKNOWLEDGEMENT_VERSION = "azania-admin-access-v1";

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
  const [programs, setPrograms] = useState([]);
  const [payments, setPayments] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [aidRequests, setAidRequests] = useState([]);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [adminTab, setAdminTab] = useState("overview");
  const [theme, setTheme] = useState(() => localStorage.getItem("azania-theme") || "light");
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [notice, setNotice] = useState(null);
  const [dataError, setDataError] = useState("");
  const hasPortalAccess = (isAdmin && adminProfile?.setupComplete === true)
    || profile?.portalAccess === true;

  const notify = (message, kind = "success") => {
    setNotice({ message, kind });
    window.setTimeout(() => setNotice(null), 4200);
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("azania-theme", theme);
  }, [theme]);

  useEffect(() => {
    const handleNavigation = (event) => setActiveTab(event.detail);
    document.addEventListener("navigate-tab", handleNavigation);
    return () => document.removeEventListener("navigate-tab", handleNavigation);
  }, []);

  useEffect(() => onAuthStateChanged(auth, (currentUser) => {
    setUser(currentUser);
    setAuthLoading(false);
    setProfile(null);
    setAdminProfile(null);
    setAccessResolved(false);
    setApplications([]);
    setPrograms([]);
    setPayments([]);
    setTickets([]);
    setAidRequests([]);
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

  const runAction = async (action, successMessage) => {
    setBusy(true);
    try {
      await action();
      if (successMessage) notify(successMessage);
    } catch (error) {
      notify(error.message || "The change could not be saved.", "error");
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

  const currentApplication = applications.find((item) => item.applicantUid === user?.uid)
    || applications[0]
    || null;
  const programById = useMemo(
    () => Object.fromEntries(programs.map((program) => [program.id, program])),
    [programs],
  );
  const currentProgram = currentApplication ? programById[currentApplication.programId] : null;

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

  const tabs = isAdmin ? ADMIN_TABS : PARTICIPANT_TABS;
  const selectedTab = isAdmin ? adminTab : activeTab;
  const setSelectedTab = isAdmin ? setAdminTab : setActiveTab;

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
            return (
              <button
                key={tab.id}
                type="button"
                className={`nav-item ${selectedTab === tab.id ? "active" : ""}`}
                onClick={() => setSelectedTab(tab.id)}
              >
                <Icon size={18} />
                <span>{tab.label}</span>
                {tab.id === "support" && tickets.filter((ticket) => ticket.status === "open").length > 0 && (
                  <span className="nav-count">{tickets.filter((ticket) => ticket.status === "open").length}</span>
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
            <Avatar src={profile?.photoURL || user.photoURL} name={profile?.fullName || user.displayName || user.email} />
            <div className="sidebar-user-copy">
              <strong>{profile?.fullName || user.displayName || "Learner"}</strong>
              <span>{isAdmin ? "Admissions team" : "Applicant"}</span>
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
            <span className="secure-label"><ShieldCheck size={16} /> Secure portal</span>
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
            tab={selectedTab}
            applications={applications}
            programs={programs}
            payments={payments}
            tickets={tickets}
            aidRequests={aidRequests}
            user={user}
            adminProfile={adminProfile}
            runAction={runAction}
            downloadPrivateFile={downloadPrivateFile}
          />
        ) : (
          <ParticipantWorkspace
            tab={selectedTab}
            user={user}
            profile={profile}
            applications={applications}
            programs={programs}
            programById={programById}
            currentApplication={currentApplication}
            currentProgram={currentProgram}
            payments={payments}
            tickets={tickets}
            aidRequests={aidRequests}
            theme={theme}
            setTheme={setTheme}
            runAction={runAction}
            downloadPrivateFile={downloadPrivateFile}
          />
        )}
      </main>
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

function ParticipantWorkspace(props) {
  const {
    tab, user, profile, applications, programs, currentApplication, currentProgram,
    payments, tickets, aidRequests, theme, setTheme, runAction, downloadPrivateFile,
  } = props;
  const [aidForm, setAidForm] = useState({ requestedAmount: "", reason: "" });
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
    if (!currentApplication) return;
    await runAction(async () => {
      await addDoc(collection(db, "financialAidRequests"), {
        applicantUid: user.uid,
        applicationId: currentApplication.id,
        applicantEmail: normalizeEmail(user.email),
        requestedAmount: Number(aidForm.requestedAmount),
        reason: aidForm.reason.trim(),
        status: "pending",
        createdAt: serverTimestamp(),
      });
      setAidForm({ requestedAmount: "", reason: "" });
    }, "Your financial aid request has been submitted.");
  };

  switch (tab) {
    case "applications":
      return (
        <ApplicationsPage
          applications={applications}
          programs={programs}
          user={user}
          runAction={runAction}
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
          form={aidForm}
          setForm={setAidForm}
          onSubmit={createAidRequest}
          hasApplication={Boolean(currentApplication)}
          canApply={currentApplication?.workflowStage !== "screening"}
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
          theme={theme}
          setTheme={setTheme}
          runAction={runAction}
        />
      );
    default:
      return (
        <ApplicantDashboard
          user={user}
          profile={profile}
          program={currentProgram}
          application={currentApplication}
          payments={payments}
          tickets={tickets}
          aidRequests={aidRequests}
        />
      );
  }
}

function ApplicantDashboard({ user, profile, program, application, payments, tickets, aidRequests }) {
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

  const verifiedPayments = payments.filter((payment) => payment.status === "verified");
  const balance = Math.max(
    0,
    getTotalProgramCost(application, program)
      - verifiedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
  );
  const openTickets = tickets.filter((ticket) => ticket.status === "open").length;
  const activeAid = aidRequests.find((request) => request.applicationId === application.id && request.status === "pending");
  const progress = stageProgress(application.workflowStage || "screening");
  const dueDate = getNextDueDate(program?.monthlyDueDay);
  const durationMonths = getProgramDurationMonths(program);

  return (
    <div className="page-stack">
      <section className="welcome-banner">
        <div className="welcome-banner-content">
          <span className="eyebrow eyebrow-on-dark">YOUR JOURNEY, MADE CLEAR</span>
          <h2>Welcome{profile?.fullName || user.displayName ? `, ${(profile?.fullName || user.displayName).split(" ")[0]}` : ""}.</h2>
          <p>Every next step is here, with your admissions team alongside you.</p>
          <div className="progress-heading">
            <span>Application journey</span>
            <strong>{progress}%</strong>
          </div>
          <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
        </div>
        <div className="banner-art"><div className="banner-art-core"><GraduationCap size={42} /></div></div>
      </section>

      <div className="stat-grid">
        <StatCard label="Application standing" value={humanize(application.status || "In progress")} icon={ClipboardList} tone="green" />
        <StatCard label="Outstanding balance" value={formatMoney(balance)} icon={Wallet} tone="gold" />
        <StatCard label="Next payment due" value={balance ? formatDate(dueDate) : "No balance due"} icon={CalendarDays} tone="blue" />
        <StatCard label="Open support requests" value={String(openTickets)} icon={Headphones} tone="lavender" />
      </div>

      <div className="content-grid">
        <section className="panel timeline-panel">
          <PanelHeading eyebrow="YOUR NEXT STEPS" title="Application timeline" action="My Applications" onAction={() => document.dispatchEvent(new CustomEvent("navigate-tab", { detail: "applications" }))} />
          <ApplicationTimeline application={application} />
        </section>
        <section className="panel standing-panel">
          <PanelHeading eyebrow="PROGRAMME" title={application.programName || program?.name || "Your programme"} />
          <div className="standing-detail">
            <span className="status-dot" />
            <div>
              <strong>{humanize(application.status || "In progress")}</strong>
              <span>Current admissions standing</span>
            </div>
          </div>
          <div className="detail-row"><span>Applicant ID</span><strong>{application.id.slice(0, 10).toUpperCase()}</strong></div>
          <div className="detail-row"><span>Programme cost</span><strong>{formatMoney(application.offer?.totalProgramCost || program?.programCost || 0)}</strong></div>
          <div className="detail-row"><span>Programme duration</span><strong>{durationMonths ? `${durationMonths} months` : "To be confirmed"}</strong></div>
          <div className="detail-row"><span>Financial aid</span><strong>{activeAid ? "Under review" : "No active request"}</strong></div>
          <div className="soft-note"><ShieldCheck size={16} /> Your application details are visible only to you and authorized admissions staff.</div>
        </section>
      </div>
      <p className="page-footnote">Signed in as {user.email}</p>
    </div>
  );
}

function ApplicationsPage({ applications, programs, user, runAction }) {
  if (!applications.length) {
    return <EmptyState icon={ClipboardList} title="No linked application yet" body="Your application will appear after admissions links it to your verified email address." />;
  }
  return (
    <div className="page-stack">
      <div className="page-intro">
        <div><p className="eyebrow">APPLICATION CENTRE</p><h2>My Applications</h2></div>
        <span className="count-pill">{applications.length} {applications.length === 1 ? "application" : "applications"}</span>
      </div>
      {applications.map((application) => (
        <ApplicationDetail
          key={application.id}
          application={application}
          program={programs.find((item) => item.id === application.programId)}
          user={user}
          runAction={runAction}
        />
      ))}
    </div>
  );
}

function ApplicationDetail({ application, program, user, runAction }) {
  const finance = useLiveDoc("applications", application.id, "participant", "affordability");
  const assessment = useLiveDoc("applications", application.id, "participant", "assessment");
  const offer = useLiveDoc("applications", application.id, "participant", "offer");
  const timeline = useLiveCollection("applications", application.id, "timeline");
  const [financeForm, setFinanceForm] = useState({ affordability: "", responsibleParty: "", preferredMethod: "", monthlyCapacity: "", notes: "" });
  const [bookingForm, setBookingForm] = useState({ mode: "in-person", date: "", time: "", venue: "" });
  const [proofAttachment, setProofAttachment] = useState(null);
  const [proofUploading, setProofUploading] = useState(false);
  const proofRequired = application.financialProofRequired ?? program?.financialProofRequired;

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
  }, "Retake request sent.");

  const acceptOffer = () => runAction(async () => {
    await updateDoc(doc(db, "applications", application.id, "participant", "offer"), {
      accepted: true,
      termsAccepted: true,
      acceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await addTimelineEvent({
      applicationId: application.id,
      actorUid: user.uid,
      actorName: user.displayName || user.email,
      action: "offer-accepted",
      summary: "Offer of study accepted",
    });
  }, "Offer accepted. The admissions team will share registration details.");

  const showFinance = ["affordability", "assessment", "review", "offer", "enrolled"].includes(application.workflowStage);
  const showAssessment = ["assessment", "review", "offer", "enrolled"].includes(application.workflowStage);
  const showOffer = ["offer", "enrolled"].includes(application.workflowStage);
  const stageIndex = STAGE_ORDER.indexOf(application.workflowStage || "screening");

  return (
    <article className="panel application-card">
      <header className="application-card-header">
        <div>
          <span className="eyebrow">{application.reference || `APPLICATION ${application.id.slice(0, 8).toUpperCase()}`}</span>
          <h3>{application.programName || program?.name || "Programme application"}</h3>
          <p>{application.faculty || program?.faculty || "Azania Paragon Institute"}</p>
        </div>
        <span className={`status-pill status-${statusClass(application.status)}`}>{humanize(application.status || "In progress")}</span>
      </header>
      <div className="application-progress">
        {STAGE_ORDER.map((stage, index) => (
          <div className={`step-node ${index <= stageIndex ? "done" : ""} ${index === stageIndex ? "current" : ""}`} key={stage}>
            <span>{index < stageIndex ? <Check size={13} /> : index + 1}</span>
            <small>{APPLICATION_STAGE_LABELS[stage]}</small>
          </div>
        ))}
      </div>
      {application.workflowStage === "screening" && (
        <div className="soft-note"><Activity size={17} /> Your application is in the initial review stage. The admissions team will open the next step when ready.</div>
      )}
      {showFinance && (
        <section className="workflow-section">
          <SectionTitle number="01" title="Affordability & payment responsibility" status={finance?.status === "submitted" ? "Submitted" : "Action needed"} />
          {finance?.status === "submitted" ? (
            <div className="readback-grid">
              <Readback label="Affordability" value={humanize(finance.affordability)} />
              <Readback label="Fee responsibility" value={finance.responsibleParty} />
              <Readback label="Preferred payment option" value={humanize(finance.preferredMethod)} />
              <Readback label="Monthly capacity" value={formatMoney(finance.monthlyCapacity)} />
              {finance.notes && <Readback label="Notes for admissions" value={finance.notes} />}
            </div>
          ) : (
            <form className="form-grid" onSubmit={saveFinance}>
              <label>Can you meet the expected programme fees?
                <select required value={financeForm.affordability} onChange={(event) => setFinanceForm({ ...financeForm, affordability: event.target.value })}>
                  <option value="">Select an option</option><option value="yes">Yes</option><option value="partially">Partially</option><option value="need-support">I need support</option>
                </select>
              </label>
              <label>Who will be responsible for fees?
                <input required value={financeForm.responsibleParty} onChange={(event) => setFinanceForm({ ...financeForm, responsibleParty: event.target.value })} placeholder="Applicant, sponsor, family..." />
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
                <label className="full-span upload-proof"><FileCheck2 size={17} /> Attach proof of affordability
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={attachFinancialProof} disabled={proofUploading} />
                  <span>{proofUploading ? "Uploading proof..." : proofAttachment?.proofFileName || "PDF, JPG or PNG · up to 3 MB"}</span>
                </label>
              )}
              <div className="full-span"><button className="button button-primary" type="submit">Save declaration <ArrowRight size={16} /></button></div>
            </form>
          )}
        </section>
      )}

      {showAssessment && (
        <section className="workflow-section">
          <SectionTitle number="02" title="Entrance assessment" status={humanize(assessment?.status || "Not scheduled")} />
          {assessment?.status === "scheduled" || assessment?.status === "completed" || assessment?.status === "retake-available" ? (
            <div className="assessment-detail">
              <div className="assessment-booking">
                <CalendarDays size={20} />
                <div><strong>{assessment.date ? formatDate(assessment.date) : "Booking date to be confirmed"}</strong><span>{assessment.time || "Time pending"} · {humanize(assessment.mode || "in-person")}</span><span>{assessment.venue || "Venue pending"}</span></div>
              </div>
              <div className="assessment-result">
                <span className="eyebrow">ASSESSMENT STATUS</span>
                <strong>{humanize(assessment.status)}</strong>
                {assessment.gradeAggregate && <span>Grade aggregate: {assessment.gradeAggregate}</span>}
                {assessment.result && <span>Outcome: {humanize(assessment.result)}</span>}
                {assessment.status === "retake-available" && !assessment.retakeRequested && (
                  <button type="button" className="button button-outline" onClick={requestRetake}>Request available retake</button>
                )}
              </div>
            </div>
          ) : assessment?.status === "requested" ? (
            <div className="soft-note"><CalendarDays size={17} /> Your booking request for {formatDate(assessment.date)} at {assessment.time} has been received. Admissions will confirm the final booking.</div>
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
        </section>
      )}

      {application.workflowStage === "review" && (
        <section className="workflow-section review-message">
          <BadgeCheck size={23} />
          <div><strong>Thank you for completing your application.</strong><p>Your application is now under review. A decision will be communicated through the email address on your account.</p></div>
        </section>
      )}

      {showOffer && (
        <section className="workflow-section">
          <SectionTitle number="03" title="Offer of study" status={offer?.accepted ? "Accepted" : offer?.status === "presented" ? "Ready to review" : "Preparing"} />
          {offer?.status === "presented" ? (
            <div className="offer-card">
              <div className="offer-cost-grid">
                <Readback label="Programme cost" value={formatMoney(offer.totalProgramCost)} />
                <Readback label="Registration fee" value={formatMoney(offer.registrationFee)} />
                <Readback label="Monthly instalment" value={formatMoney(offer.monthlyInstallment)} />
                <Readback label="Offer valid until" value={formatDate(offer.validUntil)} />
              </div>
              <h4>Terms and conditions</h4>
              <p className="offer-terms">{offer.terms}</p>
              {offer.accepted ? (
                <div className="success-callout"><CheckCircle2 size={18} /> Offer accepted on {formatDate(offer.acceptedAt)}. Please await your registration and orientation communications.</div>
              ) : (
                <button type="button" className="button button-primary" onClick={acceptOffer}>Accept offer and terms <Check size={17} /></button>
              )}
            </div>
          ) : (
            <div className="soft-note"><FileText size={17} /> Your admissions team is preparing the offer details. You will be notified when it is ready.</div>
          )}
        </section>
      )}

      {application.workflowStage === "enrolled" && (
        <div className="success-callout"><GraduationCap size={20} /> Offer accepted. Await your registration email and orientation information, if applicable.</div>
      )}
      <section className="workflow-section timeline-section">
        <SectionTitle number="04" title="Activity and updates" status={`${timeline.length} updates`} />
        <TimelineEvents events={timeline} />
      </section>
    </article>
  );
}

function PaymentsPage({ application, program, payments, user, runAction, downloadPrivateFile }) {
  const [form, setForm] = useState({ amount: "", method: "bank-transfer", reference: "", description: "", proofPath: "", proofFileName: "" });
  const [uploadingProof, setUploadingProof] = useState(false);
  const applicationPayments = payments.filter((payment) => !application || payment.applicationId === application.id);
  const verified = applicationPayments.filter((payment) => payment.status === "verified");
  const totalPaid = verified.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const totalCost = getTotalProgramCost(application, program);
  const balance = Math.max(0, totalCost - totalPaid);
  const durationMonths = getProgramDurationMonths(program);
  const submitPayment = async (event) => {
    event.preventDefault();
    if (!application) return;
    await runAction(async () => {
      await addDoc(collection(db, "payments"), {
        applicantUid: user.uid,
        applicationId: application.id,
        applicantEmail: normalizeEmail(user.email),
        amount: Number(form.amount),
        method: form.method,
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
        summary: `Payment of ${formatMoney(form.amount)} submitted for verification`,
      });
      setForm({ amount: "", method: "bank-transfer", reference: "", description: "", proofPath: "", proofFileName: "" });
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
      <div className="page-intro"><div><p className="eyebrow">FEES & PAYMENT PLAN</p><h2>Payments</h2></div><button type="button" className="button button-outline" onClick={() => downloadStatement({ application, payments: applicationPayments, totalCost })}><ArrowDownToLine size={17} /> Download statement</button></div>
      <div className="payment-summary-grid">
        <StatCard label="Programme cost" value={formatMoney(totalCost)} icon={GraduationCap} tone="green" />
        <StatCard label="Verified payments" value={formatMoney(totalPaid)} icon={CheckCircle2} tone="blue" />
        <StatCard label="Current balance" value={formatMoney(balance)} icon={Wallet} tone="gold" />
        <StatCard label="Next instalment due" value={balance ? formatDate(getNextDueDate(program?.monthlyDueDay)) : "No balance due"} icon={CalendarDays} tone="lavender" />
      </div>
      <div className="content-grid payment-content-grid">
        <section className="panel">
          <PanelHeading eyebrow="HOW TO PAY" title="Available payment options" />
          <div className="payment-instructions">
            <span className="payment-method-icon"><CreditCard size={22} /></span>
            <div><strong>{humanize(program?.paymentMethodLabel || "Bank transfer or in-person")}</strong><p>{program?.paymentInstructions || "Admissions will confirm the payment channel and account details for your programme. Do not send funds to personal accounts."}</p></div>
          </div>
          <div className="info-callout"><ShieldCheck size={17} /> This portal records payments; your balance changes only after an authorized staff member verifies a submitted payment.</div>
          <div className="cost-breakdown">
            <h4>Programme fee breakdown</h4>
            <div className="detail-row"><span>Programme tuition</span><strong>{formatMoney(program?.programCost || totalCost)}</strong></div>
            <div className="detail-row"><span>Registration fee</span><strong>{formatMoney(application.offer?.registrationFee || program?.registrationFee || 0)}</strong></div>
            <div className="detail-row"><span>Estimated duration</span><strong>{durationMonths ? `${durationMonths} months` : "To be confirmed"}</strong></div>
            <div className="detail-row total-row"><span>Total programme cost</span><strong>{formatMoney(totalCost)}</strong></div>
            <p className="page-footnote">Monthly due day: {program?.monthlyDueDay || "To be confirmed"} · Monthly instalment: {formatMoney(application.offer?.monthlyInstallment || program?.monthlyInstallment || 0)}</p>
          </div>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="PAYMENT RECORD" title="Submit a payment" />
          {["offer", "enrolled"].includes(application.workflowStage) ? <form className="form-stack" onSubmit={submitPayment}>
            <label>Amount paid (ZAR)<input type="number" min="1" max={balance || undefined} step="0.01" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
            <label>Payment method<select value={form.method} onChange={(event) => setForm({ ...form, method: event.target.value })}><option value="bank-transfer">Bank transfer</option><option value="in-person">In-person payment</option><option value="sponsor">Sponsor / employer</option><option value="other">Other method</option></select></label>
            <label>Payment reference<input required maxLength={100} value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} placeholder="Bank or receipt reference" /></label>
            <label>Description <span className="optional">(optional)</span><input maxLength={120} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="e.g. June tuition instalment" /></label>
            <label>Proof of payment <span className="optional">(optional)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={attachPaymentProof} disabled={uploadingProof} /><span className="field-note">{uploadingProof ? "Uploading..." : form.proofFileName || "PDF, JPG or PNG · up to 3 MB"}</span></label>
            <button type="submit" className="button button-primary">Submit for verification <ArrowRight size={17} /></button>
          </form>
            : <div className="soft-note"><CircleHelp size={17} /> Payment submission opens once admissions issues an offer. Your current programme costs are shown above.</div>}
        </section>
      </div>
      <section className="panel">
        <PanelHeading eyebrow="TRANSACTION HISTORY" title="Payment activity" />
        <PaymentTable payments={applicationPayments} downloadPrivateFile={downloadPrivateFile} />
      </section>
    </div>
  );
}

function FinancialAidPage({ requests, form, setForm, onSubmit, hasApplication, canApply }) {
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">SUPPORT OPTIONS</p><h2>Financial Aid</h2><p>Tell us what support you need. The admissions team will assess your request against programme criteria.</p></div></div>
      <section className="panel financial-aid-hero"><div className="aid-icon"><HandCoins size={27} /></div><div><h3>Explore financial support</h3><p>Financial aid is reviewed individually and is not guaranteed. You can follow each request here.</p></div></section>
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="NEW REQUEST" title="Request financial aid" />
          {!hasApplication ? <p className="muted">A linked application is required before requesting aid.</p> : !canApply ? <div className="soft-note"><CircleHelp size={17} /> Financial aid requests open after the initial screening step.</div> : (
            <form className="form-stack" onSubmit={onSubmit}>
              <label>Amount requested (ZAR)<input type="number" min="1" step="50" required value={form.requestedAmount} onChange={(event) => setForm({ ...form, requestedAmount: event.target.value })} /></label>
              <label>Why are you requesting support?<textarea required minLength={20} maxLength={1200} rows="5" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
              <div className="info-callout"><FileCheck2 size={17} /> Admissions may request supporting proof depending on your circumstances.</div>
              <button className="button button-primary" type="submit">Submit request <ArrowRight size={17} /></button>
            </form>
          )}
        </section>
        <section className="panel">
          <PanelHeading eyebrow="YOUR REQUESTS" title="Request history" />
          {requests.length ? <div className="request-list">{requests.map((request) => <div className="request-row" key={request.id}><div><strong>{formatMoney(request.requestedAmount)}</strong><span>{formatDate(request.createdAt)}</span></div><span className={`status-pill status-${statusClass(request.status)}`}>{humanize(request.status)}</span></div>)}</div> : <p className="muted">No financial aid requests yet.</p>}
        </section>
      </div>
    </div>
  );
}

function HelpPage({ tickets, form, setForm, onSubmit }) {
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
      <div className="page-intro"><div><p className="eyebrow">WE’RE HERE TO HELP</p><h2>Help & support</h2></div></div>
      <section className="panel faq-panel">
        <PanelHeading eyebrow="QUICK ANSWERS" title="Frequently asked questions" />
        <div className="faq-grid">{FAQS.map((faq) => <details className="faq-item" key={faq.question}><summary>{faq.question}<ChevronDown size={16} /></summary><p>{faq.answer}</p></details>)}</div>
      </section>
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="CONTACT ADMISSIONS" title="Create a support ticket" />
          <form className="form-stack" onSubmit={onSubmit}>
            <label>Topic<select value={form.category || "other"} onChange={(event) => setForm({ ...form, category: event.target.value })}><option value="admissions">Admissions</option><option value="portal-account">Portal access</option><option value="application">Application progress</option><option value="payments">Fees and payments</option><option value="financial-aid">Financial aid</option><option value="technical">Website or technical issue</option><option value="other">Something else</option></select></label>
            <label>Subject<input required maxLength={120} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} placeholder="What do you need help with?" /></label>
            <label>Message<textarea required minLength={10} maxLength={2000} rows="5" value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} placeholder="Describe your question or issue..." /></label>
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
          <p className="ticket-original">{selectedTicket.message}</p>
          <TimelineEvents events={replies.map((item) => ({ ...item, actorName: item.authorName, summary: item.message }))} />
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

function ProfilePage({ user, profile, applications, theme, setTheme, runAction }) {
  const [summaryDraft, setSummaryDraft] = useState({ uid: "", value: "" });
  const summary = summaryDraft.uid === user.uid ? summaryDraft.value : profile?.profileSummary || "";
  const [uploading, setUploading] = useState(false);
  const saveSummary = (event) => {
    event.preventDefault();
    runAction(() => updateDoc(doc(db, "users", user.uid), {
      profileSummary: summary.trim(),
      updatedAt: serverTimestamp(),
    }), "Profile summary saved.");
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
      const { path } = await uploadApplicationFile("", "profile-photo", file);
      await updateDoc(doc(db, "users", user.uid), { photoURL: path, updatedAt: serverTimestamp() });
    } catch (error) {
      window.alert(`Profile picture could not be uploaded: ${error.message}`);
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };
  const application = applications.find((item) => item.applicantUid === user.uid) || applications[0];

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">YOUR DETAILS</p><h2>Profile</h2><p>Application details are read-only; only your profile summary and picture can be changed.</p></div></div>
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
            <Readback label="Student / applicant ID" value={application?.studentId || "Assigned by admissions"} />
            <Readback label="Faculty" value={application?.faculty} />
            <Readback label="Programme" value={application?.programName} />
            <Readback label="Application status" value={humanize(application?.status || "Awaiting link")} />
          </div>
          <p className="page-footnote">For corrections to official application information, contact admissions through Help.</p>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="ABOUT YOU" title="Profile summary" />
          <form className="form-stack" onSubmit={saveSummary}>
            <label>Share a brief introduction or learning goal
              <textarea rows="7" maxLength={500} value={summary} onChange={(event) => setSummaryDraft({ uid: user.uid, value: event.target.value })} placeholder="Tell your learning team what motivates you..." />
              <span className="character-count">{summary.length}/500</span>
            </label>
            <button className="button button-primary" type="submit">Save summary <Check size={16} /></button>
          </form>
          <div className="profile-theme">
            <div><strong>Appearance</strong><span>Choose a comfortable reading theme.</span></div>
            <button type="button" className="button button-outline" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}{theme === "dark" ? "Light" : "Dark"} mode</button>
          </div>
        </section>
      </div>
    </div>
  );
}

function AdminWorkspace({ tab, applications, programs, payments, tickets, aidRequests, user, adminProfile, runAction, downloadPrivateFile }) {
  const [selectedApplicationId, setSelectedApplicationId] = useState("");
  const selectedApplication = applications.find((item) => item.id === selectedApplicationId) || applications[0];

  if (tab === "profile") {
    return <AdminProfilePage user={user} profile={adminProfile} />;
  }
  if (tab === "applicants") {
    return <AdminApplicants applications={applications} programs={programs} user={user} runAction={runAction} />;
  }
  if (tab === "programs") {
    return <AdminPrograms programs={programs} user={user} runAction={runAction} />;
  }
  if (tab === "applications") {
    return (
      <AdminApplicationProgress
        applications={applications}
        programs={programs}
        selectedApplication={selectedApplication}
        selectedApplicationId={selectedApplicationId}
        setSelectedApplicationId={setSelectedApplicationId}
        user={user}
        runAction={runAction}
        downloadPrivateFile={downloadPrivateFile}
      />
    );
  }
  if (tab === "payments") return <AdminPayments payments={payments} applications={applications} runAction={runAction} downloadPrivateFile={downloadPrivateFile} />;
  if (tab === "aid") return <AdminAidRequests requests={aidRequests} runAction={runAction} />;
  if (tab === "support") return <AdminSupportQueue tickets={tickets} user={user} runAction={runAction} />;
  return <AdminOverview applications={applications} programs={programs} payments={payments} tickets={tickets} aidRequests={aidRequests} />;
}

function AdminOverview({ applications, programs, payments, tickets, aidRequests }) {
  const waiting = applications.filter((application) => application.workflowStage === "screening").length;
  const inProgress = applications.filter((application) => !["enrolled", "declined"].includes(application.workflowStage)).length;
  const paymentReview = payments.filter((payment) => payment.status === "submitted").length;
  const openTickets = tickets.filter((ticket) => ticket.status === "open").length;
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">OPERATIONS SNAPSHOT</p><h2>Admissions overview</h2><p>Live workload from applications, payment submissions and learner support.</p></div></div>
      <div className="stat-grid admin-stat-grid">
        <StatCard label="Applicant records" value={String(applications.length)} icon={Users} tone="green" />
        <StatCard label="Awaiting first review" value={String(waiting)} icon={Search} tone="gold" />
        <StatCard label="Active journeys" value={String(inProgress)} icon={Activity} tone="blue" />
        <StatCard label="Payments to verify" value={String(paymentReview)} icon={CreditCard} tone="lavender" />
      </div>
      <div className="content-grid">
        <section className="panel">
          <PanelHeading eyebrow="ADMISSIONS PIPELINE" title="Application stages" />
          <div className="pipeline-list">{STAGE_ORDER.map((stage) => <div className="pipeline-row" key={stage}><span>{APPLICATION_STAGE_LABELS[stage]}</span><strong>{applications.filter((application) => application.workflowStage === stage).length}</strong><div className="pipeline-bar"><span style={{ width: `${applications.length ? (applications.filter((application) => application.workflowStage === stage).length / applications.length) * 100 : 0}%` }} /></div></div>)}</div>
        </section>
        <section className="panel">
          <PanelHeading eyebrow="NEEDS ATTENTION" title="Staff queues" />
          <QueueLine icon={CreditCard} label="Payment submissions awaiting verification" value={paymentReview} />
          <QueueLine icon={Headphones} label="Open learner support tickets" value={openTickets} />
          <QueueLine icon={HandCoins} label="Financial aid requests pending review" value={aidRequests.filter((request) => request.status === "pending").length} />
          <div className="info-callout top-space"><ShieldCheck size={17} /> Admin access is managed through the protected Firebase <code>admins</code> collection.</div>
        </section>
      </div>
      <section className="panel">
        <PanelHeading eyebrow="PROGRAMME CATALOGUE" title="Currently accepting applications" />
        <div className="program-mini-grid">{programs.filter((program) => program.acceptingApplications).map((program) => <div className="program-mini" key={program.id}><span className="status-dot" /><strong>{program.name}</strong><span>{formatMoney(program.programCost)}</span></div>)}</div>
        {!programs.some((program) => program.acceptingApplications) && <p className="muted">No programmes are currently accepting applications.</p>}
      </section>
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

function AdminApplicants({ applications, programs, user, runAction }) {
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [form, setForm] = useState({ applicantName: "", applicantEmail: "", studentId: "", programId: "" });
  const [syncSummary, setSyncSummary] = useState("");
  const filtered = applications.filter((application) => `${application.applicantName} ${application.applicantEmail} ${application.studentId} ${application.programName}`.toLowerCase().includes(search.toLowerCase()));
  const acceptingPrograms = programs.filter((program) => program.acceptingApplications);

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
      const application = await addDoc(collection(db, "applications"), {
        applicantUid: null,
        applicantName: form.applicantName.trim(),
        applicantEmail: normalizeEmail(form.applicantEmail),
        studentId: form.studentId.trim(),
        programId: program.id,
        programName: program.name,
        faculty: program.faculty || "",
        status: "Awaiting pre-review",
        workflowStage: "screening",
        screeningScores: {},
        screeningScore: 0,
        source: "admin-entry",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: application.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "application-record-created",
        summary: "Applicant record created by admissions",
      });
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
      {showForm && (
        <section className="panel">
          <PanelHeading eyebrow="NEW APPLICANT RECORD" title="Create an application record" />
          <form className="form-grid" onSubmit={createApplicant}>
            <label>Applicant name<input required value={form.applicantName} onChange={(event) => setForm({ ...form, applicantName: event.target.value })} /></label>
            <label>Application email<input type="email" required value={form.applicantEmail} onChange={(event) => setForm({ ...form, applicantEmail: event.target.value })} /></label>
            <label>Student / applicant ID<input value={form.studentId} onChange={(event) => setForm({ ...form, studentId: event.target.value })} /></label>
            <label>Programme<select required value={form.programId} onChange={(event) => setForm({ ...form, programId: event.target.value })}><option value="">Select an open programme</option>{acceptingPrograms.map((program) => <option value={program.id} key={program.id}>{program.name}</option>)}</select></label>
            <div className="full-span info-callout"><CircleHelp size={17} /> After the five-aspect pre-review is complete, admissions can email a one-time password setup link to this address.</div>
            <div className="full-span"><button type="submit" className="button button-primary">Create record <ArrowRight size={17} /></button></div>
          </form>
        </section>
      )}
      <section className="panel table-panel">
        <div className="table-toolbar"><PanelHeading eyebrow="ALL RECORDS" title={`${filtered.length} applicants`} /><label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search applicants" /></label></div>
        <div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Programme</th><th>Stage</th><th>Screening score</th><th>Standing</th></tr></thead><tbody>
          {filtered.map((application) => <tr key={application.id}><td><strong>{application.applicantName}</strong><small>{application.applicantEmail}</small></td><td>{application.programName}</td><td>{APPLICATION_STAGE_LABELS[application.workflowStage] || "Initial screening"}</td><td>{application.screeningScore ?? 0}/100</td><td><span className={`status-pill status-${statusClass(application.status)}`}>{humanize(application.status || "Awaiting review")}</span></td></tr>)}
          {!filtered.length && <tr><td colSpan="5" className="empty-table">No applicant records match this search.</td></tr>}
        </tbody></table></div>
      </section>
      <p className="page-footnote">Sync imports current applications from the website’s Admissions sheet. Waitlist rows are excluded; existing admissions decisions and applicant progress are preserved.</p>
    </div>
  );
}

function AdminPrograms({ programs, user, runAction }) {
  const [editingProgramId, setEditingProgramId] = useState("");
  const [form, setForm] = useState({
    name: "", faculty: "", programCost: "", registrationFee: "", monthlyInstallment: "",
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
        name: "", faculty: "", programCost: "", registrationFee: "", monthlyInstallment: "",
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
      programCost: String(program.programCost || ""),
      registrationFee: String(program.registrationFee || ""),
      monthlyInstallment: String(program.monthlyInstallment || ""),
      monthlyDueDay: String(program.monthlyDueDay || 1),
      acceptingApplications: Boolean(program.acceptingApplications),
      financialProofRequired: Boolean(program.financialProofRequired),
      retakeAllowed: Boolean(program.retakeAllowed),
      softReviewThreshold: String(program.softReviewThreshold ?? 60),
      paymentMethodLabel: program.paymentMethodLabel || "Bank transfer or in-person",
      paymentInstructions: program.paymentInstructions || "",
      criteria: program.criteria?.length === 5 ? program.criteria : DEFAULT_SCREENING_CRITERIA,
    });
  };
  const toggleAccepting = (program) => runAction(() => updateDoc(doc(db, "programs", program.id), {
    acceptingApplications: !program.acceptingApplications,
    updatedAt: serverTimestamp(),
  }), program.acceptingApplications ? "Applications paused for this programme." : "Programme is now accepting applications.");

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">PROGRAMME GOVERNANCE</p><h2>Programs & criteria</h2><p>Only open programmes can be attached to a new applicant record. Screening is a staff aid, not an automatic decision.</p></div></div>
      <section className="panel">
        <PanelHeading eyebrow="CURRENT CATALOGUE" title="Programme availability" />
        <div className="program-list">{programs.map((program) => {
          const durationMonths = getProgramDurationMonths(program);
          return (
            <div className="program-row" key={program.id}>
              <div>
                <strong>{program.name}</strong>
                <span>{program.faculty} · {formatMoney(program.programCost)} · {durationMonths ? `${durationMonths} months` : "Duration to be confirmed"}</span>
                <small>{program.criteria?.length || 5} pre-review criteria · {program.financialProofRequired ? "Proof may be required" : "No default proof requirement"} · {program.retakeAllowed ? "Retake available" : "No retake by default"}</small>
              </div>
              <div className="inline-actions">
                <button type="button" className="button button-outline" onClick={() => editProgram(program)}>Edit</button>
                <button type="button" className={`status-pill ${program.acceptingApplications ? "status-approved" : "status-neutral"}`} onClick={() => toggleAccepting(program)}>{program.acceptingApplications ? "Accepting applications" : "Closed"}</button>
              </div>
            </div>
          );
        })}
          {!programs.length && <p className="muted">Add programmes below. No programme is assumed to be open by default.</p>}</div>
      </section>
      <section className="panel">
        <PanelHeading eyebrow="CONFIGURE" title="Add a programme" />
        <form className="form-grid" onSubmit={createProgram}>
          <label>Programme name<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Faculty / pathway<input required value={form.faculty} onChange={(event) => setForm({ ...form, faculty: event.target.value })} /></label>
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
          <div className="full-span"><button type="submit" className="button button-primary">{editingProgramId ? "Update programme" : "Save programme and criteria"} <Check size={17} /></button>{editingProgramId && <button type="button" className="text-button" onClick={() => { setEditingProgramId(""); setForm({ name: "", faculty: "", programCost: "", registrationFee: "", monthlyInstallment: "", monthlyDueDay: "1", acceptingApplications: false, financialProofRequired: false, retakeAllowed: false, softReviewThreshold: "60", paymentMethodLabel: "Bank transfer or in-person", paymentInstructions: "", criteria: DEFAULT_SCREENING_CRITERIA }); }}>Cancel editing</button>}</div>
        </form>
      </section>
    </div>
  );
}

function AdminApplicationProgress({ applications, programs, selectedApplication, selectedApplicationId, setSelectedApplicationId, user, runAction, downloadPrivateFile }) {
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [scoreDraft, setScoreDraft] = useState({ applicationId: "", values: {} });
  const [assessmentForm, setAssessmentForm] = useState({ date: "", time: "", venue: "", gradeAggregate: "", result: "pass" });
  const [offerForm, setOfferForm] = useState({ totalProgramCost: "", registrationFee: "", monthlyInstallment: "", validUntil: "", terms: "" });
  const [statusDraft, setStatusDraft] = useState({ applicationId: "", value: "" });
  const scores = scoreDraft.applicationId === selectedApplication?.id
    ? scoreDraft.values
    : selectedApplication?.screeningScores || {};
  const statusNote = statusDraft.applicationId === selectedApplication?.id
    ? statusDraft.value
    : selectedApplication?.status || "";
  const program = programs.find((item) => item.id === selectedApplication?.programId);
  const criteria = program?.criteria?.length === 5 ? program.criteria : DEFAULT_SCREENING_CRITERIA;
  const assessment = useLiveDoc("applications", selectedApplication?.id, "participant", "assessment");
  const finance = useLiveDoc("applications", selectedApplication?.id, "participant", "affordability");
  const offer = useLiveDoc("applications", selectedApplication?.id, "participant", "offer");
  const timeline = useLiveCollection("applications", selectedApplication?.id, "timeline");
  const reviewComplete = criteria.every((criterion) => Number.isFinite(Number(scores[criterion.id])));
  const currentScore = reviewComplete ? calculateScreeningScore(criteria, scores) : null;
  const softReviewThreshold = Number(program?.softReviewThreshold ?? 60);
  const recommendation = reviewComplete
    ? currentScore >= softReviewThreshold
      ? "At or above the configured continuation indicator"
      : "Below the configured indicator — consider closer review"
    : "Complete all five ratings to calculate";

  const saveScreening = () => {
    if (!reviewComplete) {
      window.alert("Score all five criteria before saving the pre-review.");
      return;
    }
    return runAction(async () => {
      await updateDoc(doc(db, "applications", selectedApplication.id), {
        screeningScores: scores,
        screeningScore: currentScore,
        status: "Pre-review complete",
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: selectedApplication.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "screening-scored",
        summary: `Soft pre-review score recorded: ${currentScore}/100`,
      });
    }, "Soft pre-review saved.");
  };

  const sendAccessInvitation = () => {
    if (!reviewComplete || selectedApplication.screeningScore !== currentScore) {
      window.alert("Complete and save the five-aspect soft review before approving continuation.");
      return;
    }
    if (!selectedApplication.applicantEmail || !selectedApplication.applicantEmail.includes("@")) {
      window.alert("Add a valid applicant email before sending portal access.");
      return;
    }

    setInvitationBusy(true);
    return runAction(async () => {
      const invitationId = crypto.randomUUID().replace(/-/g, "");
      const invitationRef = doc(db, "invitations", invitationId);
      const applicationRef = doc(db, "applications", selectedApplication.id);
      const batch = writeBatch(db);

      if (selectedApplication.invitationId) {
        const previousInvitationRef = doc(db, "invitations", selectedApplication.invitationId);
        const previousInvitation = await getDoc(previousInvitationRef);
        if (previousInvitation.exists() && ["pending", "sent"].includes(previousInvitation.data().status)) {
          batch.update(previousInvitationRef, {
            status: "revoked",
            updatedAt: serverTimestamp(),
          });
        }
      }

      batch.set(invitationRef, {
        applicationId: selectedApplication.id,
        targetEmail: normalizeEmail(selectedApplication.applicantEmail),
        applicantName: selectedApplication.applicantName || "",
        status: "pending",
        expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(applicationRef, {
        invitationId,
        invitationStatus: "pending",
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const response = await fetch(`${ADMISSIONS_API_URL}/send-invitation`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${await user.getIdToken(true)}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ invitationId }),
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("The invitation service returned an unreadable response. Check invitation status before retrying.");
      }
      if (!response.ok) throw new Error(result.error || "The one-time access email could not be sent.");

    }, "One-time setup invitation sent. Applicant can now continue to affordability.")
      .finally(() => setInvitationBusy(false));
  };

  const saveAssessment = async (event) => {
    event.preventDefault();
    if (!selectedApplication) return;
    const confirmingBooking = !assessment || assessment.status === "requested" || assessment.retakeRequested;
    const assessmentValues = {
      ...assessmentForm,
      date: assessmentForm.date || assessment?.date || "",
      time: assessmentForm.time || assessment?.time || "",
      venue: assessmentForm.venue || assessment?.venue || "",
      gradeAggregate: assessmentForm.gradeAggregate || assessment?.gradeAggregate || "",
    };
    if (confirmingBooking && (!assessmentValues.date || !assessmentValues.time || !assessmentValues.venue.trim())) {
      window.alert("Enter the confirmed assessment date, time and venue or proctoring details.");
      return;
    }
    if (!confirmingBooking && !assessmentValues.gradeAggregate.trim()) {
      window.alert("Enter the assessment grade aggregate before recording the result.");
      return;
    }
    const status = confirmingBooking ? "scheduled" : "completed";
    await runAction(async () => {
      const next = {
        ...assessmentValues,
        status,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      };
      if (status === "completed") {
        next.completedAt = serverTimestamp();
        if (assessmentForm.result === "fail" && program?.retakeAllowed) next.status = "retake-available";
      }
      await setDoc(doc(db, "applications", selectedApplication.id, "participant", "assessment"), next, { merge: true });
      if (status === "completed" && assessmentForm.result === "pass") {
        await updateDoc(doc(db, "applications", selectedApplication.id), {
          workflowStage: "review",
          status: "Application complete — under review",
          updatedAt: serverTimestamp(),
        });
      }
      await addTimelineEvent({
        applicationId: selectedApplication.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: status === "scheduled" ? "assessment-scheduled" : "assessment-result-recorded",
        summary: status === "scheduled" ? "Assessment booking confirmed" : `Assessment result recorded: ${assessmentForm.result}`,
      });
    }, status === "scheduled" ? "Assessment booking confirmed." : "Assessment result saved.");
  };

  const presentOffer = (event) => {
    event.preventDefault();
    return runAction(async () => {
      await setDoc(doc(db, "applications", selectedApplication.id, "participant", "offer"), {
        ...offerForm,
        totalProgramCost: Number(offerForm.totalProgramCost),
        registrationFee: Number(offerForm.registrationFee) || 0,
        monthlyInstallment: Number(offerForm.monthlyInstallment) || 0,
        status: "presented",
        presentedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }, { merge: true });
      await updateDoc(doc(db, "applications", selectedApplication.id), {
        workflowStage: "offer",
        status: "Offer of study issued",
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: selectedApplication.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "offer-presented",
        summary: "Offer of study issued to applicant",
      });
    }, "Offer issued to applicant.");
  };

  const updateStanding = (event) => {
    event.preventDefault();
    return runAction(async () => {
      await updateDoc(doc(db, "applications", selectedApplication.id), {
        status: statusNote.trim(),
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent({
        applicationId: selectedApplication.id,
        actorUid: user.uid,
        actorName: user.displayName || user.email,
        action: "standing-updated",
        summary: `Application standing updated: ${statusNote.trim()}`,
      });
    }, "Application standing updated.");
  };

  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">CASE MANAGEMENT</p><h2>Application progress</h2><p>Review scoring, applicant actions, assessment, offer terms and the complete activity trail.</p></div></div>
      <section className="panel select-panel">
        <label>Select applicant
          <select value={selectedApplication?.id || selectedApplicationId} onChange={(event) => setSelectedApplicationId(event.target.value)}>
            <option value="">Choose an application</option>
            {applications.map((application) => <option value={application.id} key={application.id}>{application.applicantName} · {application.programName}</option>)}
          </select>
        </label>
      </section>
      {!selectedApplication ? <EmptyState icon={ClipboardList} title="No application selected" body="Create an applicant record first, then manage its progress here." /> : (
        <>
          <section className="panel case-header">
            <div><span className="eyebrow">{selectedApplication.id}</span><h3>{selectedApplication.applicantName}</h3><p>{selectedApplication.applicantEmail} · {selectedApplication.programName}</p></div>
            <span className={`status-pill status-${statusClass(selectedApplication.status)}`}>{humanize(selectedApplication.status)}</span>
          </section>
          {selectedApplication.sourceFields && (
            <section className="panel">
              <PanelHeading eyebrow="ORIGINAL WEBSITE SUBMISSION" title="Applicant record" />
              <div className="readback-grid applicant-report">
                {Object.entries(selectedApplication.sourceFields)
                  .filter(([, value]) => value !== "")
                  .map(([label, value]) => (
                    <Readback key={label} label={humanize(label)} value={value} />
                  ))}
              </div>
            </section>
          )}
          <div className="content-grid">
            <section className="panel">
              <PanelHeading eyebrow="SOFT PRE-REVIEW" title="Five-aspect eligibility check" />
              <div className="soft-note"><CircleHelp size={17} /> This score is decision support only. It must not automatically reject or approve an applicant.</div>
                      <div className="score-list">{criteria.map((criterion) => <label className="score-row" key={criterion.id}><span>{criterion.label}<small>{criterion.weight}% weight</small></span><select value={scores[criterion.id] ?? ""} onChange={(event) => setScoreDraft({ applicationId: selectedApplication.id, values: { ...scores, [criterion.id]: Number(event.target.value) } })}><option value="">Not scored</option>{[0, 1, 2, 3, 4, 5].map((score) => <option value={score} key={score}>{score} / 5</option>)}</select></label>)}</div>
                      <div className="score-result"><span>Weighted pre-review rating<br /><small>{recommendation} · threshold {softReviewThreshold}</small></span><strong>{currentScore ?? "—"}<small>/100</small></strong></div>
              <button type="button" className="button button-outline" onClick={saveScreening}>Save soft review <Check size={16} /></button>
              {selectedApplication.workflowStage === "screening" && (
                <button type="button" className="button button-primary full-button" onClick={sendAccessInvitation} disabled={invitationBusy}>
                  {invitationBusy ? "Sending invitation..." : selectedApplication.invitationStatus === "pending" ? "Replace & resend setup invitation" : "Approve & email setup link"} <ArrowRight size={16} />
                </button>
              )}
              {selectedApplication.invitationStatus === "sent" && <p className="field-note">A one-time setup link was sent to {selectedApplication.applicantEmail}.</p>}
              <form className="status-edit" onSubmit={updateStanding}><label>Application standing<input value={statusNote} onChange={(event) => setStatusDraft({ applicationId: selectedApplication.id, value: event.target.value })} maxLength={100} /></label><button className="button button-outline" type="submit">Update standing</button></form>
            </section>
            <section className="panel">
              <PanelHeading eyebrow="ASSESSMENT MANAGEMENT" title="Booking and result" />
              <div className="soft-note"><CalendarDays size={17} /> Applicant booking: {humanize(assessment?.status || "Not scheduled")}{assessment?.date ? ` · ${formatDate(assessment.date)} ${assessment.time || ""}` : ""}</div>
              <form className="form-stack" onSubmit={saveAssessment}>
                <label>Confirmed / completed date<input type="date" value={assessmentForm.date || assessment?.date || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, date: event.target.value })} /></label>
                <label>Time<input type="time" value={assessmentForm.time || assessment?.time || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, time: event.target.value })} /></label>
                <label>Venue or proctoring details<input value={assessmentForm.venue || assessment?.venue || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, venue: event.target.value })} maxLength={200} /></label>
                <label>Grade aggregate<input value={assessmentForm.gradeAggregate || assessment?.gradeAggregate || ""} onChange={(event) => setAssessmentForm({ ...assessmentForm, gradeAggregate: event.target.value })} maxLength={50} /></label>
                <label>Outcome<select value={assessmentForm.result} onChange={(event) => setAssessmentForm({ ...assessmentForm, result: event.target.value })}><option value="pass">Pass</option><option value="fail">Fail</option></select></label>
                <button className="button button-primary" type="submit">{assessment?.status === "requested" ? "Confirm assessment booking" : "Save assessment result"} <Check size={16} /></button>
              </form>
            </section>
          </div>
          <div className="content-grid">
            <section className="panel">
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
                </>
              ) : <p className="muted">The applicant has not submitted an affordability declaration.</p>}
              <label className="checkbox-label case-proof-setting"><input type="checkbox" checked={Boolean(selectedApplication.financialProofRequired ?? program?.financialProofRequired)} onChange={(event) => runAction(async () => {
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
            <section className="panel">
              <PanelHeading eyebrow="OFFER MANAGEMENT" title="Prepare an offer of study" />
              {offer?.accepted && <div className="success-callout"><CheckCircle2 size={17} /> Applicant accepted this offer on {formatDate(offer.acceptedAt)}.</div>}
              <form className="form-stack" onSubmit={presentOffer}>
                <label>Total programme cost (ZAR)<input type="number" min="0" step="0.01" required value={offerForm.totalProgramCost} onChange={(event) => setOfferForm({ ...offerForm, totalProgramCost: event.target.value })} /></label>
                <label>Registration fee (ZAR)<input type="number" min="0" step="0.01" value={offerForm.registrationFee} onChange={(event) => setOfferForm({ ...offerForm, registrationFee: event.target.value })} /></label>
                <label>Monthly instalment (ZAR)<input type="number" min="0" step="0.01" value={offerForm.monthlyInstallment} onChange={(event) => setOfferForm({ ...offerForm, monthlyInstallment: event.target.value })} /></label>
                <label>Offer valid until<input type="date" required value={offerForm.validUntil} onChange={(event) => setOfferForm({ ...offerForm, validUntil: event.target.value })} /></label>
                <label>Terms & conditions<textarea rows="5" required minLength={30} maxLength={4000} value={offerForm.terms} onChange={(event) => setOfferForm({ ...offerForm, terms: event.target.value })} /></label>
                <button className="button button-primary" type="submit">Issue offer to applicant <Send size={16} /></button>
              </form>
            </section>
            <section className="panel">
              <PanelHeading eyebrow="APPLICATION HISTORY" title="Who did what and when" />
              <TimelineEvents events={timeline} />
              <div className="stage-admin-control">
                <p className="eyebrow">WORKFLOW CONTROL</p>
                <label>Move workflow to<select value={selectedApplication.workflowStage || "screening"} onChange={(event) => runAction(async () => {
                  await updateDoc(doc(db, "applications", selectedApplication.id), { workflowStage: event.target.value, updatedAt: serverTimestamp() });
                  await addTimelineEvent({ applicationId: selectedApplication.id, actorUid: user.uid, actorName: user.displayName || user.email, action: "workflow-stage-updated", summary: `Workflow moved to ${APPLICATION_STAGE_LABELS[event.target.value]}` });
                }, "Workflow stage updated.")}>{APPLICATION_STAGES.map((stage) => <option value={stage} key={stage}>{APPLICATION_STAGE_LABELS[stage]}</option>)}</select></label>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function AdminPayments({ payments, applications, runAction, downloadPrivateFile }) {
  const updatePayment = (payment, status) => runAction(async () => {
    await updateDoc(doc(db, "payments", payment.id), {
      status,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const application = applications.find((item) => item.id === payment.applicationId);
    if (application) await addTimelineEvent({
      applicationId: application.id,
      actorUid: auth.currentUser.uid,
      actorName: auth.currentUser.displayName || auth.currentUser.email,
      action: `payment-${status}`,
      summary: `Payment ${formatMoney(payment.amount)} marked ${status}`,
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

function AdminAidRequests({ requests, runAction }) {
  const changeStatus = (request, status) => runAction(() => updateDoc(doc(db, "financialAidRequests", request.id), {
    status,
    reviewedAt: serverTimestamp(),
  }), `Financial aid request marked ${status}.`);
  return (
    <div className="page-stack">
      <div className="page-intro"><div><p className="eyebrow">LEARNER SUPPORT</p><h2>Financial aid requests</h2><p>Review each request individually; the platform does not automatically award support.</p></div></div>
      <section className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Request</th><th>Reason</th><th>Submitted</th><th>Decision</th></tr></thead><tbody>{requests.map((request) => <tr key={request.id}><td>{request.applicantEmail}</td><td>{formatMoney(request.requestedAmount)}</td><td className="reason-cell">{request.reason}</td><td>{formatDate(request.createdAt)}</td><td>{request.status === "pending" ? <div className="inline-actions"><button type="button" className="mini-action approve" onClick={() => changeStatus(request, "approved")}>Approve</button><button type="button" className="mini-action reject" onClick={() => changeStatus(request, "declined")}>Decline</button></div> : <span className={`status-pill status-${statusClass(request.status)}`}>{humanize(request.status)}</span>}</td></tr>)}{!requests.length && <tr><td colSpan="5" className="empty-table">No aid requests to review.</td></tr>}</tbody></table></div></section>
    </div>
  );
}

function AdminSupportQueue({ tickets, user, runAction }) {
  const [selectedId, setSelectedId] = useState("");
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
      <div className="page-intro"><div><p className="eyebrow">LEARNER SERVICES</p><h2>Support queue</h2><p>Claim a request before responding. Replies are emailed and remain in the shared ticket conversation.</p></div><span className="count-pill">{tickets.filter((ticket) => ticket.status === "open").length} open</span></div>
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
        <section className="panel"><PanelHeading eyebrow="INCOMING REQUESTS" title="Ticket queue" />{tickets.length ? <div className="ticket-list">{tickets.map((ticket) => <button type="button" className={`ticket-row ${selectedId === ticket.id ? "selected" : ""}`} key={ticket.id} onClick={() => { setSelectedId(ticket.id); setActionError(""); }}><span><strong>{ticket.subject}</strong><small>{ticket.applicantName || ticket.applicantEmail} · {ticket.source === "website" ? "Website" : "Admissions portal"} · {formatDate(ticket.createdAt)}</small></span><span className={`status-pill status-${statusClass(ticket.status)}`}>{humanize(ticket.status)}</span></button>)}</div> : <p className="muted">The support queue is empty.</p>}</section>
        {selected ? <section className="panel"><PanelHeading eyebrow={selected.applicantEmail} title={selected.subject} /><div className="ticket-assignment"><span>{selected.assignedAdminUid ? `Claimed by ${selected.assignedAdminName || "an administrator"}` : "Unclaimed · first come, first served"}{selected.applicationId ? ` · ${selected.programName || "Application"} #${selected.applicationId}` : ""}</span>{!selected.assignedAdminUid ? <button type="button" className="button button-outline" onClick={claimTicket}>Claim ticket <Check size={15} /></button> : selected.assignedAdminUid === user.uid ? <span className="status-pill status-approved">Assigned to you</span> : <span className="status-pill status-pending">Assigned to another admin</span>}</div><p className="ticket-original">{selected.message}</p><TimelineEvents events={replies.map((item) => ({ ...item, actorName: item.authorName, summary: item.message }))} />{actionError && <p className="notice notice-error" role="alert">{actionError}</p>}{selected.assignedAdminUid === user.uid && selected.status !== "closed" && <form className="reply-form" onSubmit={replyToTicket}><input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Reply to applicant..." required maxLength={1200} /><button className="button button-primary" type="submit"><Send size={16} /> Email reply</button></form>}{selected.assignedAdminUid === user.uid && selected.status !== "closed" && <button type="button" className="button button-outline top-space" onClick={closeTicket}>Mark resolved <Check size={16} /></button>}{selected.assignedAdminUid === user.uid && selected.status === "closed" && <p className="page-footnote">Applicant rating: {selected.rating ? `${selected.rating}/5${selected.ratingComment ? ` · ${selected.ratingComment}` : ""}` : "Awaiting applicant rating."}</p>}</section> : <section className="panel"><EmptyState icon={Headphones} title="Choose a ticket" body="Select a support request to review and respond." /></section>}
      </div>
    </div>
  );
}

function ApplicationTimeline({ application }) {
  const stageIndex = Math.max(0, STAGE_ORDER.indexOf(application.workflowStage || "screening"));
  return (
    <div className="journey-list">
      {STAGE_ORDER.map((stage, index) => (
        <div className={`journey-item ${index < stageIndex ? "complete" : ""} ${index === stageIndex ? "current" : ""}`} key={stage}>
          <span className="journey-node">{index < stageIndex ? <Check size={13} /> : index + 1}</span>
          <div><strong>{APPLICATION_STAGE_LABELS[stage]}</strong><p>{stageDescription(stage, index, stageIndex, application)}</p></div>
          <span className="journey-state">{index < stageIndex ? "Complete" : index === stageIndex ? "Current" : "Upcoming"}</span>
        </div>
      ))}
    </div>
  );
}

function TimelineEvents({ events }) {
  const sorted = [...events].sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));
  if (!sorted.length) return <p className="muted">No activity recorded yet.</p>;
  return <div className="event-list">{sorted.slice(0, 12).map((event) => <div className="event-row" key={event.id}><span className="event-marker"><Activity size={14} /></span><div><strong>{event.summary || event.action}</strong><p>{event.actorName || "Admissions"} · {formatDate(event.createdAt)}</p></div></div>)}</div>;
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

function StatCard({ label, value, icon: Icon, tone }) {
  const IconComponent = Icon;
  return <div className={`stat-card tone-${tone}`}><span className="stat-icon"><IconComponent size={19} /></span><span className="stat-label">{label}</span><strong>{value}</strong></div>;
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

function QueueLine({ icon: Icon, label, value }) {
  const IconComponent = Icon;
  return <div className="queue-line"><span className="queue-icon"><IconComponent size={17} /></span><span>{label}</span><strong>{value}</strong></div>;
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

function stageDescription(stage, index, currentIndex, application) {
  if (index < currentIndex) return "Completed. View the activity history for updates.";
  if (index > currentIndex) return "This step will become available when the current step is complete.";
  if (stage === "screening") return "Admissions is completing an initial, human-reviewed pre-screen.";
  if (stage === "affordability") return "Share how you plan to manage programme fees and payments.";
  if (stage === "assessment") return "Request an entrance assessment booking and review confirmation details.";
  if (stage === "review") return "Your completed application is with the admissions team.";
  if (stage === "offer") return application.offer?.accepted ? "Offer accepted. Registration information will follow." : "Review your offer and terms when issued.";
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
