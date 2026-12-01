/**
 * Whether two navigation URLs point at the same place. Relative URLs resolve against the current
 * page, so `"/projects"` matches the `https://host/projects` a router reports.
 */
export function sameNavigationUrl(a: string, b: string): boolean {
  const base =
    typeof window !== "undefined" && window.location?.href
      ? window.location.href
      : "http://localhost/";
  try {
    return new URL(a, base).href === new URL(b, base).href;
  } catch {
    return a === b;
  }
}

/**
 * The one navigation a navigation guard lets through after the user confirms leaving. It holds
 * the confirmed URL rather than an on/off flag, so a later, unrelated navigation (or a tab close)
 * is still guarded.
 */
export interface NavigationBypass {
  /** Lets the next navigation to `url` through. Call it before `onNavigate(url)`. */
  allow(url: string): void;
  /**
   * Pass it what `onNavigate` returned. A promise (SvelteKit `goto`, React Router `navigate`)
   * ends the allowance when it settles; anything else leaves it until the navigation arrives.
   */
  settle(result: unknown): void;
  /** Lets the next `beforeunload` through, for a guard that leaves with `window.location.href`. */
  allowUnload(): void;
  /** True, once, for a navigation to the allowed URL. */
  take(url: string | null | undefined): boolean;
  /** True, once, for the `beforeunload` that `allowUnload` let through. */
  takeUnload(): boolean;
  /** Ends any allowance: when the user cancels, or the guard blocks another navigation. */
  clear(): void;
}

/** A {@link NavigationBypass} for one navigation guard. */
export function createNavigationBypass(): NavigationBypass {
  let allowed: { url: string } | null = null;
  let unload = false;

  return {
    allow(url) {
      allowed = { url };
      unload = false;
    },
    settle(result) {
      const token = allowed;
      if (!token || !result || typeof (result as PromiseLike<unknown>).then !== "function") return;
      const end = () => {
        if (allowed === token) allowed = null;
      };
      (result as PromiseLike<unknown>).then(end, end);
    },
    allowUnload() {
      allowed = null;
      unload = true;
    },
    take(url) {
      if (!allowed || !url || !sameNavigationUrl(allowed.url, url)) return false;
      allowed = null;
      return true;
    },
    takeUnload() {
      if (!unload) return false;
      unload = false;
      return true;
    },
    clear() {
      allowed = null;
      unload = false;
    },
  };
}
