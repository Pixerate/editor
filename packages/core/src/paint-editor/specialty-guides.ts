/**
 * Guides for specialty paint (`BRUSH_SPECIALTIES`): for each specialty the active brush has, how
 * to paint with it, whether the canvas is set up for the effect to show now (the UV blacklight,
 * heat, magnets, view tilt, a mutation agent, running wet time), and quick actions that set it up.
 * Each action names the agent tool that does the same and its arguments, so the brush panel's
 * buttons, the Specialty panel and agents (`get_specialty_guides`) share one table.
 */

import { brushSpecialtyInfo, type BrushSpecialtyKind } from '../brushes/specialty';
import { daylightOf, glowGain } from './glow';
import type { PaintBrush } from './brush-model';
import type { PaintEditorController, PaintEditorState } from './controller';

/** A quick action of a specialty guide. */
export type BrushSpecialtyActionId = 'uv-on' | 'uv-off' | 'sun-on' | 'pick-water' | 'lights-off' | 'lights-on' | 'let-time-pass' | 'start-bath' | 'stone-pattern' | 'pick-comb' | 'pick-ink-drop' | 'print-bath' | 'warm-canvas' | 'step-heat' | 'cool-canvas' | 'add-magnet' | 'cure-ferrofluid' | 'tilt-view' | 'reset-tilt' | 'seed-pattern';

/** One click that sets the canvas up for a specialty: a button label and the agent tool call that does it. */
export interface BrushSpecialtyAction {
  id: BrushSpecialtyActionId;
  /** Button label (`Turn on UV blacklight`, `Add magnet`…). */
  label: string;
  /** The paint agent tool that does the same (`set_uv_light`, `add_magnet`…). */
  tool: 'set_uv_light' | 'set_brush' | 'set_room_light' | 'advance_glow' | 'start_marbling' | 'apply_marbling_pattern' | 'print_marbling' | 'paint_heat' | 'advance_heat' | 'clear_heat' | 'add_magnet' | 'cure_ferrofluid' | 'set_view_tilt' | 'seed_live_patterns';
  /** That tool's arguments (document pixels). */
  arguments: Record<string, unknown>;
}

/** How to use one specialty of the active brush, and whether the canvas is ready for it. */
export interface BrushSpecialtyGuide {
  kind: BrushSpecialtyKind;
  /** The specialty's name (`Ferrofluid`, `UV-fluorescent ink`…). */
  title: string;
  /** How strokes behave and which canvas controls bring the effect out. */
  howToUse: string;
  /** The canvas as it is now, for this specialty (`UV blacklight is off (strokes are invisible until UV is on)`). */
  status: string;
  /** Whether the effect shows right away on the canvas as it is. */
  ready: boolean;
  /** Quick actions that set the canvas up (none for ghost and mutation paint). */
  actions: BrushSpecialtyAction[];
}

/** The specialty kinds an engine brush lays, in `BRUSH_SPECIALTIES` order (a wet mutation brush is mutation paint, not ghost paint). */
export function paintBrushSpecialties(brush: PaintBrush): BrushSpecialtyKind[] {
  const out: BrushSpecialtyKind[] = [];
  if (brush.ferro.amount > 0) out.push('ferro');
  if (brush.fluorescence.amount > 0) out.push('fluorescence');
  if (brush.thermochromic.hotColor !== null) out.push('thermochromic');
  if (brush.photochromic) out.push('photochromic');
  if (brush.hydrochromic) out.push('hydrochromic');
  if (brush.phosphor && brush.phosphor.amount > 0) out.push('phosphor');
  if (brush.marbling) out.push('marbling');
  if (brush.iridescence) out.push('iridescence');
  if (brush.glitter && brush.glitter.amount > 0) out.push('glitter');
  if (brush.puff && brush.puff.expansion > 0 && brush.engine === 'impasto') out.push('puff');
  if (brush.encaustic && brush.engine === 'impasto') out.push('encaustic');
  if (brush.flock && brush.engine !== 'vortex') out.push('flock');
  if (brush.ghost && !brush.mutation) out.push('ghost');
  if (brush.mutation) out.push('mutation');
  if (brush.livePatterns) out.push('livePatterns');
  return out;
}

/** What the guides read from the editor state. */
export type BrushSpecialtyGuideState = Pick<PaintEditorState, 'brush' | 'uvLight' | 'roomLight' | 'glow' | 'heat' | 'viewTilt' | 'hasMutationAgent' | 'wet'> & {
  document: Pick<PaintEditorState['document'], 'canvas' | 'magnets' | 'ferro' | 'activeLayerId' | 'marbling'>;
};

/** The heat "Warm canvas" paints (`paint_heat` arguments): a hot disc at the centre reaching half the canvas's longer side. */
export function warmCanvasHeat(canvas: { width: number; height: number }): { points: Array<{ x: number; y: number }>; radius: number; temperature: number } {
  return { points: [{ x: Math.round(canvas.width / 2), y: Math.round(canvas.height / 2) }], radius: Math.max(1, Math.min(512, Math.round(Math.max(canvas.width, canvas.height) / 2))), temperature: 1 };
}

/**
 * Whether specialty paint is in play, for a Specialty tab's indicator: the active brush is a
 * specialty brush, or the UV blacklight, heat, magnets or a view tilt is set on the canvas.
 */
export function specialtyInPlay(state: BrushSpecialtyGuideState): boolean {
  return paintBrushSpecialties(state.brush).length > 0 || state.uvLight.on || state.roomLight.level < 1 || state.heat.hotCells > 0 || (state.document.magnets?.length ?? 0) > 0 || state.viewTilt.x !== 0 || state.viewTilt.y !== 0;
}

const PATTERN_WORDS: Readonly<Record<string, string>> = { spots: 'spot', stripes: 'stripe', coral: 'coral', maze: 'maze', worms: 'worm' };
const percent = (v: number) => Math.round(v * 100);

/**
 * One guide per specialty the active brush has (empty for standard brushes and tools), with the
 * canvas's readiness and the quick actions that apply now. `hasMutationAgent` overrides
 * `state.hasMutationAgent`.
 */
export function brushSpecialtyGuides(state: BrushSpecialtyGuideState, options: { hasMutationAgent?: boolean } = {}): BrushSpecialtyGuide[] {
  const brush = state.brush;
  const { width, height } = state.document.canvas;
  const centre = { x: Math.round(width / 2), y: Math.round(height / 2) };
  const guide = (kind: BrushSpecialtyKind, status: string, ready: boolean, actions: BrushSpecialtyAction[] = []): BrushSpecialtyGuide => {
    const info = brushSpecialtyInfo(kind);
    return { kind, title: info.label, howToUse: info.howToUse, status, ready, actions };
  };
  return paintBrushSpecialties(brush).map((kind) => {
    switch (kind) {
      case 'ferro': {
        const n = state.document.magnets?.length ?? 0;
        const liquid = Object.values(state.document.ferro ?? {}).some((s) => s.tiles.size > 0);
        const actions: BrushSpecialtyAction[] = [{ id: 'add-magnet', label: 'Add magnet', tool: 'add_magnet', arguments: { x: Math.min(width - 1, centre.x + 24 * n), y: centre.y } }];
        if (n > 0 && liquid) actions.push({ id: 'cure-ferrofluid', label: 'Cure spikes', tool: 'cure_ferrofluid', arguments: {} });
        const status = n === 0 ? 'No magnets placed — add a magnet to pull liquid ferrofluid into 3D spikes' : `${n} magnet${n === 1 ? '' : 's'} active${liquid ? ' — cure the spikes to keep them as relief' : ''}`;
        return guide(kind, status, n > 0, actions);
      }
      case 'fluorescence': {
        const uv = state.uvLight;
        if (uv.on) return guide(kind, `UV blacklight is on (${percent(uv.strength)}%)`, true, [{ id: 'uv-off', label: 'Turn off UV blacklight', tool: 'set_uv_light', arguments: { on: false } }]);
        const status = brush.fluorescence.invisible ? 'UV blacklight is off (strokes are invisible until UV is on)' : 'UV blacklight is off (strokes glow only under UV)';
        return guide(kind, status, false, [{ id: 'uv-on', label: 'Turn on UV blacklight', tool: 'set_uv_light', arguments: { on: true } }]);
      }
      case 'thermochromic': {
        const { hotColor, threshold } = brush.thermochromic;
        const max = state.heat.max;
        const actions: BrushSpecialtyAction[] = [{ id: 'warm-canvas', label: 'Warm canvas', tool: 'paint_heat', arguments: warmCanvasHeat(state.document.canvas) }];
        if (max > 0) {
          actions.push({ id: 'step-heat', label: 'Step heat', tool: 'advance_heat', arguments: { steps: 10 } });
          actions.push({ id: 'cool-canvas', label: 'Cool canvas', tool: 'clear_heat', arguments: {} });
        }
        const status =
          max <= 0
            ? `Canvas is cool — warm the canvas or paint heat to shift toward ${hotColor}`
            : max < threshold
              ? `Canvas is warm (max ${percent(max)}%), below the ink's ${percent(threshold)}% threshold`
              : `Canvas is warm (max ${percent(max)}%)`;
        return guide(kind, status, max >= threshold, actions);
      }
      case 'photochromic': {
        const { uvColor, threshold } = brush.photochromic!;
        const uv = state.uvLight;
        const level = uv.on ? Math.min(1, uv.strength) : 0;
        if (uv.on) {
          const where = uv.ambient >= 1 ? 'In sunlight' : `UV blacklight is on`;
          const status = level < threshold ? `${where} (${percent(uv.strength)}%), below the ink's ${percent(threshold)}% threshold` : `${where} (${percent(uv.strength)}%) — the ink shows ${uvColor}`;
          return guide(kind, status, level >= threshold, [{ id: 'uv-off', label: 'Back to the shade', tool: 'set_uv_light', arguments: { on: false } }]);
        }
        return guide(kind, `In the shade — put the canvas in the sun to shift toward ${uvColor}`, false, [
          { id: 'sun-on', label: 'Sunlight', tool: 'set_uv_light', arguments: { on: true, strength: 1, ambient: 1 } },
          { id: 'uv-on', label: 'UV blacklight', tool: 'set_uv_light', arguments: { on: true } },
        ]);
      }
      case 'hydrochromic': {
        const { wetColor } = brush.hydrochromic!;
        const wet = state.wet.wet;
        const status = wet ? `The paper is wet in places — the ink shows ${wetColor} there, and fades back as it dries` : `The paper is dry — paint, then brush water over the ink to shift it toward ${wetColor}`;
        return guide(kind, status, wet, [{ id: 'pick-water', label: 'Pick up Add water', tool: 'set_brush', arguments: { id: 'add-water' } }]);
      }
      case 'marbling': {
        const id = state.document.activeLayerId;
        const bath = id ? state.document.marbling?.[id] : undefined;
        if (!bath) return guide(kind, 'This layer has no marbling bath — start one to drop ink on', false, [{ id: 'start-bath', label: 'Start a bath', tool: 'start_marbling', arguments: {} }]);
        const drops = bath.ops.filter((o) => o.kind === 'drop').length;
        const print: BrushSpecialtyAction = { id: 'print-bath', label: 'Print', tool: 'print_marbling', arguments: {} };
        if (state.brush.marbling?.action === 'drag') {
          if (!drops) return guide(kind, 'The bath is empty — drop some ink first, then drag through it', false, [{ id: 'pick-ink-drop', label: 'Pick up Ink drop', tool: 'set_brush', arguments: { id: 'ink-drop' } }, { id: 'stone-pattern', label: 'Stone pattern', tool: 'apply_marbling_pattern', arguments: { pattern: 'stone' } }]);
          return guide(kind, `Drag through the ink (${drops} drops on the bath)`, true, [print]);
        }
        return guide(kind, drops ? `Drop more ink, or comb it (${drops} drops on the bath)` : 'The bath is ready — drop ink on it', true, [
          { id: 'pick-comb', label: 'Pick up Comb', tool: 'set_brush', arguments: { id: 'marbling-comb' } },
          { id: 'stone-pattern', label: 'Stone pattern', tool: 'apply_marbling_pattern', arguments: { pattern: 'stone' } },
          print,
        ]);
      }
      case 'phosphor': {
        const daylight = daylightOf(state.roomLight, state.uvLight);
        const glowing = glowGain(state.glow.charge, daylight);
        const charge = percent(state.glow.charge);
        if (state.roomLight.level >= 1) {
          return guide(kind, `The room is lit — the paint is charging (charge ${charge}%); turn the light off to see it glow`, false, [{ id: 'lights-off', label: 'Lights off', tool: 'set_room_light', arguments: { level: 0 } }]);
        }
        const actions: BrushSpecialtyAction[] = [
          { id: 'let-time-pass', label: 'Let time pass', tool: 'advance_glow', arguments: { seconds: 30 } },
          { id: 'lights-on', label: 'Lights on', tool: 'set_room_light', arguments: { level: 1 } },
        ];
        const status = glowing < 0.05 ? `The glow has faded (charge ${charge}%) — turn the light on to recharge it` : `In the dark — the paint glows at ${charge}% charge and fades as time passes`;
        return guide(kind, status, glowing >= 0.05, actions);
      }
      case 'iridescence': {
        const flat = state.viewTilt.x === 0 && state.viewTilt.y === 0;
        return flat
          ? guide(kind, 'Tilt the view or move the light to shift interference colours', true, [{ id: 'tilt-view', label: 'Tilt view', tool: 'set_view_tilt', arguments: { x: 0.6, y: -0.4 } }])
          : guide(kind, 'View is tilted — interference colours shift as the angle changes', true, [{ id: 'reset-tilt', label: 'Reset tilt', tool: 'set_view_tilt', arguments: { x: 0, y: 0 } }]);
      }
      case 'glitter': {
        const flat = state.viewTilt.x === 0 && state.viewTilt.y === 0;
        return flat
          ? guide(kind, 'Tilt the view or move the light to make the flakes sparkle', true, [{ id: 'tilt-view', label: 'Tilt view', tool: 'set_view_tilt', arguments: { x: 0.4, y: -0.2 } }])
          : guide(kind, 'View is tilted — different flakes flash as the angle changes', true, [{ id: 'reset-tilt', label: 'Reset tilt', tool: 'set_view_tilt', arguments: { x: 0, y: 0 } }]);
      }
      case 'puff': {
        if (brush.puff!.instant) {
          return guide(kind, 'Auto-puff is on — strokes puff into textured foam as you paint', true, []);
        }
        const { threshold } = brush.puff!;
        const max = state.heat.max;
        const actions: BrushSpecialtyAction[] = [{ id: 'warm-canvas', label: 'Heat the paint', tool: 'paint_heat', arguments: warmCanvasHeat(state.document.canvas) }];
        if (max > 0) actions.push({ id: 'step-heat', label: 'Step heat', tool: 'advance_heat', arguments: { steps: 10 } });
        const status =
          max <= 0
            ? `Canvas is cool — paint, then heat the paint past ${percent(threshold)}% to puff it`
            : max < threshold
              ? `Canvas is warm (max ${percent(max)}%), below the paint's ${percent(threshold)}% puff threshold`
              : `Canvas is hot (max ${percent(max)}%) — heat or step the heat over fresh strokes to puff them`;
        return guide(kind, status, max >= threshold, actions);
      }
      case 'encaustic': {
        const { melt } = brush.encaustic!;
        const max = state.heat.max;
        const actions: BrushSpecialtyAction[] = [{ id: 'warm-canvas', label: 'Melt the wax', tool: 'paint_heat', arguments: warmCanvasHeat(state.document.canvas) }];
        if (max > 0) actions.push({ id: 'step-heat', label: 'Let it flow', tool: 'advance_heat', arguments: { steps: 10 } });
        if (max > 0) actions.push({ id: 'cool-canvas', label: 'Cool it', tool: 'clear_heat', arguments: {} });
        const status =
          max <= 0
            ? `Canvas is cool — paint wax, then heat it past ${percent(melt)}% to melt it`
            : max < melt
              ? `Canvas is warm (max ${percent(max)}%), below the wax's ${percent(melt)}% melt point — it stays set`
              : `Canvas is hot (max ${percent(max)}%) — the wax there is molten: let it flow, or cool it to set it`;
        return guide(kind, status, max >= melt, actions);
      }
      case 'flock': {
        const flat = state.viewTilt.x === 0 && state.viewTilt.y === 0;
        return flat
          ? guide(kind, 'Velvet looks matte face-on — tilt the view or move the light to sweep its sheen across the pile', true, [{ id: 'tilt-view', label: 'Tilt view', tool: 'set_view_tilt', arguments: { x: 0.4, y: -0.2 } }])
          : guide(kind, 'View is tilted — the sheen moves with the angle, light along the pile and darker against it', true, [{ id: 'reset-tilt', label: 'Reset tilt', tool: 'set_view_tilt', arguments: { x: 0, y: 0 } }]);
      }
      case 'ghost': {
        const ghost = brush.ghost!;
        const status = ghost.trigger === 'agent' ? 'Smears existing paint on this layer, then its own pigment fades once an agent claims the stroke' : `Smears existing paint on this layer, then its own pigment fades away over ${ghost.linger}s`;
        return guide(kind, status, true);
      }
      case 'mutation': {
        const agent = options.hasMutationAgent ?? state.hasMutationAgent;
        return agent ? guide(kind, `Agent connected — pauses ${brush.mutation!.settle}s after your stroke so the agent can answer`, true) : guide(kind, 'No mutation agent connected — strokes will stay as ordinary paint', false);
      }
      case 'livePatterns': {
        const pattern = brush.livePatterns!.pattern;
        const word = PATTERN_WORDS[pattern] ?? pattern;
        const active = state.document.activeLayerId;
        const wet = !!active && state.wet.layerIds.includes(active);
        const actions: BrushSpecialtyAction[] = wet ? [{ id: 'seed-pattern', label: 'Seed pattern', tool: 'seed_live_patterns', arguments: { points: [centre], radius: 16, pattern } }] : [];
        const status = state.wet.paused
          ? `Wet time is paused — resume it so ${word} patterns can grow`
          : wet
            ? `${word.charAt(0).toUpperCase()}${word.slice(1)} patterns grow in the wet paint on this layer and freeze as it dries`
            : `Paint a wet wash: ${word} patterns grow while it is wet and freeze as it dries`;
        return guide(kind, status, !state.wet.paused, actions);
      }
    }
  });
}

/** Runs a guide's quick action on the editor, as its agent tool would. Returns what the controller returned. */
export function runBrushSpecialtyAction(controller: PaintEditorController, action: Pick<BrushSpecialtyAction, 'tool' | 'arguments'>): unknown {
  // The arguments are the tool's, as the guides build them.
  const a = action.arguments as never;
  switch (action.tool) {
    case 'set_uv_light':
      return controller.setUvLight(a);
    case 'set_brush':
      return controller.setBrush(a);
    case 'start_marbling':
      return controller.startMarbling(a);
    case 'apply_marbling_pattern':
      return controller.applyMarblingPattern(a as { pattern: 'stone' });
    case 'print_marbling':
      return controller.printMarbling();
    case 'set_room_light':
      return controller.setRoomLight(a);
    case 'advance_glow':
      return controller.advanceGlow((action.arguments as { seconds?: number }).seconds);
    case 'paint_heat':
      return controller.paintHeat(a);
    case 'advance_heat':
      return controller.advanceHeat(a);
    case 'clear_heat':
      return controller.clearHeat();
    case 'add_magnet':
      return controller.addMagnet(a);
    case 'cure_ferrofluid':
      return controller.cureFerrofluid();
    case 'set_view_tilt':
      return controller.setViewTilt(a);
    case 'seed_live_patterns':
      return controller.seedLivePatterns(a);
  }
}
