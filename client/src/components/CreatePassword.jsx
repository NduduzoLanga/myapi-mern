import { useCallback, useEffect, useRef, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { ArrowRight, CheckCircle2, LoaderCircle, LockKeyhole, ShieldCheck } from "lucide-react";
import { auth, db, googleProvider } from "../firebase";
import { normalizeEmail } from "../lib/portal";

function getInvitationId() {
  return new URLSearchParams(window.location.search).get("invitationId") || "";
}

function isUnexpired(value) {
  const expiresAt = value?.toDate ? value.toDate() : new Date(value);
  return Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() > Date.now();
}

export default function CreatePassword() {
  const invitationId = getInvitationId();
  const [invitation, setInvitation] = useState(null);
  const [invitationState, setInvitationState] = useState("checking");
  const [user, setUser] = useState(null);
  const [email, setEmail] = useState("");
  const [authRevision, setAuthRevision] = useState(0);
  const [mode, setMode] = useState("create");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const claimInProgress = useRef(false);

  const claimAccess = useCallback(async (currentUser) => {
    if (!invitation || invitationState !== "ready" || claimInProgress.current) return;
    if (normalizeEmail(currentUser.email) !== normalizeEmail(invitation.targetEmail)) {
      setError(`Sign in with the invited email address (${invitation.targetEmail}) to continue.`);
      return;
    }
    if (!currentUser.emailVerified) return;

    claimInProgress.current = true;
    setBusy(true);
    setError("");
    try {
      const inviteRef = doc(db, "invitations", invitationId);
      const profileRef = doc(db, "users", currentUser.uid);
      const profileSnapshot = await getDoc(profileRef);
      const batch = writeBatch(db);
      batch.update(inviteRef, {
        status: "claimed",
        claimedUid: currentUser.uid,
        claimedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!profileSnapshot.exists()) {
        batch.set(profileRef, {
          uid: currentUser.uid,
          email: normalizeEmail(currentUser.email),
          fullName: currentUser.displayName || invitation.applicantName || "",
          photoURL: currentUser.photoURL || "",
          profileSummary: "",
          themePreference: "light",
          invitationId,
          portalAccess: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (profileSnapshot.data().portalAccess !== true || profileSnapshot.data().invitationId !== invitationId) {
        batch.update(profileRef, {
          invitationId,
          portalAccess: true,
          updatedAt: serverTimestamp(),
        });
      }
      if (invitation.applicationIdsToClaim !== undefined
        && !Array.isArray(invitation.applicationIdsToClaim)) {
        throw new Error("The linked application group is invalid. Contact admissions before continuing.");
      }
      const applicationIdsToClaim = Array.isArray(invitation.applicationIdsToClaim)
        ? invitation.applicationIdsToClaim
        : [invitation.applicationId];
      if (applicationIdsToClaim.length < 1
        || applicationIdsToClaim.length > 2
        || new Set(applicationIdsToClaim).size !== applicationIdsToClaim.length
        || !applicationIdsToClaim.includes(invitation.applicationId)
        || applicationIdsToClaim.some((id) => (
          typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)
        ))) {
        throw new Error("The linked application group is invalid. Contact admissions before continuing.");
      }
      applicationIdsToClaim.forEach((applicationId) => {
        if (applicationId === invitation.applicationId) {
          batch.update(doc(db, "applications", applicationId), {
            applicantUid: currentUser.uid,
            invitationStatus: "claimed",
            claimedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(doc(db, "applications", applicationId), {
            applicantUid: currentUser.uid,
            claimedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
      window.location.replace("/");
    } catch (claimError) {
      setError(claimError.message || "The invitation could not be activated. Contact admissions for help.");
      claimInProgress.current = false;
      setBusy(false);
    }
  }, [invitation, invitationId, invitationState]);

  useEffect(() => {
    let active = true;
    if (!/^[A-Za-z0-9_-]{32,64}$/.test(invitationId)) {
      setInvitationState("invalid");
      return undefined;
    }
    if (!user?.emailVerified) {
      setInvitation(null);
      setInvitationState("authenticate");
      return undefined;
    }
    setInvitationState("checking");

    getDoc(doc(db, "invitations", invitationId)).then((snapshot) => {
      if (!active) return;
      if (!snapshot.exists()) {
        setInvitationState("invalid");
        return;
      }
      const value = { id: snapshot.id, ...snapshot.data() };
      setInvitation(value);
      if (value.status === "claimed") {
        setInvitationState("used");
      } else if (!["pending", "sent"].includes(value.status) || !isUnexpired(value.expiresAt)) {
        setInvitationState("expired");
      } else {
        setInvitationState("ready");
      }
    }).catch(() => {
      if (active) setInvitationState("unavailable");
    });

    return () => { active = false; };
  }, [authRevision, invitationId, user?.email, user?.emailVerified]);

  useEffect(() => onAuthStateChanged(auth, (currentUser) => {
    setUser(currentUser);
    setError("");
  }), []);

  useEffect(() => {
    if (user?.emailVerified) claimAccess(user);
  }, [user, claimAccess]);

  const createAccount = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!email.trim()) {
      setError("Enter the email address that received this invitation.");
      return;
    }
    if (password.length < 6) {
      setError("Choose a password with at least six characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The password entries do not match.");
      return;
    }

    setBusy(true);
    try {
      const credential = await createUserWithEmailAndPassword(auth, normalizeEmail(email), password);
      await sendEmailVerification(credential.user, { url: window.location.href });
      setUser(credential.user);
      setMessage("Your password is set. Verify this email, then return to this page to validate your invitation and activate portal access.");
    } catch (createError) {
      setError(authMessage(createError));
    } finally {
      setBusy(false);
    }
  };

  const signIn = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await signInWithEmailAndPassword(
        auth,
        normalizeEmail(String(form.get("email") || "")),
        String(form.get("password") || ""),
      );
    } catch (signInError) {
      setError(authMessage(signInError));
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    setError("");
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (signInError) {
      setError(authMessage(signInError));
    } finally {
      setBusy(false);
    }
  };

  const refreshVerification = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setError("");
    try {
      await reload(auth.currentUser);
      await auth.currentUser.getIdToken(true);
      const refreshedUser = auth.currentUser;
      setUser(refreshedUser);
      setAuthRevision((value) => value + 1);
      if (refreshedUser.emailVerified) {
        setMessage("Email verified. Checking your invitation securely.");
        setBusy(false);
      }
      else {
        setMessage("Your email is not verified yet. Open the verification message and try again.");
        setBusy(false);
      }
    } catch (refreshError) {
      setError(refreshError.message || "Could not refresh your email verification status.");
      setBusy(false);
    }
  };

  const resendVerification = async () => {
    if (!auth.currentUser) return;
    setBusy(true);
    setError("");
    try {
      await sendEmailVerification(auth.currentUser, { url: window.location.href });
      setMessage("A new verification link has been sent to your email.");
    } catch (verificationError) {
      setError(verificationError.message || "Could not send another verification email.");
    } finally {
      setBusy(false);
    }
  };

  if (invitationState === "checking") return <SetupLoading />;
  if (invitationState !== "ready") {
    if (user?.emailVerified) {
      return (
        <SetupCard>
          <span className="setup-icon"><ShieldCheck size={22} /></span>
          <p className="eyebrow">MYAPI ADMISSIONS</p>
          <h1>Invitation unavailable</h1>
          <p className="muted">This invitation could not be verified for the signed-in email. Sign out and use the email address that received the invitation.</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="button" className="button button-primary full-button" onClick={() => signOut(auth)}>Switch accounts</button>
        </SetupCard>
      );
    }
    if (user && !user.emailVerified) {
      return (
        <SetupCard>
          <span className="setup-icon"><ShieldCheck size={22} /></span>
          <p className="eyebrow">ONE QUICK SECURITY STEP</p>
          <h1>Verify your email</h1>
          <p className="muted">We sent a verification link to <strong>{user.email}</strong>. Verify it, return to this page, and we'll check the invitation against that address.</p>
          {message && <p className="setup-message" role="status">{message}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="button" className="button button-primary full-button" onClick={refreshVerification} disabled={busy}>
            {busy ? "Checking..." : "I've verified my email"} <ArrowRight size={17} />
          </button>
          <button type="button" className="button button-outline setup-google" onClick={resendVerification} disabled={busy}>Resend verification email</button>
          <button type="button" className="text-button setup-secondary" onClick={() => signOut(auth)}>Sign out</button>
        </SetupCard>
      );
    }
    if (invitationState === "invalid" || invitationState === "used" || invitationState === "expired") {
      const title = invitationState === "used" ? "Invitation already used" : "Invitation unavailable";
      const body = invitationState === "used"
        ? "This one-time access link has already been claimed. Sign in through the admissions portal or contact admissions if you need help."
        : "This access link is invalid, expired or no longer active. Contact admissions to request a new invitation.";
      return <SetupMessage title={title} body={body} />;
    }
    return (
      <SetupCard>
        <span className="setup-icon"><LockKeyhole size={22} /></span>
        <p className="eyebrow">MYAPI ADMISSIONS</p>
        <h1>{mode === "create" ? "Create your password" : "Welcome back"}</h1>
        <p className="muted">Use the verified email address that received this one-time invitation. We only reveal invitation details after verifying that address.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p className="setup-message" role="status">{message}</p>}
        {mode === "create" ? (
          <form className="login-form" onSubmit={createAccount}>
            <label>Invited email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <label>Password<input type="password" autoComplete="new-password" minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
            <label>Confirm password<input type="password" autoComplete="new-password" minLength={6} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
            <button type="submit" className="button button-primary login-submit" disabled={busy}>
              {busy ? "Setting up..." : "Create password"} {!busy && <ArrowRight size={17} />}
            </button>
          </form>
        ) : (
          <form className="login-form" onSubmit={signIn}>
            <label>Invited email<input type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
            <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
            <button type="submit" className="button button-primary login-submit" disabled={busy}>
              {busy ? "Signing in..." : "Sign in and activate"} {!busy && <ArrowRight size={17} />}
            </button>
          </form>
        )}
        <button type="button" className="button button-outline setup-google" onClick={signInWithGoogle} disabled={busy}>
          Continue with Google
        </button>
        <p className="setup-switch">
          {mode === "create" ? "Already have an account?" : "Need to set a password?"}
          <button type="button" onClick={() => { setError(""); setMode(mode === "create" ? "signin" : "create"); }}>
            {mode === "create" ? "Sign in" : "Create password"}
          </button>
        </p>
        <p className="login-footnote">This link expires after 72 hours and can be used once. If you did not expect this invitation, contact admissions.</p>
      </SetupCard>
    );
  }

  if (user && normalizeEmail(user.email) !== normalizeEmail(invitation.targetEmail)) {
    return (
      <SetupCard>
        <span className="setup-icon"><ShieldCheck size={22} /></span>
        <p className="eyebrow">MYAPI ADMISSIONS</p>
        <h1>Use the invited email</h1>
        <p className="muted">This invitation belongs to <strong>{invitation.targetEmail}</strong>. You are signed in as <strong>{user.email}</strong>.</p>
        <button type="button" className="button button-primary full-button" onClick={() => signOut(auth)}>Switch accounts</button>
      </SetupCard>
    );
  }

  if (user?.emailVerified && normalizeEmail(user.email) === normalizeEmail(invitation.targetEmail)) {
    return (
      <SetupCard>
        <span className="setup-icon"><CheckCircle2 size={22} /></span>
        <p className="eyebrow">SECURE ADMISSIONS ACCESS</p>
        <h1>Activating your portal</h1>
        <p className="muted">Your email is verified. We are securely linking your invitation to your applicant profile.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="button" className="button button-primary full-button" onClick={() => claimAccess(user)} disabled={busy}>
          {busy ? "Activating..." : "Activate access"} <ArrowRight size={17} />
        </button>
      </SetupCard>
    );
  }

  if (user && !user.emailVerified && normalizeEmail(user.email) === normalizeEmail(invitation.targetEmail)) {
    return (
      <SetupCard>
        <span className="setup-icon"><ShieldCheck size={22} /></span>
        <p className="eyebrow">ONE QUICK SECURITY STEP</p>
        <h1>Verify your email</h1>
        <p className="muted">We sent a verification link to <strong>{invitation.targetEmail}</strong>. Verify it, return to this page, and activate your portal access.</p>
        {message && <p className="setup-message" role="status">{message}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="button" className="button button-primary full-button" onClick={refreshVerification} disabled={busy}>
          {busy ? "Checking..." : "I've verified my email"} <ArrowRight size={17} />
        </button>
        <button type="button" className="text-button setup-secondary" onClick={() => signOut(auth)}>Sign out</button>
      </SetupCard>
    );
  }

  return (
    <SetupCard>
      <span className="setup-icon"><LockKeyhole size={22} /></span>
      <p className="eyebrow">MYAPI ADMISSIONS</p>
      <h1>{mode === "create" ? "Create your password" : "Welcome back"}</h1>
      <p className="muted">One-time access invitation for <strong>{invitation.targetEmail}</strong>.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p className="setup-message" role="status">{message}</p>}
      {mode === "create" ? (
        <form className="login-form" onSubmit={createAccount}>
          <label>Password<input type="password" autoComplete="new-password" minLength={6} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <label>Confirm password<input type="password" autoComplete="new-password" minLength={6} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required /></label>
          <button type="submit" className="button button-primary login-submit" disabled={busy}>
            {busy ? "Setting up..." : "Create password"} {!busy && <ArrowRight size={17} />}
          </button>
        </form>
      ) : (
        <form className="login-form" onSubmit={signIn}>
          <label>Password<input type="password" name="password" autoComplete="current-password" required /></label>
          <button type="submit" className="button button-primary login-submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in and activate"} {!busy && <ArrowRight size={17} />}
          </button>
        </form>
      )}
      <button type="button" className="button button-outline setup-google" onClick={signInWithGoogle} disabled={busy}>
        Continue with Google
      </button>
      <p className="setup-switch">
        {mode === "create" ? "Already have an account?" : "Need to set a password?"}
        <button type="button" onClick={() => { setError(""); setMode(mode === "create" ? "signin" : "create"); }}>
          {mode === "create" ? "Sign in" : "Create password"}
        </button>
      </p>
      <p className="login-footnote">This link expires after 72 hours and can be used once. If you did not expect this invitation, contact admissions.</p>
    </SetupCard>
  );
}

function SetupCard({ children }) {
  return (
    <main className="login-shell setup-shell">
      <section className="setup-card">
        <div className="brand-lockup setup-brand">
          <img className="brand-logo" src="/azania-paragon-logo.png" alt="Azania Paragon Institute logo" />
          <span>AZANIA <b>PARAGON</b><small>INSTITUTE</small></span>
        </div>
        {children}
      </section>
    </main>
  );
}

function SetupMessage({ title, body }) {
  return <SetupCard><span className="setup-icon"><ShieldCheck size={22} /></span><p className="eyebrow">MYAPI ADMISSIONS</p><h1>{title}</h1><p className="muted">{body}</p><a className="button button-primary setup-link" href="/">Return to sign in</a></SetupCard>;
}

function SetupLoading() {
  return <main className="login-shell"><div className="setup-loading"><LoaderCircle size={30} className="spin" /><span>Checking your one-time invitation</span></div></main>;
}

function authMessage(error) {
  if (error.code === "auth/email-already-in-use") return "An account already uses this email. Sign in instead.";
  if (error.code === "auth/invalid-credential") return "The password is not correct.";
  if (error.code === "auth/weak-password") return "Choose a password with at least six characters.";
  if (error.code === "auth/operation-not-allowed") return "Email and password sign-in is not enabled. Contact admissions.";
  if (error.code === "auth/unauthorized-domain") return "This portal domain is not authorized for sign-in.";
  if (error.code === "auth/popup-blocked") return "Your browser blocked the sign-in popup. Allow popups and try again.";
  return error.message || "Could not complete account setup. Please try again.";
}
