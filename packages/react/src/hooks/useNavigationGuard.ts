import { useState, useEffect, useCallback, useRef } from "react";
import { createNavigationBypass } from "@pixerate/editor";

export interface UseNavigationGuardOptions {
  /** Whether the current form or editor has unsaved changes */
  isDirty: boolean;
  /** Whether guarding is enabled (defaults to true) */
  enabled?: boolean;
  /**
   * Custom navigation function (e.g. router.push from next/navigation or react-router). After
   * `confirmLeave`, the guard lets the navigation to that URL through once; return the router's
   * promise, if it has one, to end that allowance when the navigation settles.
   */
  onNavigate?: (url: string) => void | PromiseLike<unknown>;
  /** Optional callback fired when an internal navigation attempt is intercepted */
  onBlocked?: (url: string) => void;
}

export interface UseNavigationGuardReturn {
  /** Whether the unsaved changes confirmation dialog should be displayed */
  showConfirm: boolean;
  /** Setter to manually control the dialog visibility */
  setShowConfirm: (show: boolean) => void;
  /** The target URL that the user attempted to navigate to */
  pendingUrl: string | null;
  /**
   * Call it from a router guard before a programmatic navigation: true when the navigation to
   * `url` was blocked (the dialog opens), false when it may go ahead, including the navigation
   * `confirmLeave` started.
   */
  intercept: (url: string) => boolean;
  /** Proceeds with the blocked navigation and closes the dialog */
  confirmLeave: () => void;
  /** Cancels the navigation attempt and keeps the user on the current page */
  cancelLeave: () => void;
}

/**
 * Hook to guard against navigation when there are unsaved changes.
 * Intercepts external unloads (`beforeunload`), internal link clicks, and programmatic navigations.
 */
export function useNavigationGuard({
  isDirty,
  enabled = true,
  onNavigate,
  onBlocked,
}: UseNavigationGuardOptions): UseNavigationGuardReturn {
  const [showConfirm, setShowConfirm] = useState(false);
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);
  const [bypass] = useState(createNavigationBypass);

  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  const onBlockedRef = useRef(onBlocked);
  onBlockedRef.current = onBlocked;

  // 1. Intercept external navigation / tab close (beforeunload)
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!enabled || !isDirty) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (bypass.takeUnload()) return;
      e.preventDefault();
      e.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [enabled, isDirty, bypass]);

  // 2. Intercept internal anchor link clicks
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined")
      return;
    if (!enabled || !isDirty) return;

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a");

      if (!anchor) return;
      if (anchor.target === "_blank") return;

      // Only guard internal origins
      const isInternal = anchor.host === window.location.host;
      if (!isInternal) return;

      // Ignore navigation to the exact same path & query
      if (
        anchor.pathname === window.location.pathname &&
        anchor.search === window.location.search
      ) {
        return;
      }

      if (bypass.take(anchor.href)) return;

      e.preventDefault();
      e.stopPropagation();

      const href = anchor.href;
      bypass.clear();
      setPendingUrl(href);
      setShowConfirm(true);
      onBlockedRef.current?.(href);
    };

    document.addEventListener("click", handleClick, { capture: true });
    return () => {
      document.removeEventListener("click", handleClick, { capture: true });
    };
  }, [enabled, isDirty, bypass]);

  const intercept = useCallback(
    (url: string): boolean => {
      if (bypass.take(url)) return false;
      if (enabled && isDirty) {
        bypass.clear();
        setPendingUrl(url);
        setShowConfirm(true);
        onBlockedRef.current?.(url);
        return true;
      }
      return false;
    },
    [enabled, isDirty, bypass],
  );

  const confirmLeave = useCallback(() => {
    setShowConfirm(false);
    const target = pendingUrl;
    setPendingUrl(null);
    if (target) {
      if (onNavigateRef.current) {
        bypass.allow(target);
        bypass.settle(onNavigateRef.current(target));
      } else if (typeof window !== "undefined") {
        bypass.allowUnload();
        window.location.href = target;
      }
    }
  }, [pendingUrl, bypass]);

  const cancelLeave = useCallback(() => {
    bypass.clear();
    setShowConfirm(false);
    setPendingUrl(null);
  }, [bypass]);

  return {
    showConfirm,
    setShowConfirm,
    pendingUrl,
    intercept,
    confirmLeave,
    cancelLeave,
  };
}
