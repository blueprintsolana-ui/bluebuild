"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import CopyButton from "./copy-button";
import { fetchFundingList, type FundingItem } from "../lib/design-sharing";
import { useFormaAuth } from "../lib/forma-auth";
import { fetchSupportInbox, setSupportStatus, type SupportMessage } from "../lib/support";
import { supportCategories } from "../lib/support-categories";

type Tab = "support" | "funding";
const TABS: { id: Tab; label: string }[] = [{ id: "support", label: "Support" }, { id: "funding", label: "Funding" }];

/** Loads an admin list; the backend decides who is an admin. */
function useAdminList<T>(load: (token: string | null) => Promise<{ items: T[] }>) {
  const { getToken } = useFormaAuth();
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await load(await getToken());
        if (!cancelled) setItems(result.items);
      } catch (problem) {
        if (!cancelled) setError(problem instanceof Error ? problem.message : "The list couldn't be loaded.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, load]);
  return { items, setItems, error };
}

function SupportInbox() {
  const { getToken } = useFormaAuth();
  const { items, setItems, error } = useAdminList<SupportMessage>(fetchSupportInbox);
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<SupportMessage["status"]>("open");
  const [problem, setProblem] = useState<string | null>(null);

  if (error) return <p role="alert">{error}</p>;
  if (!items) return <p>Loading…</p>;

  const inStatus = items.filter((item) => item.status === status);
  const shown = inStatus.filter((item) => category === "all" || item.category === category);
  const count = (id: string) => inStatus.filter((item) => item.category === id).length;

  async function move(item: SupportMessage) {
    const next = item.status === "open" ? "done" : "open";
    const apply = (value: SupportMessage["status"]) =>
      setItems((current) => current && current.map((other) => (other.id === item.id ? { ...other, status: value } : other)));
    setProblem(null);
    apply(next);
    try {
      await setSupportStatus(item.id, next, await getToken());
    } catch (failure) {
      apply(item.status);
      setProblem(failure instanceof Error ? failure.message : "That couldn't be saved.");
    }
  }

  return (
    <>
      <div className="bb-chips" role="group" aria-label="Status">
        {(["open", "done"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>
            {value === "open" ? "To do" : "Done"} ({items.filter((item) => item.status === value).length})
          </button>
        ))}
      </div>
      <div className="bb-chips" role="group" aria-label="Topic">
        <button type="button" aria-pressed={category === "all"} onClick={() => setCategory("all")}>All topics</button>
        {supportCategories.map((item) => (
          <button key={item.id} type="button" aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
            {item.label} ({count(item.id)})
          </button>
        ))}
      </div>
      {problem && <p role="alert">{problem}</p>}
      {shown.length === 0 ? <p>{status === "open" ? "Nothing to do here." : "Nothing marked done yet."}</p> : (
        <ul>
          {shown.map((item) => (
            <li key={item.id}>
              <b>{supportCategories.find((other) => other.id === item.category)?.label || item.category}</b>
              <p className="bb-admin__message">{item.message}</p>
              {item.link && <p>About: {item.link}</p>}
              <p className="bb-admin__contact">
                {item.contact ? <>Reply to: {item.contact} <CopyButton value={item.contact} label="Copy contact" /></> : "No contact given"}
              </p>
              <small>
                {new Date(item.created_at).toLocaleString()} · {item.owner_user_id ? `account ${item.owner_user_id}` : "not signed in"}
              </small>
              <button type="button" className="bb-panel-link" onClick={() => move(item)}>
                {item.status === "open" ? "Mark as done" : "Move back to do"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FundingList() {
  const { items, error } = useAdminList<FundingItem>(fetchFundingList);
  if (error) return <p role="alert">{error}</p>;
  if (!items) return <p>Loading…</p>;
  if (items.length === 0) return <p>No one has asked yet.</p>;
  return (
    <ul>
      {items.map((item) => (
        <li key={item.project_id}>
          <Link href={`/project/${encodeURIComponent(item.project_id)}`}>{item.title}</Link>
          <p>{item.prompt}</p>
          <small>Asked {new Date(item.decided_at).toLocaleDateString()} · account {item.owner_user_id}</small>
        </li>
      ))}
    </ul>
  );
}

export default function AdminPanel({ initialTab }: { initialTab: Tab }) {
  const { isGuest, isLoaded, openSignIn } = useFormaAuth();
  const [tab, setTab] = useState<Tab>(initialTab);
  return (
    <main className="bb-funding">
      <Link href="/app">← Back to Bluebuild</Link>
      <h1>Admin</h1>
      {!isLoaded ? <p>Loading…</p> : isGuest ? (
        <button type="button" className="bb-launch-btn" onClick={() => openSignIn({ redirectUrl: window.location.href })}>Sign in</button>
      ) : (
        <>
          <div className="bb-chips is-tabs" role="group" aria-label="Section">
            {TABS.map((item) => (
              <button key={item.id} type="button" aria-pressed={tab === item.id} onClick={() => setTab(item.id)}>{item.label}</button>
            ))}
          </div>
          {tab === "support" ? <SupportInbox /> : <FundingList />}
        </>
      )}
    </main>
  );
}
