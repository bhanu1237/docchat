"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@app/shared";
import { api } from "@/lib/api";

/** Null until AuthGuard has confirmed the session; children only mount after that. */
export const UserContext = createContext<User | null>(null);

/** The signed-in user. Only valid inside <AuthGuard>, which guarantees a user exists. */
export function useUser(): User {
  const user = useContext(UserContext);
  if (!user) {
    throw new Error("useUser() must be used inside <AuthGuard> (or <AppShell>).");
  }
  return user;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center">
      <svg className="h-6 w-6 animate-spin text-indigo-600" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
}

type SessionState = { status: "loading" } | { status: "signed-in"; user: User };

/** Blocks its children until the session is confirmed; sends anonymous visitors to /login. */
export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionState>({ status: "loading" });

  useEffect(() => {
    // Guards against setState after unmount (React StrictMode runs effects twice in dev).
    let cancelled = false;
    // A failed /me check (not just a 401) also goes to login: without a confirmed session we cannot render the app.
    api
      .me()
      .then((user) => {
        if (cancelled) return;
        if (user) {
          setSession({ status: "signed-in", user });
        } else {
          router.replace("/login");
        }
      })
      .catch(() => {
        if (!cancelled) router.replace("/login");
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (session.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return <UserContext.Provider value={session.user}>{children}</UserContext.Provider>;
}
