import { useRef, useState } from "react";
import { ApiError, type Account, type RigClient } from "@rig/core";
import { AsciiArt, type AsciiArtData } from "../components/AsciiArt";
import { CopyButton } from "../components/Copy";
import board from "../art/board.json";

/** The art side of sign-in screens: the logo, and a black motherboard drawn in text characters, the same drawing as the website's. */
export function SignInArt() {
  return (
    <div className="signin-art">
      <header className="brand"><span className="brand-mark" />Rig</header>
      <AsciiArt art={board as AsciiArtData} className="signin-ink" />
    </div>
  );
}

/** Said when the server couldn't be reached, or something failed before it answered. */
export const OFFLINE = "Rig couldn't reach its server. Check your internet connection and try again.";

/**
 * The server's sign-in errors in Rig's words: what happened and what to do next. A failed request or a slip in the
 * page itself (a TypeError, like the browser's "Failed to fetch") never shows its raw text.
 */
function signInProblem(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return "That email and password don't match an account. Check them and try again.";
    if (e.status === 429) return "Too many tries in a row. Wait a minute, then try again.";
    return e.message || OFFLINE;
  }
  // Rig's own errors (a sign-in code that ran out, a sign-in cancelled in the browser) are already in its words.
  return e instanceof Error && !(e instanceof TypeError) && e.message ? e.message : OFFLINE;
}

/** Sign-in for the website (email or Google) and the desktop app (a code approved in the browser). */
export function SignIn({ client, onDone, onSkip, note }: { client: RigClient; onDone: (a: Account) => void; onSkip?: () => void; note?: string }) {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<{ code: string; url: string } | null>(null);
  // Each sign-in in the browser is one try; starting again leaves an older one's answer unheard.
  const tries = useRef(0);
  const switchTo = (m: "in" | "up") => { setMode(m); setError(null); };

  const run = async (f: () => Promise<Account | void>) => {
    setBusy(true); setError(null);
    try { const a = await f(); if (a) onDone(a); } catch (e) { setError(signInProblem(e)); } finally { setBusy(false); }
  };

  // Creating an account with an email that already has one usually means the person meant to sign in, so Rig tries that
  // with what they typed. Only if the password doesn't match does it ask them to sign in instead.
  const email_ = () => run(async () => {
    if (mode === "in") return client.signInEmail!(email, password, undefined);
    try {
      return await client.signInEmail!(email, password, { name: name || email.split("@")[0] });
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 422)) throw e;
      try { return await client.signInEmail!(email, password, undefined); } catch (again) {
        if (!(again instanceof ApiError && again.status === 401)) throw again;
        setMode("in");
        throw new ApiError(422, `There's already an account for ${email}. Sign in with its password.`);
      }
    }
  });

  const browser = async () => {
    const n = ++tries.current;
    const mine = () => n === tries.current;
    setBusy(true); setError(null); setCode(null);
    try {
      const s = await client.signInWithBrowser!();
      if (!mine()) return;
      setCode({ code: s.code, url: s.url });
      const a = await s.done;
      if (mine()) onDone(a);
    } catch (e) {
      // The code ran out or the browser said no: back to the button, with what happened.
      if (mine()) { setCode(null); setError(signInProblem(e)); }
    } finally { if (mine()) setBusy(false); }
  };

  const google = client.signInGoogle && (
    <>
      <div className="or">or</div>
      <button className="btn" type="button" disabled={busy} onClick={() => run(() => client.signInGoogle!())}>Continue with Google</button>
    </>
  );

  return (
    <div className="signin">
      <SignInArt />
      <main className="signin-form">
        {!client.signInWithBrowser && !client.signInEmail ? (
          <div className="signin-box">
            <h1>Sign in</h1>
            <p>This is the demo, so there's nothing to sign in to.</p>
            <a className="btn primary" href="#overview">Back to the demo</a>
          </div>
        ) : client.signInWithBrowser ? (
          <div className="signin-box">
            <h1>Sign in</h1>
            <p className="muted">See this PC from any browser, and keep its history if you reinstall.</p>
            {code ? (
              <>
                <p>Check that your browser shows this code, then approve it there.</p>
                <p className="signin-code num" aria-label="Sign-in code">{code.code}</p>
                <p className="signin-wait" role="status"><i aria-hidden="true" />Waiting for you to approve in the browser…</p>
                <div className="signin-url">
                  <p className="faint signin-small">Browser didn't open? Go to <a href={code.url} target="_blank" rel="noreferrer">{code.url}</a></p>
                  <CopyButton text={code.url} what="sign-in address" />
                </div>
                <button className="btn" type="button" onClick={() => void browser()}>Start again</button>
              </>
            ) : (
              <button className="btn primary" type="button" disabled={busy} onClick={() => void browser()}>Sign in with your browser</button>
            )}
            {error && <div className="callout warn" role="alert">{error}</div>}
            {onSkip && <button className="btn ghost" type="button" onClick={onSkip}>Not now</button>}
          </div>
        ) : (
          <form className="signin-box" onSubmit={(e) => { e.preventDefault(); void email_(); }}>
            <h1>{mode === "in" ? "Sign in" : "Create an account"}</h1>
            {note && <p className="muted">{note}</p>}
            {mode === "up" && <div className="field"><label className="label" htmlFor="name">Name</label><input className="input" id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>}
            <div className="field"><label className="label" htmlFor="email">Email</label><input className="input" id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></div>
            <div className="field">
              <label className="label" htmlFor="password">Password</label>
              {/* Show puts the password in plain text to check for a typo, in place of typing it twice. */}
              <div className="signin-pass">
                <input className="input" id="password" type={show ? "text" : "password"} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "in" ? "current-password" : "new-password"} aria-describedby={mode === "up" ? "password-hint" : undefined} />
                <button type="button" className="signin-show" aria-controls="password" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
              </div>
              {mode === "up" && <span id="password-hint" className="faint signin-small">At least 8 characters.</span>}
            </div>
            {error && <div className="callout warn" role="alert">{error}</div>}
            <button className="btn primary" disabled={busy}>{busy ? (mode === "in" ? "Signing in…" : "Creating account…") : mode === "in" ? "Sign in" : "Create account"}</button>
            {google}
            <p className="faint signin-small">
              {mode === "in" ? <>No account? <button type="button" className="linkish" onClick={() => switchTo("up")}>Create one</button></> : <>Have an account? <button type="button" className="linkish" onClick={() => switchTo("in")}>Sign in</button></>}
            </p>
          </form>
        )}
        {client.kind === "web" && <p className="signin-foot faint">Just looking? <a href="/app/?demo">Try the demo</a></p>}
      </main>
    </div>
  );
}
