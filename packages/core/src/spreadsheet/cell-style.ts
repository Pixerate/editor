/**
 * Cell styles (#566): validating style patches, applying them, and writing
 * and reading them as CSS (for rendering and for HTML copy and paste). Pure
 * and DOM-free.
 */
import type { CellBorder, CellBorderSide, CellBorderStyle, CellHorizontalAlign, CellStyle, CellVerticalAlign } from './types';

export const CELL_BORDER_STYLES: readonly CellBorderStyle[] = ['thin', 'medium', 'thick', 'dashed', 'dotted', 'double'];
export const CELL_BORDER_SIDES: readonly CellBorderSide[] = ['top', 'right', 'bottom', 'left'];
export const CELL_HORIZONTAL_ALIGNS: readonly CellHorizontalAlign[] = ['left', 'center', 'right'];
export const CELL_VERTICAL_ALIGNS: readonly CellVerticalAlign[] = ['top', 'middle', 'bottom'];
/** The on/off style flags, which `toggleRangeStyle` flips. */
export const CELL_STYLE_FLAGS = ['bold', 'italic', 'underline', 'strike', 'wrap'] as const;
export type CellStyleFlag = (typeof CELL_STYLE_FLAGS)[number];

/** Which borders `setRangeBorders` draws around and inside a range. */
export const CELL_BORDER_PRESETS = ['all', 'outline', 'inside', 'top', 'bottom', 'left', 'right', 'none'] as const;
export type CellBorderPreset = (typeof CELL_BORDER_PRESETS)[number];

/** A change to a cell style: each field set, or `null` to remove it. Borders are set with `setRangeBorders`. */
export type CellStylePatch = { [K in Exclude<keyof CellStyle, 'borders'>]?: CellStyle[K] | null };

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rgb` / `#rrggbb` as lowercase `#rrggbb`, or null for anything else. */
export function normalizeCellColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!HEX.test(v)) return null;
  const h = v.slice(1).toLowerCase();
  return `#${h.length === 3 ? h.split('').map((c) => c + c).join('') : h}`;
}

/**
 * Checks a style patch: flags are booleans, colours `#rrggbb`, alignments
 * from their lists, `null` removes a field. Returns the patch and a sentence
 * per problem (the patch is only usable when there are none).
 */
export function normalizeCellStylePatch(input: unknown): { patch: CellStylePatch; issues: string[] } {
  const issues: string[] = [];
  const patch: CellStylePatch = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { patch, issues: ['The style must be an object such as { "bold": true, "fill": "#fff2cc" }.'] };
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if ((CELL_STYLE_FLAGS as readonly string[]).includes(key)) {
      if (value === null || typeof value === 'boolean') (patch as Record<string, unknown>)[key] = value;
      else issues.push(`${key} must be true, false or null.`);
    } else if (key === 'color' || key === 'fill') {
      if (value === null) patch[key] = null;
      else {
        const c = normalizeCellColor(value);
        if (c) patch[key] = c;
        else issues.push(`${key} must be a hex colour such as "#1f4e79", or null to remove it; got ${JSON.stringify(value)}.`);
      }
    } else if (key === 'align') {
      if (value === null || (CELL_HORIZONTAL_ALIGNS as readonly unknown[]).includes(value)) patch.align = value as CellHorizontalAlign | null;
      else issues.push(`align must be "left", "center" or "right", or null for the default; got ${JSON.stringify(value)}.`);
    } else if (key === 'valign') {
      if (value === null || (CELL_VERTICAL_ALIGNS as readonly unknown[]).includes(value)) patch.valign = value as CellVerticalAlign | null;
      else issues.push(`valign must be "top", "middle" or "bottom", or null for the default; got ${JSON.stringify(value)}.`);
    } else if (key === 'borders') {
      issues.push('Borders are set with set_range_borders (setRangeBorders), not in a style patch.');
    } else {
      issues.push(`A cell style has no "${key}"; it takes bold, italic, underline, strike, wrap, color, fill, align and valign.`);
    }
  }
  return { patch, issues };
}

/** `style` with `patch` applied (`null` removes a field), or undefined when nothing is left. */
export function applyCellStylePatch(style: CellStyle | undefined, patch: CellStylePatch): CellStyle | undefined {
  const out: Record<string, unknown> = { ...(style ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined || value === false) delete out[key];
    else out[key] = value;
  }
  return isEmptyCellStyle(out as CellStyle) ? undefined : (out as CellStyle);
}

export function isEmptyCellStyle(style: CellStyle | undefined | null): boolean {
  if (!style) return true;
  for (const [key, value] of Object.entries(style)) {
    if (key === 'borders') {
      if (value && Object.keys(value).length) return false;
    } else if (value !== undefined && value !== false) return false;
  }
  return true;
}

/** A deep copy of a style. */
export function cloneCellStyle(style: CellStyle): CellStyle {
  const out: CellStyle = { ...style };
  if (style.borders) {
    out.borders = {};
    for (const side of CELL_BORDER_SIDES) if (style.borders[side]) out.borders[side] = { ...style.borders[side]! };
  }
  return out;
}

/** Checks a border (`{ style, color? }`); returns it normalised or a sentence saying what is wrong. */
export function normalizeCellBorder(input: unknown): CellBorder | string {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'The border must be an object such as { "style": "thin", "color": "#000000" }.';
  const b = input as Record<string, unknown>;
  for (const k of Object.keys(b)) if (k !== 'style' && k !== 'color') return `A border has no "${k}"; it takes style and color.`;
  const style = b.style ?? 'thin';
  if (!(CELL_BORDER_STYLES as readonly unknown[]).includes(style)) return `border style must be one of ${CELL_BORDER_STYLES.map((x) => `"${x}"`).join(', ')}; got ${JSON.stringify(style)}.`;
  if (b.color === undefined || b.color === null) return { style: style as CellBorderStyle };
  const color = normalizeCellColor(b.color);
  if (!color) return `border color must be a hex colour such as "#000000"; got ${JSON.stringify(b.color)}.`;
  return { style: style as CellBorderStyle, color };
}

/** A stored style from untrusted input (a document or a clipboard payload): valid fields kept, the rest dropped. */
export function sanitizeCellStyle(input: unknown): CellStyle | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const { borders, ...rest } = input as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rest)) {
    const { patch, issues } = normalizeCellStylePatch({ [k]: v });
    if (!issues.length) Object.assign(fields, patch);
  }
  let style = applyCellStylePatch(undefined, fields as CellStylePatch);
  if (borders && typeof borders === 'object' && !Array.isArray(borders)) {
    const out: Partial<Record<CellBorderSide, CellBorder>> = {};
    for (const side of CELL_BORDER_SIDES) {
      const b = normalizeCellBorder((borders as Record<string, unknown>)[side]);
      if (typeof b !== 'string') out[side] = b;
    }
    if (Object.keys(out).length) style = { ...(style ?? {}), borders: out };
  }
  return style;
}

const BORDER_CSS: Record<CellBorderStyle, string> = {
  thin: '1px solid',
  medium: '2px solid',
  thick: '3px solid',
  dashed: '1px dashed',
  dotted: '1px dotted',
  double: '3px double'
};

/** The default border colour. */
export const CELL_BORDER_COLOR = '#000000';

/**
 * CSS declarations for a style, as `[property, value]` pairs in kebab case
 * (`font-weight`, `background-color`, `border-top`, ...). Wrapped cells use
 * `white-space: pre-wrap`; others `nowrap`.
 */
export function cellStyleCss(style: CellStyle | undefined): Array<[string, string]> {
  if (!style) return [];
  const css: Array<[string, string]> = [];
  if (style.bold) css.push(['font-weight', '700']);
  if (style.italic) css.push(['font-style', 'italic']);
  const lines = [style.underline ? 'underline' : '', style.strike ? 'line-through' : ''].filter(Boolean);
  if (lines.length) css.push(['text-decoration', lines.join(' ')]);
  if (style.color) css.push(['color', style.color]);
  if (style.fill) css.push(['background-color', style.fill]);
  if (style.align) css.push(['text-align', style.align]);
  if (style.valign) css.push(['vertical-align', style.valign]);
  if (style.wrap) css.push(['white-space', 'pre-wrap']);
  for (const side of CELL_BORDER_SIDES) {
    const b = style.borders?.[side];
    if (b) css.push([`border-${side}`, `${BORDER_CSS[b.style]} ${b.color ?? CELL_BORDER_COLOR}`]);
  }
  return css;
}

/** A style as a CSS declaration list (`font-weight:700;color:#c00000`), for `style` attributes. */
export function cellStyleCssText(style: CellStyle | undefined): string {
  return cellStyleCss(style)
    .map(([p, v]) => `${p}:${v}`)
    .join(';');
}

/** A style as a React-style object (`fontWeight`, `backgroundColor`, ...). */
export function cellStyleCssObject(style: CellStyle | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [p, v] of cellStyleCss(style)) out[p.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  return out;
}

function cssColorToHex(value: string): string | null {
  const v = value.trim().toLowerCase();
  const hex = normalizeCellColor(v);
  if (hex) return hex;
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(v);
  if (rgb) {
    if (rgb[4] !== undefined && parseFloat(rgb[4]) === 0) return null;
    return `#${[rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
  }
  const named: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080' };
  return named[v] ?? null;
}

function cssBorder(value: string): CellBorder | null {
  const v = value.trim().toLowerCase();
  if (!v || v === 'none' || /\b(none|hidden)\b/.test(v) || /^0(px)?\b/.test(v)) return null;
  const width = parseFloat(/([\d.]+)px/.exec(v)?.[1] ?? '1');
  const kind = /\bdouble\b/.test(v) ? 'double' : /\bdashed\b/.test(v) ? 'dashed' : /\bdotted\b/.test(v) ? 'dotted' : width >= 3 ? 'thick' : width >= 2 ? 'medium' : 'thin';
  const colorText = v.replace(/[\d.]+(px|pt)/g, '').replace(/\b(solid|double|dashed|dotted|thin|medium|thick)\b/g, '').trim();
  const color = colorText ? cssColorToHex(colorText) : null;
  return color && color !== CELL_BORDER_COLOR ? { style: kind, color } : { style: kind };
}

/**
 * The cell style in a CSS declaration list and the emphasis tags around a
 * cell's text, as other spreadsheets and documents write them in copied
 * HTML. Returns undefined when there is none.
 */
export function parseCellStyleCss(cssText: string, inner = ''): CellStyle | undefined {
  const style: CellStyle = {};
  for (const decl of cssText.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const value = decl.slice(i + 1).trim().replace(/\s*!important$/i, '');
    const lower = value.toLowerCase();
    switch (prop) {
      case 'font-weight':
        if (lower === 'bold' || lower === 'bolder' || parseInt(lower, 10) >= 600) style.bold = true;
        break;
      case 'font-style':
        if (lower === 'italic' || lower === 'oblique') style.italic = true;
        break;
      case 'text-decoration':
      case 'text-decoration-line':
        if (lower.includes('underline')) style.underline = true;
        if (lower.includes('line-through')) style.strike = true;
        break;
      case 'color': {
        const c = cssColorToHex(value);
        if (c && c !== '#000000') style.color = c;
        break;
      }
      case 'background':
      case 'background-color': {
        const c = cssColorToHex(value);
        if (c && c !== '#ffffff') style.fill = c;
        break;
      }
      case 'text-align':
        if (lower === 'center' || lower === 'right' || lower === 'left') style.align = lower;
        break;
      case 'vertical-align':
        if (lower === 'top' || lower === 'bottom') style.valign = lower;
        else if (lower === 'middle') style.valign = 'middle';
        break;
      case 'white-space':
        if (lower === 'pre-wrap' || lower === 'normal' || lower === 'pre-line') style.wrap = true;
        break;
      case 'border': {
        const b = cssBorder(value);
        if (b) style.borders = { top: b, right: { ...b }, bottom: { ...b }, left: { ...b } };
        break;
      }
      case 'border-top':
      case 'border-right':
      case 'border-bottom':
      case 'border-left': {
        const b = cssBorder(value);
        const side = prop.slice(7) as CellBorderSide;
        if (b) (style.borders ??= {})[side] = b;
        else if (style.borders) delete style.borders[side];
        break;
      }
    }
  }
  if (/<(b|strong)[\s>]/i.test(inner)) style.bold = true;
  if (/<(i|em)[\s>]/i.test(inner)) style.italic = true;
  if (/<u[\s>]/i.test(inner)) style.underline = true;
  if (/<(s|strike|del)[\s>]/i.test(inner)) style.strike = true;
  if (style.borders && !Object.keys(style.borders).length) delete style.borders;
  return isEmptyCellStyle(style) ? undefined : style;
}
