"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "./LanguageProvider";
import { discardBody } from "@/lib/http";

const Context = createContext({ unreadCount: 0, refresh: () => {} });
export const useUnreadMessages = () => useContext(Context);

export function MessagingProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [unreadCount, setUnreadCount] = useState(0);
  // Each refresh gets a generation number; replies from older generations are
  // ignored rather than aborted, so no aborted body stream can surface as an
  // unhandled rejection. The timeout still bounds a hung request.
  const generation = useRef(0);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const refresh = useCallback((force = false) => {
    if (!mounted.current || document.visibilityState !== "visible" || !navigator.onLine) return;
    if (inFlight.current && !force) return;
    const current = ++generation.current;
    inFlight.current = true;
    void fetch("/api/v1/messaging/unread", {
      credentials: "include", cache: "no-store", signal: AbortSignal.timeout(10_000),
    }).then(async (response) => {
      const data = response.ok ? await response.json() : (discardBody(response), null);
      if (current === generation.current && mounted.current && (response.ok || response.status === 401))
        setUnreadCount(typeof data?.unread_count === "number" ? data.unread_count : 0);
    }).catch(() => { /* Keep the last known count during a connection failure. */ })
      .finally(() => { if (current === generation.current) inFlight.current = false; });
  }, []);

  useEffect(() => {
    mounted.current = true;
    const poll = () => refresh();
    const accountChanged = () => { setUnreadCount(0); refresh(true); };
    poll();
    const timer = window.setInterval(poll, 15_000);
    window.addEventListener("account-changed", accountChanged);
    window.addEventListener("focus", poll);
    window.addEventListener("online", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      window.removeEventListener("account-changed", accountChanged);
      window.removeEventListener("focus", poll);
      window.removeEventListener("online", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [refresh]);

  const forceRefresh = useCallback(() => refresh(true), [refresh]);
  return <Context.Provider value={{ unreadCount, refresh: forceRefresh }}>
    {children}
    <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {unreadCount > 0 ? `${unreadCount} ${t("unread messages", "ujumbe ambao haujasomwa")}` : ""}
    </span>
  </Context.Provider>;
}
