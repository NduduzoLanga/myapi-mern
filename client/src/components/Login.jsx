import { useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, Sparkles } from "lucide-react";

const Login = ({ onSignIn, onGoogleSignIn, busy, error }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = (event) => {
    event.preventDefault();
    onSignIn({ email, password });
  };

  return (
    <main className="login-shell">
      <div className="login-grid">
        <section className="login-story">
          <div className="brand-lockup">
            <img className="brand-logo" src="/azania-paragon-logo.png" alt="Azania Paragon Institute logo" />
            <span>AZANIA <b>PARAGON</b><small>INSTITUTE</small></span>
          </div>
          <div className="login-story-copy">
            <span className="eyebrow"><Sparkles size={14} /> YOUR NEXT CHAPTER STARTS HERE</span>
            <h1>Learning that moves <em>you</em> forward.</h1>
            <p>
              One thoughtful step at a time: continue your application, prepare for
              assessment and keep your learning journey in view.
            </p>
          </div>
          <div className="login-promise">
            <span><CheckCircle2 size={17} /> Your application, in one place</span>
            <span><CheckCircle2 size={17} /> Clear next steps and support</span>
            <span><CheckCircle2 size={17} /> A team alongside your journey</span>
          </div>
          <div className="login-orbit orbit-one" />
          <div className="login-orbit orbit-two" />
          <div className="login-orbit orbit-three" />
        </section>

        <section className="login-card">
          <div className="login-card-heading">
            <span className="login-icon"><BookOpen size={20} /></span>
            <p className="eyebrow">MYAPI ADMISSIONS</p>
            <h2>Welcome back</h2>
            <p className="muted">
              Sign in with the email and password issued by admissions.
            </p>
          </div>

          <button
            type="button"
            className="google-button"
            onClick={onGoogleSignIn}
            disabled={busy}
          >
            <GoogleGlyph />
            Continue with Google
          </button>

          <div className="separator"><span>or use email</span></div>

          <form className="login-form" onSubmit={submit}>
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Your password"
                required
              />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="button button-primary login-submit" disabled={busy}>
              {busy ? "Please wait..." : "Sign in"}
              {!busy && <ArrowRight size={17} />}
            </button>
          </form>

          <p className="login-footnote">
            Access is issued by admissions. First-time applicants should use the
            one-time password setup link in their invitation email.
          </p>
        </section>
      </div>
    </main>
  );
};

const GoogleGlyph = () => (
  <svg aria-hidden="true" viewBox="0 0 48 48" className="google-glyph">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" transform="translate(0 5)" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94a11.05 11.05 0 0 1-4.8 7.24l7.76 6.02c4.53-4.18 7.08-10.33 7.08-17.73Z" />
    <path fill="#FBBC05" d="M10.53 28.59a14.39 14.39 0 0 1 0-9.18l-7.98-6.2a23.97 23.97 0 0 0 0 21.58l7.98-6.2Z" transform="translate(0 5)" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.77l-7.76-6.02c-2.15 1.45-4.9 2.3-8.14 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.2C6.51 42.62 14.62 48 24 48Z" transform="translate(0 -5)" />
  </svg>
);

export default Login;
