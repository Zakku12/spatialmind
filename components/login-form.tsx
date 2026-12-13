"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase/browser";

export function LoginForm({ failure }: { failure: boolean }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [message, setMessage] = useState(failure ? "This confirmation link expired or could not be opened." : "");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const data = new FormData(event.currentTarget);
    const credentials = { email: String(data.get("email")).trim(), password: String(data.get("password")) };
    const supabase = browserClient();
    try {
      const response = mode === "signin" ? await supabase.auth.signInWithPassword(credentials)
        : await supabase.auth.signUp({ ...credentials, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
      if (response.error) setMessage(response.error.message);
      else if (!response.data.session) setMessage("Check your inbox for a confirmation link.");
      else { router.replace("/"); router.refresh(); }
    } catch {
      setMessage("Could not reach the sign-in service. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="login-form" onSubmit={submit}>
    <h2>{mode === "signin" ? "Sign in to SpatialMind" : "Create your account"}</h2>
    <label>Email<input name="email" type="email" autoComplete="email" required /></label>
    <label>Password<input name="password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={mode === "signup" ? 8 : undefined} required /></label>
    {message && <p role="status">{message}</p>}
    <button type="submit" className="primary-button" disabled={busy}>{busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}</button>
    <button type="button" className="text-button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setMessage(""); }}>
      {mode === "signin" ? "Create an account" : "Back to sign in"}
    </button>
  </form>;
}
