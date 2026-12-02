"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api } from "@/services/apiClient";
import {
  AUTH_ENABLED,
  MAX_SEATS_GUEST,
  MAX_SEATS_MEMBER,
} from "@/services/apiConfig";
import type { LoginRequest, SignupRequest, User } from "@/types/api";

interface AuthState {
  // null is guest, a normal state and not a failure.
  user: User | null;
  // False until the startup check settles. The header and route guards wait on it, since flashing
  // Sign in at someone already signed in is worse than showing nothing.
  ready: boolean;
  // The server caps a hold per guest or member. Mirrored here so the UI stops you at the limit
  // instead of the API refusing. The server stays the authority.
  maxSeats: number;
  // These let the error through on purpose: a form must render that the email is taken itself,
  // and swallowing it would hide success from failure.
  logIn: (body: LoginRequest) => Promise<void>;
  signUp: (body: SignupRequest) => Promise<void>;
  logOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // Mock mode has no session to find, so there is nothing to wait for.
  const [ready, setReady] = useState(!AUTH_ENABLED);

  useEffect(() => {
    if (!AUTH_ENABLED) return;

    let cancelled = false;

    void (async () => {
      try {
        const me = await api.me();
        if (!cancelled) setUser(me);
      } catch {
        // Swallowed on purpose. A 401 means guest, the common case. Any other failure also lands
        // in guest state, the safe default: the worst case is being asked to sign in again.
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const logIn = useCallback(async (body: LoginRequest) => {
    setUser(await api.logIn(body));
  }, []);

  const signUp = useCallback(async (body: SignupRequest) => {
    setUser(await api.signUp(body));
  }, []);

  const logOut = useCallback(async () => {
    try {
      await api.logOut();
    } finally {
      // Cleared even when the call failed. The cookies may be gone, and staying signed in after
      // Log out is the worse wrong answer.
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      ready,
      maxSeats: user ? MAX_SEATS_MEMBER : MAX_SEATS_GUEST,
      logIn,
      signUp,
      logOut,
    }),
    [user, ready, logIn, signUp, logOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  // Throws instead of returning a guest default. Reading auth outside the provider is a wiring
  // mistake, and a silent guest would hide it.
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
