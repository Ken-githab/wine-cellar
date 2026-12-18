"use client";

import { useEffect, useState } from "react";
import type { AppUser } from "@/app/types/auth";

const AUTH_CACHE_KEY = "wine-cellar-auth-user";

function readCachedUser(): AppUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppUser>;
    if (typeof parsed.id === "string" && typeof parsed.email === "string") {
      return { id: parsed.id, email: parsed.email };
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: AppUser | null): void {
  if (typeof window === "undefined") return;
  try {
    if (user) {
      localStorage.setItem(AUTH_CACHE_KEY, JSON.stringify({ id: user.id, email: user.email }));
    } else {
      localStorage.removeItem(AUTH_CACHE_KEY);
    }
  } catch {
    /* noop */
  }
}

async function postAuth(path: string, body?: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(json.error ?? "通信に失敗しました。");
  }
  return json as { user?: AppUser };
}

export function useAuth() {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch("/api/auth/session");
        if (!response.ok) {
          // サーバーエラー（5xx等）ならオフライン時と同じく直前のログイン表示を維持
          if (response.status >= 500) {
            setUser(readCachedUser());
          } else {
            writeCachedUser(null);
            setUser(null);
          }
          return;
        }
        const json = await response.json();
        const nextUser = json.user ?? null;
        writeCachedUser(nextUser);
        setUser(nextUser);
      } catch {
        // 圏外・オフラインで再起動しても直前にログインしていた画面を開いて記録を続けられるようにする
        setUser(readCachedUser());
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const signIn = async (email: string, password: string) => {
    try {
      const { user: nextUser } = await postAuth("/api/auth/login", { email, password });
      writeCachedUser(nextUser ?? null);
      setUser(nextUser ?? null);
      return { error: null };
    } catch (error) {
      return { error };
    }
  };

  const signUp = async (email: string, password: string) => {
    try {
      const { user: nextUser } = await postAuth("/api/auth/signup", { email, password });
      writeCachedUser(nextUser ?? null);
      setUser(nextUser ?? null);
      return { error: null };
    } catch (error) {
      return { error };
    }
  };

  const signOut = async () => {
    await postAuth("/api/auth/logout");
    writeCachedUser(null);
    setUser(null);
  };

  return { user, loading, signIn, signUp, signOut };
}
