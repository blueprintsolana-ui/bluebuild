"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Globe2, Lock, X } from "lucide-react";

import {
  closeSharingHere,
  fetchDesignSharing,
  rememberPendingShare,
  saveDesignSharing,
  sharingClosedHere,
  takePendingShare,
  type DesignSharing,
  type DesignVisibility,
} from "../lib/design-sharing";

type DesignSharingGateProps = {
  /** The owner's design, or null when there is nothing to ask about. */
  projectId: string | null;
  /** True once the design is drawn and nothing is being generated. */
  finished: boolean;
  isGuest: boolean;
  getToken: () => Promise<string | null>;
  openSignIn: (options: { redirectUrl: string }) => void;
  onChanged: () => void;
  children: ReactNode;
};

/**
 * Wraps the project panel. Once a private design is finished, blurs it and asks
 * its owner who can see it; afterwards shows the choice in a strip on top.
 */
export function DesignSharingGate(props: DesignSharingGateProps) {
  // Each design starts with fresh state.
  return <SharingGate key={`${props.projectId}:${props.isGuest}`} {...props} />;
}

function SharingGate({ projectId, finished, isGuest, getToken, openSignIn, onChanged, children }: DesignSharingGateProps) {
  const [sharing, setSharing] = useState<DesignSharing | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<DesignVisibility | null>(null);
  const [error, setError] = useState<string | null>(null);
  const callbacks = useRef({ getToken, onChanged });
  useEffect(() => {
    callbacks.current = { getToken, onChanged };
  });

  useEffect(() => {
    if (!projectId || !finished) return;
    let cancelled = false;
    (async () => {
      let current: DesignSharing;
      try {
        current = await fetchDesignSharing(projectId, await callbacks.current.getToken());
      } catch {
        return; // Without an answer from the server, leave the design alone.
      }
      if (cancelled) return;
      setSharing(current);
      const pending = isGuest ? null : takePendingShare(projectId);
      if (pending && current.visibility === "private") {
        try {
          const saved = await saveDesignSharing(projectId, "public", pending.considerFunding, await callbacks.current.getToken());
          if (cancelled) return;
          setSharing(saved);
          callbacks.current.onChanged();
          return;
        } catch (problem) {
          if (cancelled) return;
          setError(problem instanceof Error ? problem.message : "Your design couldn't be shared. Please try again.");
          setAsking(true);
          return;
        }
      }
      if (current.visibility === "private" && !current.decided && !sharingClosedHere(projectId)) setAsking(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [finished, isGuest, projectId]);

  const close = () => {
    if (projectId) closeSharingHere(projectId);
    setError(null);
    setAsking(false);
  };

  const choose = async (visibility: DesignVisibility, considerFunding: boolean) => {
    if (!projectId || busy) return;
    if (isGuest) {
      if (visibility === "private") {
        close();
        return;
      }
      rememberPendingShare(projectId, considerFunding);
      openSignIn({ redirectUrl: new URL(`/project/${encodeURIComponent(projectId)}`, window.location.origin).href });
      return;
    }
    setBusy(visibility);
    setError(null);
    try {
      setSharing(await saveDesignSharing(projectId, visibility, considerFunding, await getToken()));
      closeSharingHere(projectId);
      setAsking(false);
      onChanged();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Your choice couldn't be saved. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const open = asking && finished && Boolean(sharing);
  const isPublic = sharing?.visibility === "public";
  return (
    <div className="bb-share">
      {sharing && finished && (
        <div className="bb-share__strip" inert={open}>
          {isPublic ? <Globe2 aria-hidden="true" /> : <Lock aria-hidden="true" />}
          <span>
            <strong>{isPublic ? "Public" : "Private"}</strong>
            {isPublic
              ? sharing.consider_funding ? " · in Community, open to funding" : " · in Community"
              : " · only you can see this"}
          </span>
          <button type="button" onClick={() => setAsking(true)}>Change</button>
        </div>
      )}
      <div className={`bb-share__content${open ? " is-blurred" : ""}`} inert={open}>{children}</div>
      {open && sharing && (
        <SharingQuestion sharing={sharing} isGuest={isGuest} busy={busy} error={error} onChoose={choose} onClose={close} />
      )}
    </div>
  );
}

function SharingQuestion({
  sharing,
  isGuest,
  busy,
  error,
  onChoose,
  onClose,
}: {
  sharing: DesignSharing;
  isGuest: boolean;
  busy: DesignVisibility | null;
  error: string | null;
  onChoose: (visibility: DesignVisibility, considerFunding: boolean) => void;
  onClose: () => void;
}) {
  const [considerFunding, setConsiderFunding] = useState(sharing.consider_funding);
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, []);
  const isPublic = sharing.visibility === "public";
  return (
    <div className="bb-share__veil">
      <section
        ref={cardRef}
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="bb-share__card"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !busy) onClose();
        }}
      >
        <button type="button" className="bb-share__close" onClick={onClose} disabled={Boolean(busy)} aria-label="Close without changing">
          <X aria-hidden="true" />
        </button>
        <span className="bb-eyebrow is-amber">{sharing.decided || isPublic ? "Sharing" : "Your design is ready"}</span>
        <h2 id={titleId}>Who can see it?</h2>

        <div className="bb-share__options">
          <div className="bb-share__option">
            <h3><Globe2 aria-hidden="true" /> Public</h3>
            <ul>
              <li>Shows in Community with your prompt</li>
              <li>People can save and remix it</li>
              <li>Can be considered for funding</li>
            </ul>
            <label>
              <input
                type="checkbox"
                checked={considerFunding}
                disabled={Boolean(busy)}
                onChange={(event) => setConsiderFunding(event.target.checked)}
              />
              <span>Consider my design for Bluebuild funding</span>
            </label>
            <button
              type="button"
              className={`bb-launch-btn${busy === "public" ? " is-busy" : ""}`}
              disabled={Boolean(busy)}
              onClick={() => onChoose("public", considerFunding)}
            >
              {busy === "public" ? "Saving…" : isGuest ? "Sign in to make it public" : isPublic ? "Save as public" : "Make it public"}
            </button>
          </div>
          <div className="bb-share__option">
            <h3><Lock aria-hidden="true" /> Private</h3>
            <ul>
              <li>Only you can see it</li>
              <li>Stays out of Community</li>
              <li>Can&apos;t be considered for funding</li>
            </ul>
            <button type="button" className="bb-panel-link" disabled={Boolean(busy)} onClick={() => onChoose("private", false)}>
              {busy === "private" ? "Saving…" : isPublic ? "Make it private" : "Keep it private"}
            </button>
          </div>
        </div>

        {error && <p className="bb-share__error" role="alert">{error}</p>}
        <p className="bb-share__tip">
          Tip: you can change this later. Going private hides it from now on, but not copies people already made.
          Funding isn&apos;t guaranteed.
        </p>
      </section>
    </div>
  );
}
