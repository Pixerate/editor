import type {
  PanelEdgeHold,
  PanelGlue,
  PanelId,
  PanelPlacement,
  PanelPoint,
  PanelSide,
  PanelTuck,
} from './types';

/** What a panel layout keeps between sessions. Sizes and the live drag are not kept. */
export interface SavedPanelLayout {
  version: 1;
  /** Open panels, back to front. */
  open: PanelId[];
  folded: PanelId[];
  placements: Record<PanelId, PanelPlacement>;
  tabGroups: Record<PanelId, PanelId[]>;
  activeTabs: Record<PanelId, PanelId>;
  /** Panels the layout has seen: one seen for the first time opens, one the person closed stays closed. */
  known: PanelId[];
}

/**
 * Where a layout is kept: local storage, a user's settings on a server, or memory. Either method
 * may return a promise. `load` returns whatever was saved (or nothing); the layout validates it.
 */
export interface PanelLayoutStorage {
  load(key: string): unknown | Promise<unknown>;
  save(key: string, value: SavedPanelLayout): void | Promise<void>;
}

/** Keeps layouts in memory: for tests, previews and hosts that persist elsewhere. */
export function memoryPanelStorage(
  initial: Record<string, unknown> = {},
): PanelLayoutStorage & { entries: Map<string, unknown> } {
  const entries = new Map<string, unknown>(Object.entries(initial));
  return {
    entries,
    load: (key) => entries.get(key),
    save: (key, value) => {
      entries.set(key, structuredCloneSafe(value));
    },
  };
}

/** Keeps layouts in `localStorage` (or another Web Storage) as JSON. Does nothing where there is none. */
export function webPanelStorage(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof globalThis !== 'undefined'
    ? (globalThis as { localStorage?: Storage }).localStorage
    : undefined,
): PanelLayoutStorage {
  return {
    load(key) {
      try {
        const raw = storage?.getItem(key);
        return raw ? JSON.parse(raw) : undefined;
      } catch {
        return undefined;
      }
    },
    save(key, value) {
      try {
        storage?.setItem(key, JSON.stringify(value));
      } catch {
        // Full or blocked storage loses the layout, never the session.
      }
    },
  };
}

function structuredCloneSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const SIDES: readonly PanelSide[] = ['top', 'bottom', 'left', 'right'];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is PanelId => typeof v === 'string' && v.length > 0;
const isSide = (v: unknown): v is PanelSide => SIDES.includes(v as PanelSide);

function ids(value: unknown): PanelId[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isId))];
}

function point(value: unknown): PanelPoint | null {
  if (!isRecord(value) || !isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return null;
  return { x: value.x, y: value.y };
}

function hold(value: unknown): PanelEdgeHold | undefined {
  if (!isRecord(value) || typeof value.far !== 'boolean' || !isFiniteNumber(value.inset)) return undefined;
  return { far: value.far, inset: value.inset };
}

function glue(value: unknown): PanelGlue | undefined {
  if (!isRecord(value) || !isId(value.host) || !isSide(value.side) || !isFiniteNumber(value.offset)) {
    return undefined;
  }
  return { host: value.host, side: value.side, offset: value.offset };
}

function tuck(value: unknown): PanelTuck | undefined {
  if (!isRecord(value) || !isSide(value.side) || !isFiniteNumber(value.offset)) return undefined;
  return { side: value.side, offset: value.offset };
}

/** A saved placement, or null when it is not one. Unknown or broken parts are dropped. */
export function parsePanelPlacement(value: unknown): PanelPlacement | null {
  if (!isRecord(value)) return null;
  const origin = point(value.origin);
  if (!origin) return null;
  const placement: PanelPlacement = { origin };
  const x = hold(value.holdX);
  const y = hold(value.holdY);
  const g = glue(value.glue);
  const t = tuck(value.tuck);
  if (x) placement.holdX = x;
  if (y) placement.holdY = y;
  if (g) placement.glue = g;
  if (t) placement.tuck = t;
  return placement;
}

/**
 * Validates what storage returned. Anything that is not a saved layout gives null; a saved layout
 * with broken entries keeps the rest. Never throws.
 */
export function parseSavedPanelLayout(value: unknown): SavedPanelLayout | null {
  if (!isRecord(value) || value.version !== 1) return null;
  const placements: Record<PanelId, PanelPlacement> = {};
  if (isRecord(value.placements)) {
    for (const [id, raw] of Object.entries(value.placements)) {
      const placement = parsePanelPlacement(raw);
      if (placement && placement.glue?.host !== id) placements[id] = placement;
    }
  }
  const tabGroups: Record<PanelId, PanelId[]> = {};
  const grouped = new Set<PanelId>();
  if (isRecord(value.tabGroups)) {
    for (const [host, raw] of Object.entries(value.tabGroups)) {
      if (grouped.has(host)) continue;
      const members = ids(raw).filter((m) => m !== host && !grouped.has(m) && !(m in tabGroups));
      if (members.length === 0) continue;
      tabGroups[host] = members;
      grouped.add(host);
      members.forEach((m) => grouped.add(m));
    }
  }
  const activeTabs: Record<PanelId, PanelId> = {};
  if (isRecord(value.activeTabs)) {
    for (const [host, active] of Object.entries(value.activeTabs)) {
      if (tabGroups[host] && isId(active) && (active === host || tabGroups[host].includes(active))) {
        activeTabs[host] = active;
      }
    }
  }
  return {
    version: 1,
    open: ids(value.open),
    folded: ids(value.folded),
    placements,
    tabGroups,
    activeTabs,
    known: ids(value.known),
  };
}
