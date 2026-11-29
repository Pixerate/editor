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
  /** Optional custom navigation callback (e.g. SvelteKit goto) */
  onNavigate?: (url: string) => void;
  /** Optional callback fired when an internal navigation is intercepted */
  onBlocked?: (url: string) => void;
}

export interface NavigationGuardManager {
  readonly showConfirm: boolean;
  setShowConfirm(show: boolean): void;
  readonly pendingUrl: string | null;
  intercept(url: string): boolean;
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
  let bypassing = false;

  const getIsDirty = () =>
    typeof options.isDirty === "function" ? options.isDirty() : options.isDirty;

  const getEnabled = () =>
    typeof options.enabled === "function"
      ? options.enabled()
      : (options.enabled ?? true);

  function handleBeforeUnload(e: BeforeUnloadEvent) {
    if (bypassing || !getEnabled() || !getIsDirty()) return;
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
    if (bypassing) {
      bypassing = false;
      return false;
    }
    if (getEnabled() && getIsDirty()) {
      pendingUrl = url;
      showConfirm = true;
      options.onBlocked?.(url);
      return true;
    }
    return false;
  }

  function beforeNavigate(navigation: NavigationGuardBeforeNavigateInput): void {
    if (navigation.willUnload || navigation.shallow) return;
    if (bypassing) {
      bypassing = false;
      return;
    }
    if (!getEnabled() || !getIsDirty()) return;

    const targetUrl = resolveUrl(navigation.to?.url);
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
      bypassing = true;
      if (options.onNavigate) {
        options.onNavigate(target);
      } else if (typeof window !== "undefined") {
        window.location.href = target;
      }
    }
  }

  function cancelLeave() {
    bypassing = false;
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
