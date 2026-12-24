"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

import { useFormaAuth } from "../lib/forma-auth";
import { needsContact, sendSupportMessage } from "../lib/support";
import { supportCategories, type SupportCategory } from "../lib/support-categories";

export default function SupportForm({ topic }: { topic?: SupportCategory }) {
  const { getToken } = useFormaAuth();
  const [category, setCategory] = useState<SupportCategory | "">(topic || "");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const contactRequired = needsContact(category);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!category || state === "sending") return;
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) || "").trim();
    setState("sending");
    setError(null);
    try {
      // Someone who can't sign in must still be able to write to us.
      const token = await getToken().catch(() => null);
      await sendSupportMessage(
        { category, message: text("message"), contact: text("contact"), link: text("link"), website: text("website") },
        token,
      );
      setState("sent");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Your message couldn't be sent. Please try again.");
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <main className="bb-funding">
        <h1>Message sent</h1>
        <p role="status">Thanks. If you left a way to reach you, we&apos;ll reply there.</p>
        <Link href="/">← Back to Bluebuild</Link>
      </main>
    );
  }

  return (
    <main className="bb-funding">
      <Link href="/">← Back to Bluebuild</Link>
      <h1>Contact support</h1>
      <p>You don&apos;t need an account. Never send us your wallet&apos;s secret phrase, a password or a private key. We will never ask for them.</p>
      <form className="bb-support" onSubmit={submit}>
        <label>
          What is it about?
          <select name="category" required value={category} onChange={(event) => setCategory(event.target.value as SupportCategory)}>
            <option value="" disabled>Choose a topic</option>
            {supportCategories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>
          Your message
          <textarea name="message" required minLength={10} maxLength={4000} rows={7} />
        </label>
        {category === "copyright" && (
          <p className="bb-support__hint">
            Include the work that was copied, where it appears on Bluebuild, your full name as a signature, a statement that you
            believe in good faith the use isn&apos;t allowed, and a statement under penalty of perjury that your notice is accurate
            and you may act for the owner.
          </p>
        )}
        <label>
          How can we reach you?{contactRequired ? "" : " (optional)"}
          <input name="contact" required={contactRequired} maxLength={200} placeholder="Email, X or Telegram" autoComplete="email" />
          <small>Leave this empty and we can&apos;t reply.</small>
        </label>
        <label>
          Link to the design or coin (optional)
          <input name="link" maxLength={300} />
        </label>
        <label className="bb-support__trap" aria-hidden="true">
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="bb-launch-btn is-big" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send message"}
        </button>
        <small>Used only to handle your request. See our <Link href="/legal/privacy-policy">Privacy Policy</Link>.</small>
      </form>
    </main>
  );
}
