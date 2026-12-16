"use client";

import React, { createContext, useContext, useMemo } from "react";
import { UserButton, useAuth, useClerk, useUser } from "@clerk/nextjs";
import type { FormaAuthMode } from "./auth-mode";
import { claimGuestDesigns, forgetGuestToken, storedGuestToken } from "./guest-session";

type OpenSignInOptions = { redirectUrl?: string };

type FormaAuthValue = {
  mode: FormaAuthMode;
  authRequired: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  /** Signed out on the hosted site: designs are made as a guest until sign-in. */
  isGuest: boolean;
  hasIdentity: boolean;
  identityKey: string;
  userImageUrl: string | null;
  getToken: (options?: { skipCache?: boolean }) => Promise<string | null>;
  openSignIn: (options?: OpenSignInOptions) => void;
};

const FormaAuthContext = createContext<FormaAuthValue | null>(null);

const localAuthValue: FormaAuthValue = {
  mode: "local",
  authRequired: false,
  isLoaded: true,
  isSignedIn: false,
  isGuest: false,
  hasIdentity: true,
  identityKey: "local",
  userImageUrl: null,
  getToken: async () => null,
  openSignIn: () => undefined,
};

function ClerkAuthBridge({ children }: { children: React.ReactNode }) {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const { openSignIn } = useClerk();
  const { user } = useUser();
  const lastResolvedIdentityRef = React.useRef<string | null>(null);
  const identityBoundaryKeyRef = React.useRef("initial-session");
  // After signing in, designs made as a guest in this browser move to the account
  // before the app loads, so they show up under the account straight away.
  const [guestClaimSettledFor, setGuestClaimSettledFor] = React.useState<string | null>(null);
  const guestClaimPending = Boolean(isLoaded && isSignedIn && userId && guestClaimSettledFor !== userId && storedGuestToken());
  React.useEffect(() => {
    const token = storedGuestToken();
    if (!guestClaimPending || !token || !userId) return;
    let cancelled = false;
    (async () => {
      let finished = false;
      try {
        finished = await claimGuestDesigns(token, await getToken());
      } catch {
        finished = false;
      }
      if (finished) forgetGuestToken();
      if (!cancelled) setGuestClaimSettledFor(userId);
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, guestClaimPending, userId]);
  if (isLoaded) {
    const resolvedIdentity = userId || "signed-out";
    if (
      lastResolvedIdentityRef.current !== null
      && lastResolvedIdentityRef.current !== resolvedIdentity
    ) {
      // Remount on a real account transition, but not when Clerk merely
      // resolves the initial session after hydration.
      identityBoundaryKeyRef.current = `session:${resolvedIdentity}`;
    }
    lastResolvedIdentityRef.current = resolvedIdentity;
  }
  const value = useMemo<FormaAuthValue>(
    () => ({
      mode: "clerk",
      authRequired: true,
      isLoaded: isLoaded && !guestClaimPending,
      isSignedIn: Boolean(isSignedIn),
      isGuest: isLoaded && !isSignedIn,
      hasIdentity: Boolean(isSignedIn),
      identityKey: userId || (isSignedIn ? "clerk-signed-in" : "clerk-signed-out"),
      userImageUrl: user?.imageUrl || null,
      getToken: async (options?: { skipCache?: boolean }) => (await getToken(options)) || null,
      openSignIn: (options) => {
        void openSignIn(options);
      },
    }),
    [getToken, guestClaimPending, isLoaded, isSignedIn, openSignIn, user?.imageUrl, userId]
  );
  return (
    <FormaAuthContext.Provider value={value}>
      <React.Fragment key={identityBoundaryKeyRef.current}>{children}</React.Fragment>
    </FormaAuthContext.Provider>
  );
}

export function FormaAuthProvider({
  mode,
  children,
}: {
  mode: FormaAuthMode;
  children: React.ReactNode;
}) {
  if (mode === "clerk") return <ClerkAuthBridge>{children}</ClerkAuthBridge>;
  return <FormaAuthContext.Provider value={localAuthValue}>{children}</FormaAuthContext.Provider>;
}

export function useFormaAuth() {
  const value = useContext(FormaAuthContext);
  if (!value) throw new Error("useFormaAuth must be used inside FormaAuthProvider.");
  return value;
}

export function FormaUserButton({ afterSignOutUrl = "/" }: { afterSignOutUrl?: string }) {
  const { mode, isSignedIn } = useFormaAuth();
  if (mode !== "clerk" || !isSignedIn) return null;
  return <UserButton afterSignOutUrl={afterSignOutUrl} />;
}
