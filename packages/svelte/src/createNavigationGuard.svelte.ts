import { createNavigationBypass } from "@pixerate/editor";

/** The parts of SvelteKit's `BeforeNavigate` argument the guard reads. */
export interface NavigationGuardBeforeNavigateInput {
  cancel?: () => void;
  to?: { url?: URL | { href: string } | string | null } | null;
  willUnload?: boolean;
  shallow?: boolean;
  type?: string;
}

export interface CreateNavigationGuardOptions {
  /** Function or boolean returning whether there are unsaved changes */
  isDirty: boolean | (() => boolean);
  /** Whether guarding is enabled (defaults to true) */
  enabled?: boolean | (() => boolean);
  /**
   * Optional custom navigation callback (e.g. SvelteKit `goto`). After `confirmLeave`, the guard
   * lets the navigation to that URL through once; return `goto`'s promise to end that allowance
   * when the navigation settles.
   */
  onNavigate?: (url: string) => void | PromiseLike<unknown>;
  /** Optional callback fired when an internal navigation is intercepted */
  onBlocked?: (url: string) => void;
}

export interface NavigationGuardManager {
  readonly showConfirm: boolean;
  setShowConfirm(show: boolean): void;
  readonly pendingUrl: string | null;
  /** True when the navigation to `url` was blocked (the dialog opens), false when it may go ahead. */
  intercept(url: string): boolean;
  /**
   * Pass to SvelteKit's `beforeNavigate`: cancels a navigation while there are unsaved changes and
   * opens the dialog. Leaving the app and shallow routing pass through (`beforeunload` guards the
   * former). A cancelled back / forward navigation is retried with `onNavigate`, which adds a
   * history entry rather than moving through history.
   */
  beforeNavigate(navigation: NavigationGuardBeforeNavigateInput): void;
  confirmLeave(): void;
  cancelLeave(): void;
  destroy(): void;
}

/**
 * Headless Svelte 5 rune managing navigation guard state, SvelteKit `beforeNavigate`
 * hook adaptation, and `beforeunload` interception.
 */
export function createNavigationGuard(
  options: CreateNavigationGuardOptions,
): NavigationGuardManager {
  let showConfirm = $state(false);
  let pendingUrl = $state<string | null>(null);
  const bypass = createNavigationBypass();

  const getIsDirty = () =>
    typeof options.isDirty === "function" ? options.isDirty() : options.isDirty;

  const getEnabled = () =>
    typeof options.enabled === "function"
      ? options.enabled()
      : (options.enabled ?? true);

  function handleBeforeUnload(e: BeforeUnloadEvent) {
    if (bypass.takeUnload() || !getEnabled() || !getIsDirty()) return;
    e.preventDefault();
    e.returnValue = "";
  }

  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", handleBeforeUnload);
  }

  function resolveUrl(url: URL | { href: string } | string | null | undefined): string | null {
    if (!url) return null;
    return typeof url === "string" ? url : url.href;
  }

  function intercept(url: string): boolean {
    if (bypass.take(url)) return false;
    if (getEnabled() && getIsDirty()) {
      bypass.clear();
      pendingUrl = url;
      showConfirm = true;
      options.onBlocked?.(url);
      return true;
    }
    return false;
  }

  function beforeNavigate(navigation: NavigationGuardBeforeNavigateInput): void {
    if (navigation.willUnload || navigation.shallow) return;
    const targetUrl = resolveUrl(navigation.to?.url);
    if (bypass.take(targetUrl)) return;
    if (!getEnabled() || !getIsDirty()) return;

    bypass.clear();
    navigation.cancel?.();
    pendingUrl = targetUrl;
    showConfirm = true;
    if (targetUrl) {
      options.onBlocked?.(targetUrl);
    }
  }

  function confirmLeave() {
    showConfirm = false;
    const target = pendingUrl;
    pendingUrl = null;
    if (target) {
      if (options.onNavigate) {
        bypass.allow(target);
        bypass.settle(options.onNavigate(target));
      } else if (typeof window !== "undefined") {
        bypass.allowUnload();
        window.location.href = target;
      }
    }
  }

  function cancelLeave() {
    bypass.clear();
    showConfirm = false;
    pendingUrl = null;
  }

  function destroy() {
    if (typeof window !== "undefined") {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    }
  }

  return {
    get showConfirm() {
      return showConfirm;
    },
    setShowConfirm(val: boolean) {
      showConfirm = val;
    },
    get pendingUrl() {
      return pendingUrl;
    },
    intercept,
    beforeNavigate,
    confirmLeave,
    cancelLeave,
    destroy,
  };
}
