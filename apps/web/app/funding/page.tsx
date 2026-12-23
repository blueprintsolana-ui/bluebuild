"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { fetchFundingList, type FundingItem } from "../../lib/design-sharing";
import { useFormaAuth } from "../../lib/forma-auth";

/** Admins only (the backend checks): public designs whose owner asked to be considered for funding. */
export default function FundingPage() {
  const { getToken, isGuest, isLoaded, openSignIn } = useFormaAuth();
  const [items, setItems] = useState<FundingItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoaded || isGuest) return;
    let cancelled = false;
    (async () => {
      try {
        const result = await fetchFundingList(await getToken());
        if (!cancelled) setItems(result.items);
      } catch (problem) {
        if (!cancelled) setError(problem instanceof Error ? problem.message : "The list couldn't be loaded.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, isGuest, isLoaded]);

  return (
    <main className="bb-funding">
      <Link href="/app">← Back to Bluebuild</Link>
      <h1>Designs to consider for funding</h1>
      {isLoaded && isGuest ? (
        <button type="button" className="bb-launch-btn" onClick={() => openSignIn({ redirectUrl: window.location.href })}>Sign in</button>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p>Loading…</p>
      ) : items.length === 0 ? (
        <p>No one has asked yet.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.project_id}>
              <Link href={`/project/${encodeURIComponent(item.project_id)}`}>{item.title}</Link>
              <p>{item.prompt}</p>
              <small>Asked {new Date(item.decided_at).toLocaleDateString()} · account {item.owner_user_id}</small>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
