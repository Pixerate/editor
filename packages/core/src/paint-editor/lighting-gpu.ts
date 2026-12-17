/**
 * Real-time WebGL2 GPU lighting pass for thick & sculptural paint in TypeScript (`ThickLightingWebGL`):
 * uploads the layer's base colour, height, material and sculpt maps once, then relights at interactive
 * frame rates when the movable point light, directional light or emissive-paint emitters change by
 * updating only uniforms.
 *
 * The CPU `lightTile` pass in `thick.ts` remains the deterministic authority for document saves,
 * exports, replays and conformance. Without WebGL2 (Node, jsdom, workers without OffscreenCanvas),
 * `support()` returns `{ available: false, reason }` and `render()` returns `null`.
 */

import { SRGB_TO_LINEAR } from '../paint/wet/film';
import { parseHexColor } from './color';
import { MAX_LIGHT_EMITTERS, type LightEmitter } from './light';
import {
  DEFAULT_VIEW_TILT,
  SCULPT_LIGHT_REACH,
  type PaintLighting,
  type PaintViewTilt,
} from './thick';

export interface ThickLightingGpuSupport {
  available: boolean;
  reason?: string;
}

export interface ThickLightingWebGLOptions {
  /** Custom WebGL2 context factory (defaults to runtime `OffscreenCanvas` or canvas lookup). */
  context?: () => WebGL2RenderingContext | null;
}

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: true,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
};

/** Finds a WebGL2 context at runtime without top-level DOM imports; returns `null` in Node/jsdom. */
export function defaultLightingWebGLContext(): WebGL2RenderingContext | null {
  const g = globalThis as {
    OffscreenCanvas?: new (w: number, h: number) => OffscreenCanvas;
    document?: { createElement(tag: string): { getContext(id: string, attrs?: unknown): unknown } };
    navigator?: { userAgent?: string };
  };
  if (g.navigator && /jsdom/i.test(g.navigator.userAgent ?? '')) return null;
  try {
    if (typeof g.OffscreenCanvas === 'function') {
      const gl = new g.OffscreenCanvas(1, 1).getContext('webgl2', CONTEXT_ATTRIBUTES) as WebGL2RenderingContext | null;
      if (gl) return gl;
    }
    if (g.document && typeof g.document.createElement === 'function') {
      const canvas = g.document.createElement('canvas');
      return (canvas.getContext?.('webgl2', CONTEXT_ATTRIBUTES) ?? null) as WebGL2RenderingContext | null;
    }
  } catch {
    return null;
  }
  return null;
}

export const THICK_LIGHTING_VERTEX_SHADER = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

export const THICK_LIGHTING_FRAGMENT_SHADER = `#version 300 es
precision highp float;

out vec4 fragColor;

uniform sampler2D uColorTex;
uniform sampler2D uHeightTex;
uniform sampler2D uMaterialTex;
uniform sampler2D uSculptTex;

uniform vec2 uSize;
uniform vec2 uOrigin;
uniform int uFlipY;
uniform int uHasMaterial;
uniform int uHasSculpt;

uniform vec3 uDirLight;
uniform vec3 uViewVec;
uniform float uRelief;
uniform float uDirScale;

uniform int uHasPoint;
uniform vec3 uPointPos;
uniform vec3 uPointColor;
uniform vec2 uPointParams; // x: intensity, y: radius

uniform int uEmitterCount;
uniform vec4 uEmitPos[16]; // xyz, radius
uniform vec4 uEmitCol[16]; // linear rgb, intensity

const float RELIEF_PX = 7.0;
const float AMBIENT = 0.38;
const float SCULPT_H_SCALE = 2.4 / 255.0;
const float SCULPT_BASE_RELIEF_PX = 22.0;

vec3 srgbToLin(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

float srgbToLin1(float c) {
  return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}

vec3 linToSrgb(vec3 c) {
  vec3 cl = clamp(c, 0.0, 1.0);
  return mix(cl * 12.92, 1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, cl));
}

float readH(ivec2 p) {
  ivec2 cp = clamp(p, ivec2(0), ivec2(int(uSize.x) - 1, int(uSize.y) - 1));
  return texelFetch(uHeightTex, cp, 0).r * 255.0;
}

float readS(ivec2 p) {
  if (uHasSculpt == 0) return 0.0;
  ivec2 cp = clamp(p, ivec2(0), ivec2(int(uSize.x) - 1, int(uSize.y) - 1));
  return texelFetch(uSculptTex, cp, 0).r;
}

float sampleBilinearH(vec2 f) {
  vec2 fl = floor(f);
  vec2 fr = f - fl;
  ivec2 p0 = ivec2(fl);
  float h00 = readH(p0);
  float h10 = readH(p0 + ivec2(1, 0));
  float h01 = readH(p0 + ivec2(0, 1));
  float h11 = readH(p0 + ivec2(1, 1));
  return mix(mix(h00, h10, fr.x), mix(h01, h11, fr.x), fr.y);
}

void main() {
  int x = int(gl_FragCoord.x);
  int y = uFlipY != 0 ? (int(uSize.y) - 1 - int(gl_FragCoord.y)) : int(gl_FragCoord.y);
  ivec2 coord = ivec2(x, y);
  vec2 fCoord = vec2(float(x), float(y));
  vec2 wxwy = fCoord + uOrigin + vec2(0.5);

  vec4 col = texelFetch(uColorTex, coord, 0);
  float h = uRelief > 0.0 ? readH(coord) : 0.0;
  float h0Val = h * SCULPT_H_SCALE;
  float sc = uHasSculpt != 0 ? readS(coord) : 0.0;
  float sculptReliefPx = SCULPT_BASE_RELIEF_PX * uRelief;
  float sculptFlatDiffuse = 0.35 + 0.65 * max(0.25, uDirLight.z);
  float flatDiffuse = AMBIENT + (1.0 - AMBIENT) * uDirLight.z;
  float k = (RELIEF_PX / 255.0) * uRelief * 2.0;

  float hLen = max(1e-6, length(uDirLight.xy));
  vec2 rDir = uDirLight.xy / hLen;
  float raySlope = uDirLight.z / hLen;
  float maxBlock = 0.0;
  if (uHasSculpt != 0 && uRelief > 0.0) {
    for (int d = 1; d <= 26; d++) {
      float df = float(d);
      vec2 sp = fCoord + rDir * df;
      float sh = sampleBilinearH(sp);
      if (!(sh > 0.0)) continue;
      float ss = readS(ivec2(round(sp.x), round(sp.y)));
      if (!(ss > 0.0)) continue;
      float rayH = h0Val + (df / sculptReliefPx) * raySlope;
      float diffH = sh * SCULPT_H_SCALE - rayH;
      if (diffH > 0.0) {
        float soft = 1.0 - (df / 26.0) * 0.45;
        float occ = min(1.0, diffH * 3.4 * soft) * ss;
        maxBlock = max(maxBlock, occ);
        if (maxBlock >= 0.96) break;
      }
    }
  }

  float shadowAlpha = maxBlock > 0.0 ? min(0.62, maxBlock * 0.56) * uDirScale : 0.0;
  float gx = uRelief > 0.0 ? (readH(coord + ivec2(1, 0)) - readH(coord - ivec2(1, 0))) * 0.5 : 0.0;
  float gy = uRelief > 0.0 ? (readH(coord + ivec2(0, 1)) - readH(coord - ivec2(0, 1))) * 0.5 : 0.0;
  bool hasSlope = uRelief > 0.0 && (h != 0.0 || gx != 0.0 || gy != 0.0);

  vec3 N = vec3(0.0, 0.0, 1.0);
  float gloss = 0.3;
  float metal = 0.0;
  // Like the CPU pass: material gloss and metal only where there is relief to catch the light.
  if (uHasMaterial != 0 && (hasSlope || sc > 0.0)) {
    vec4 mat = texelFetch(uMaterialTex, coord, 0);
    gloss = mat.r;
    metal = mat.g;
  }
  float ao = 1.0;
  float curvature = 0.0;
  float shade = 1.0;
  float spec = 0.0;

  if (col.a > 0.0 && (hasSlope || (uRelief > 0.0 && sc > 0.0))) {
    if (hasSlope) {
      N = normalize(vec3(-gx * k, -gy * k, 1.0));
    }
    if (sc > 0.0) {
      float gx5 =
        (readH(coord + ivec2(1, 0)) - readH(coord - ivec2(1, 0))) * 0.28 +
        (readH(coord + ivec2(2, 0)) - readH(coord - ivec2(2, 0))) * 0.11 +
        (readH(coord + ivec2(1, -1)) - readH(coord - ivec2(1, -1)) + readH(coord + ivec2(1, 1)) - readH(coord - ivec2(1, 1))) * 0.14;
      float gy5 =
        (readH(coord + ivec2(0, 1)) - readH(coord - ivec2(0, 1))) * 0.28 +
        (readH(coord + ivec2(0, 2)) - readH(coord - ivec2(0, 2))) * 0.11 +
        (readH(coord + ivec2(-1, 1)) - readH(coord + ivec2(-1, -1)) + readH(coord + ivec2(1, 1)) - readH(coord + ivec2(1, -1))) * 0.14;
      float ks = SCULPT_H_SCALE * sculptReliefPx;
      vec3 sN = normalize(vec3(-gx5 * ks, -gy5 * ks, 1.0));
      N = sc >= 0.999 ? sN : normalize(mix(N, sN, sc));

      float ringNear = 0.0;
      float ringFar = 0.0;
      for (int a = 0; a < 8; a++) {
        float ang = float(a) * 0.78539816339;
        vec2 dir = vec2(cos(ang), sin(ang));
        ringNear += readH(coord + ivec2(round(dir.x * 3.0), round(dir.y * 3.0)));
        ringFar += readH(coord + ivec2(round(dir.x * 8.0), round(dir.y * 8.0)));
      }
      float ringNearVal = ringNear * 0.125 * SCULPT_H_SCALE;
      float ringFarVal = ringFar * 0.125 * SCULPT_H_SCALE;
      float valley = max(0.0, (ringNearVal - h0Val) * 0.72 + (ringFarVal - h0Val) * 0.52);
      ao = 1.0 - sc * min(0.62, valley * 0.75);
      curvature = max(0.0, h0Val - ringNearVal);
    }

    float dotNL = dot(N, uDirLight);
    float diffuse = max(0.0, dotNL);
    float classicShade = (AMBIENT + (1.0 - AMBIENT) * diffuse) / flatDiffuse;
    vec3 H = normalize(uDirLight + uViewVec);
    float shininess = 6.0 + 90.0 * gloss;
    float nh = max(0.0, dot(N, H));
    float classicSpec = max(0.0, pow(nh, shininess) - pow(H.z, shininess)) * (0.25 + 0.75 * gloss) * uRelief;
    if (sc > 0.0) {
      float shadow = 1.0 - 0.62 * maxBlock;
      float wrap = max(0.0, (dotNL + 0.38) / 1.38);
      float shadeS = (0.35 * ao + 0.65 * (diffuse * 0.72 + wrap * 0.28) * shadow * (0.72 + 0.28 * ao)) / sculptFlatDiffuse;
      float specBroad = max(0.0, pow(nh, 12.0 + 28.0 * gloss) - pow(H.z, 12.0 + 28.0 * gloss)) * 0.24 * gloss;
      float specWet = max(0.0, pow(nh, 100.0 + 185.0 * gloss) - pow(H.z, 100.0 + 185.0 * gloss)) * (0.95 + 2.55 * min(0.95, curvature * 1.9)) * gloss;
      float specS = (specBroad + specWet) * (0.2 + 0.8 * shadow) * uRelief;
      shade = mix(classicShade, shadeS, sc);
      spec = mix(classicSpec, specS, sc);
    } else {
      shade = classicShade * (1.0 - 0.62 * maxBlock);
      spec = classicSpec * (1.0 - 0.62 * maxBlock);
    }
  } else if (maxBlock > 0.0) {
    shade = 1.0 - 0.62 * maxBlock;
  }

  vec3 localDiff = vec3(0.0);
  vec3 localSpec = vec3(0.0);
  float localShadowAlpha = 0.0;
  bool isOpaque = col.a > 0.0;
  bool hasLocal = uHasPoint != 0 || uEmitterCount > 0;

  if (hasLocal) {
    float localHScale = (sc > 0.0 || uHasSculpt != 0) ? SCULPT_H_SCALE : (RELIEF_PX / 255.0) * uRelief * 0.55;
    float localReliefPx = (sc > 0.0 || uHasSculpt != 0) ? sculptReliefPx : max(4.0, RELIEF_PX * uRelief);
    float h0Local = h * localHScale;
    float shininessL = 6.0 + 90.0 * gloss;
    int totalLights = (uHasPoint != 0 ? 1 : 0) + min(16, uEmitterCount);

    for (int li = 0; li < 17; li++) {
      if (li >= totalLights) break;
      vec3 lPos;
      float lRad;
      vec3 lCol;
      float lInt;
      if (uHasPoint != 0 && li == 0) {
        lPos = uPointPos;
        lRad = uPointParams.y;
        lCol = uPointColor;
        lInt = uPointParams.x;
      } else {
        int ei = uHasPoint != 0 ? li - 1 : li;
        lPos = uEmitPos[ei].xyz;
        lRad = uEmitPos[ei].w;
        lCol = uEmitCol[ei].rgb;
        lInt = uEmitCol[ei].w;
      }
      vec3 dlt = vec3(lPos.xy - wxwy, lPos.z);
      float xyDist = length(dlt.xy);
      float dLen = length(dlt);
      float atten = lInt / (1.0 + (dLen * dLen) / (lRad * lRad));
      if (atten < 0.008) continue;
      vec3 L = dlt / max(1.0, dLen);
      float blockL = 0.0;
      if (uRelief > 0.0 && xyDist >= 2.0) {
        vec2 dir2 = dlt.xy / xyDist;
        float raySlopeL = L.z / max(0.2, length(L.xy));
        int maxStepsL = min(uHasSculpt != 0 ? 24 : 18, int(floor(xyDist * 0.5)));
        for (int step = 1; step <= 24; step++) {
          if (step > maxStepsL) break;
          float dist = float(step) * 2.0;
          float sh = sampleBilinearH(fCoord + dir2 * dist);
          if (!(sh > 0.0)) continue;
          float rayH = h0Local + (dist / localReliefPx) * raySlopeL;
          float diffH = sh * localHScale - rayH;
          if (diffH > 0.0) {
            float occ = min(1.0, diffH * 3.2 * (1.0 - (float(step) / float(maxStepsL + 2)) * 0.45));
            blockL = max(blockL, occ);
            if (blockL >= 0.96) break;
          }
        }
      }
      if (!isOpaque) {
        if (blockL > 0.0) localShadowAlpha = max(localShadowAlpha, blockL * min(1.0, atten) * 0.52);
        continue;
      }
      float dotNLL = dot(N, L);
      float ndl = max(0.0, dotNLL);
      float wrapL = max(0.0, (dotNLL + 0.35) / 1.35);
      float diffL = (0.14 + 0.86 * (ndl * 0.78 + wrapL * 0.22)) * (1.0 - blockL * 0.82) * ao;
      vec3 HL = normalize(L + uViewVec);
      float nhL = max(0.0, dot(N, HL));
      float specL = (hasSlope || (uRelief > 0.0 && sc > 0.0))
        ? (pow(nhL, max(16.0, shininessL)) * 0.55 + pow(nhL, 16.0) * 0.14) * (0.25 + 0.75 * gloss) * uRelief * (1.0 - blockL * 0.88)
        : 0.0;
      localDiff += diffL * lCol * atten;
      localSpec += specL * lCol * atten;
    }
  }

  if (!isOpaque) {
    float combShadow = max(shadowAlpha, localShadowAlpha);
    if (combShadow > 0.0) {
      fragColor = vec4(vec3(18.0, 22.0, 32.0) / 255.0, min(0.66, combShadow));
    } else {
      fragColor = vec4(0.0);
    }
    return;
  }

  float coolShadow = maxBlock > 0.0 ? 0.62 * maxBlock * 0.035 * (sc > 0.0 ? sc : 1.0) : 0.0;
  vec3 aLin = vec3(srgbToLin1(col.r), srgbToLin1(col.g), srgbToLin1(col.b));
  vec3 effShade = vec3(shade, shade, shade + coolShadow);
  vec3 specTint = vec3(metal) * aLin + vec3(1.0 - metal);
  vec3 v;
  if (hasSlope || (uRelief > 0.0 && sc > 0.0)) {
    v = aLin * effShade * (1.0 - 0.35 * metal) + spec * specTint * (1.0 + metal);
  } else {
    v = maxBlock > 0.0 ? aLin * effShade : aLin;
  }
  if (hasLocal) {
    v = v * uDirScale + aLin * localDiff * (1.0 - 0.35 * metal) + localSpec * specTint * (1.0 + metal);
  }

  vec3 srgbOut = linToSrgb(v);
  if (shadowAlpha > 0.0 && col.a < 1.0) {
    float combA = col.a + shadowAlpha * (1.0 - col.a);
    float wPaint = combA > 0.0 ? col.a / combA : 1.0;
    vec3 scRgb = vec3(18.0, 22.0, 32.0) / 255.0;
    fragColor = vec4(mix(scRgb, srgbOut, wPaint), combA);
  } else {
    fragColor = vec4(srgbOut, col.a);
  }
}`;

interface ProgramHandles {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject | null;
  vbo: WebGLBuffer | null;
  uColorTex: WebGLUniformLocation | null;
  uHeightTex: WebGLUniformLocation | null;
  uMaterialTex: WebGLUniformLocation | null;
  uSculptTex: WebGLUniformLocation | null;
  uSize: WebGLUniformLocation | null;
  uOrigin: WebGLUniformLocation | null;
  uFlipY: WebGLUniformLocation | null;
  uHasMaterial: WebGLUniformLocation | null;
  uHasSculpt: WebGLUniformLocation | null;
  uDirLight: WebGLUniformLocation | null;
  uViewVec: WebGLUniformLocation | null;
  uRelief: WebGLUniformLocation | null;
  uDirScale: WebGLUniformLocation | null;
  uHasPoint: WebGLUniformLocation | null;
  uPointPos: WebGLUniformLocation | null;
  uPointColor: WebGLUniformLocation | null;
  uPointParams: WebGLUniformLocation | null;
  uEmitterCount: WebGLUniformLocation | null;
  uEmitPos: WebGLUniformLocation | null;
  uEmitCol: WebGLUniformLocation | null;
}

interface LayerGpuSlot {
  width: number;
  height: number;
  colorTex: WebGLTexture;
  heightTex: WebGLTexture;
  materialTex: WebGLTexture;
  sculptTex: WebGLTexture;
  fbo: WebGLFramebuffer;
  rbo: WebGLRenderbuffer;
  hasMaterial: boolean;
  hasSculpt: boolean;
  surfaceKey: string;
}

/**
 * Real-time WebGL2 relighting renderer for thick & sculptural paint layers. Textures stay resident
 * on the GPU across interactive drags so only uniform values are uploaded per frame.
 */
/**
 * Pixels the resident layer textures may cover across every editor sharing an engine: about
 * 1.2 GB of textures and render targets at 24 bytes a pixel. A layer that would go past it is lit
 * on the CPU instead, so many large layers never exhaust GPU memory.
 */
export const GPU_LIGHTING_PIXEL_BUDGET = 48 * 1024 * 1024;

/** A local rectangle of a resident layer (texture pixels, top-left origin). */
export interface GpuLayerRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export class ThickLightingWebGL {
  private static sharedInstance: ThickLightingWebGL | null = null;

  static shared(): ThickLightingWebGL {
    return (ThickLightingWebGL.sharedInstance ??= new ThickLightingWebGL());
  }

  static readonly lightReach = SCULPT_LIGHT_REACH;

  framesRendered = 0;
  private readonly makeContext: () => WebGL2RenderingContext | null;
  private gl: WebGL2RenderingContext | null = null;
  private tried = false;
  /** After a context loss, when to try a new context (ms since epoch), so a lost GPU is not retried every frame. */
  private retryAfter = 0;
  private why: string | null = null;
  private handles: ProgramHandles | null = null;
  private colorTex: WebGLTexture | null = null;
  private heightTex: WebGLTexture | null = null;
  private materialTex: WebGLTexture | null = null;
  private sculptTex: WebGLTexture | null = null;
  private fbo: WebGLFramebuffer | null = null;
  private rbo: WebGLRenderbuffer | null = null;
  private width = 0;
  private height = 0;
  private lastColor: Uint8ClampedArray | null = null;
  private lastHeight: Uint8ClampedArray | null = null;
  private lastMaterial: Uint8ClampedArray | null = null;
  private lastSculpt: Uint8ClampedArray | null = null;
  private hasMaterial = false;
  private hasSculpt = false;
  private readonly layerSlots = new Map<string, LayerGpuSlot>();
  private slotPixels = 0;
  /** Why the last `uploadLayer` refused, or null. */
  uploadRefusal: string | null = null;
  private disposed = false;

  constructor(options: ThickLightingWebGLOptions = {}) {
    this.makeContext = options.context ?? defaultLightingWebGLContext;
  }

  support(): ThickLightingGpuSupport {
    const gl = this.ensureContext();
    if (!gl) return { available: false, reason: this.why ?? 'WebGL2 unavailable' };
    if (!this.ensureProgram(gl)) return { available: false, reason: this.why ?? 'shader compile failed' };
    return { available: true };
  }

  private ensureContext(): WebGL2RenderingContext | null {
    if (this.disposed) return null;
    if (this.gl && this.gl.isContextLost()) this.lost();
    if (this.gl || this.tried || Date.now() < this.retryAfter) return this.gl;
    this.tried = true;
    try {
      this.gl = this.makeContext();
    } catch (err) {
      this.why = `WebGL2 context creation failed (${err instanceof Error ? err.message : String(err)})`;
      return null;
    }
    if (!this.gl) {
      this.why = 'This environment has no WebGL2 context.';
      return null;
    }
    return this.gl;
  }

  private lost(): void {
    this.gl = null;
    this.handles = null;
    this.colorTex = null;
    this.heightTex = null;
    this.materialTex = null;
    this.sculptTex = null;
    this.fbo = null;
    this.rbo = null;
    this.lastColor = null;
    this.lastHeight = null;
    this.lastMaterial = null;
    this.lastSculpt = null;
    this.width = 0;
    this.height = 0;
    this.layerSlots.clear();
    this.slotPixels = 0;
    this.tried = false;
    this.retryAfter = Date.now() + 2000;
    this.why = 'WebGL2 context was lost.';
  }

  private ensureProgram(gl: WebGL2RenderingContext): ProgramHandles | null {
    if (this.handles) return this.handles;
    const compile = (type: number, source: string): WebGLShader | null => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        this.why = gl.getShaderInfoLog(sh) || 'WebGL2 shader compile failed';
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, THICK_LIGHTING_VERTEX_SHADER);
    const fs = vs ? compile(gl.FRAGMENT_SHADER, THICK_LIGHTING_FRAGMENT_SHADER) : null;
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      return null;
    }
    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      this.why = gl.getProgramInfoLog(program) || 'WebGL2 program link failed';
      gl.deleteProgram(program);
      return null;
    }
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (vao) gl.bindVertexArray(vao);
    if (vbo) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(program, 'aPos');
      if (aPos >= 0) {
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      }
    }
    this.handles = {
      program,
      vao,
      vbo,
      uColorTex: gl.getUniformLocation(program, 'uColorTex'),
      uHeightTex: gl.getUniformLocation(program, 'uHeightTex'),
      uMaterialTex: gl.getUniformLocation(program, 'uMaterialTex'),
      uSculptTex: gl.getUniformLocation(program, 'uSculptTex'),
      uSize: gl.getUniformLocation(program, 'uSize'),
      uOrigin: gl.getUniformLocation(program, 'uOrigin'),
      uFlipY: gl.getUniformLocation(program, 'uFlipY'),
      uHasMaterial: gl.getUniformLocation(program, 'uHasMaterial'),
      uHasSculpt: gl.getUniformLocation(program, 'uHasSculpt'),
      uDirLight: gl.getUniformLocation(program, 'uDirLight'),
      uViewVec: gl.getUniformLocation(program, 'uViewVec'),
      uRelief: gl.getUniformLocation(program, 'uRelief'),
      uDirScale: gl.getUniformLocation(program, 'uDirScale'),
      uHasPoint: gl.getUniformLocation(program, 'uHasPoint'),
      uPointPos: gl.getUniformLocation(program, 'uPointPos'),
      uPointColor: gl.getUniformLocation(program, 'uPointColor'),
      uPointParams: gl.getUniformLocation(program, 'uPointParams'),
      uEmitterCount: gl.getUniformLocation(program, 'uEmitterCount'),
      uEmitPos: gl.getUniformLocation(program, 'uEmitPos'),
      uEmitCol: gl.getUniformLocation(program, 'uEmitCol'),
    };
    return this.handles;
  }

  private createNearestTexture(gl: WebGL2RenderingContext): WebGLTexture | null {
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private uploadTexture(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture,
    channels: 1 | 4,
    width: number,
    height: number,
    bytes: Uint8ClampedArray,
  ): void {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (channels === 1) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
  }

  /**
   * Uploads layer surfaces once for interactive relighting. Unchanged buffer references are skipped.
   */
  upload(
    width: number,
    height: number,
    color: Uint8ClampedArray,
    heightMap: Uint8ClampedArray,
    material: Uint8ClampedArray | null = null,
    sculpt: Uint8ClampedArray | null = null,
  ): boolean {
    if (!(width > 0 && height > 0)) return false;
    const gl = this.ensureContext();
    if (!gl || !this.ensureProgram(gl)) return false;

    const resized = this.width !== width || this.height !== height;
    this.width = width;
    this.height = height;
    this.colorTex ??= this.createNearestTexture(gl);
    this.heightTex ??= this.createNearestTexture(gl);
    this.materialTex ??= this.createNearestTexture(gl);
    this.sculptTex ??= this.createNearestTexture(gl);
    if (!this.colorTex || !this.heightTex || !this.materialTex || !this.sculptTex) return false;

    if (resized || this.lastColor !== color) {
      this.uploadTexture(gl, this.colorTex, 4, width, height, color);
      this.lastColor = color;
    }
    if (resized || this.lastHeight !== heightMap) {
      this.uploadTexture(gl, this.heightTex, 1, width, height, heightMap);
      this.lastHeight = heightMap;
    }
    if (material) {
      if (resized || this.lastMaterial !== material) {
        this.uploadTexture(gl, this.materialTex, 4, width, height, material);
        this.lastMaterial = material;
      }
      this.hasMaterial = true;
    } else {
      this.hasMaterial = false;
      this.lastMaterial = null;
    }
    if (sculpt) {
      if (resized || this.lastSculpt !== sculpt) {
        this.uploadTexture(gl, this.sculptTex, 1, width, height, sculpt);
        this.lastSculpt = sculpt;
      }
      this.hasSculpt = true;
    } else {
      this.hasSculpt = false;
      this.lastSculpt = null;
    }

    if (resized || !this.fbo || !this.rbo) {
      this.fbo ??= gl.createFramebuffer();
      this.rbo ??= gl.createRenderbuffer();
      if (!this.fbo || !this.rbo) return false;
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.rbo);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.rbo);
    }
    return true;
  }

  hasLayer(layerId: string, surfaceKey: string): boolean {
    if (!this.gl || this.gl.isContextLost() || !this.handles) return false;
    return this.layerSlots.get(layerId)?.surfaceKey === surfaceKey;
  }

  uploadLayer(
    layerId: string,
    surfaceKey: string,
    width: number,
    height: number,
    color: Uint8ClampedArray,
    heightMap: Uint8ClampedArray,
    material: Uint8ClampedArray | null = null,
    sculpt: Uint8ClampedArray | null = null,
  ): boolean {
    if (!(width > 0 && height > 0)) return false;
    const gl = this.ensureContext();
    if (!gl || !this.ensureProgram(gl)) return false;
    let slot = this.layerSlots.get(layerId);
    const resized = !slot || slot.width !== width || slot.height !== height;
    this.uploadRefusal = null;
    if (resized) {
      const nextPixels = this.slotPixels - (slot ? slot.width * slot.height : 0) + width * height;
      if (nextPixels > GPU_LIGHTING_PIXEL_BUDGET) {
        this.uploadRefusal = `GPU lighting memory budget reached (${GPU_LIGHTING_PIXEL_BUDGET} px of resident layers)`;
        if (slot) this.dropLayer(layerId);
        return false;
      }
      this.slotPixels = nextPixels;
    }
    if (resized || slot?.surfaceKey !== surfaceKey) {
      if (!slot) {
        const colorTex = this.createNearestTexture(gl);
        const heightTex = this.createNearestTexture(gl);
        const materialTex = this.createNearestTexture(gl);
        const sculptTex = this.createNearestTexture(gl);
        const fbo = gl.createFramebuffer();
        const rbo = gl.createRenderbuffer();
        if (!colorTex || !heightTex || !materialTex || !sculptTex || !fbo || !rbo) return false;
        slot = { width, height, colorTex, heightTex, materialTex, sculptTex, fbo, rbo, hasMaterial: false, hasSculpt: false, surfaceKey: '' };
        this.layerSlots.set(layerId, slot);
      }
      if (resized) {
        slot.width = width;
        slot.height = height;
        gl.bindRenderbuffer(gl.RENDERBUFFER, slot.rbo);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, slot.fbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, slot.rbo);
      }
      this.uploadTexture(gl, slot.colorTex, 4, width, height, color);
      this.uploadTexture(gl, slot.heightTex, 1, width, height, heightMap);
      slot.hasMaterial = Boolean(material);
      if (material) {
        this.uploadTexture(gl, slot.materialTex, 4, width, height, material);
      } else {
        this.uploadTexture(gl, slot.materialTex, 4, 1, 1, new Uint8ClampedArray(4));
      }
      slot.hasSculpt = Boolean(sculpt);
      if (sculpt) {
        this.uploadTexture(gl, slot.sculptTex, 1, width, height, sculpt);
      } else {
        this.uploadTexture(gl, slot.sculptTex, 1, 1, 1, new Uint8ClampedArray(1));
      }
      slot.surfaceKey = surfaceKey;
    }
    return true;
  }

  dropLayer(layerId: string): void {
    const slot = this.layerSlots.get(layerId);
    if (!slot) return;
    this.layerSlots.delete(layerId);
    this.slotPixels -= slot.width * slot.height;
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      gl.deleteTexture(slot.colorTex);
      gl.deleteTexture(slot.heightTex);
      gl.deleteTexture(slot.materialTex);
      gl.deleteTexture(slot.sculptTex);
      gl.deleteFramebuffer(slot.fbo);
      gl.deleteRenderbuffer(slot.rbo);
    }
  }

  /** Resident slot keys that start with `prefix` (one editor's layers). */
  layerKeys(prefix: string): string[] {
    return [...this.layerSlots.keys()].filter((k) => k.startsWith(prefix));
  }

  /** Frees every resident slot whose key starts with `prefix` (an editor going away). */
  dropLayers(prefix: string): void {
    for (const key of this.layerKeys(prefix)) this.dropLayer(key);
  }

  /**
   * Replaces `region` of a resident layer's textures and gives it `surfaceKey`; false (nothing
   * changed) when the layer is not resident at that size or gains or loses material or sculpt.
   * `color` and `material` are RGBA, `heightMap` and `sculpt` one byte, all `region`-sized.
   */
  updateLayerRegion(
    layerId: string,
    surfaceKey: string,
    region: GpuLayerRegion,
    color: Uint8ClampedArray,
    heightMap: Uint8ClampedArray,
    material: Uint8ClampedArray | null = null,
    sculpt: Uint8ClampedArray | null = null,
  ): boolean {
    const gl = this.gl;
    const slot = this.layerSlots.get(layerId);
    if (!gl || gl.isContextLost() || !this.handles || !slot) return false;
    if (slot.hasMaterial !== Boolean(material) || slot.hasSculpt !== Boolean(sculpt)) return false;
    if (region.width <= 0 || region.height <= 0 || region.x < 0 || region.y < 0 || region.x + region.width > slot.width || region.y + region.height > slot.height) return false;
    const put = (tex: WebGLTexture, channels: 1 | 4, bytes: Uint8ClampedArray) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, region.x, region.y, region.width, region.height, channels === 1 ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data);
    };
    put(slot.colorTex, 4, color);
    put(slot.heightTex, 1, heightMap);
    if (material) put(slot.materialTex, 4, material);
    if (sculpt) put(slot.sculptTex, 1, sculpt);
    slot.surfaceKey = surfaceKey;
    return true;
  }

  renderLayer(
    layerId: string,
    origin: { x: number; y: number },
    lighting: PaintLighting,
    emitters: readonly LightEmitter[] = [],
    viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT,
    region: GpuLayerRegion | null = null,
  ): Uint8ClampedArray | null {
    const gl = this.gl;
    const h = this.handles;
    const slot = this.layerSlots.get(layerId);
    if (!gl || !h || !slot || !(slot.width > 0 && slot.height > 0) || gl.isContextLost()) return null;
    // A region lights and reads back only that part (a stroke's dirty rect), not the whole layer.
    const r = region ?? { x: 0, y: 0, width: slot.width, height: slot.height };
    gl.bindFramebuffer(gl.FRAMEBUFFER, slot.fbo);
    if (region) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(r.x, r.y, r.width, r.height);
    }
    this.drawPass(gl, h, lighting, emitters, viewTilt, false, slot.width, slot.height, slot.colorTex, slot.heightTex, slot.materialTex, slot.sculptTex, slot.hasMaterial, slot.hasSculpt, origin);
    if (region) gl.disable(gl.SCISSOR_TEST);
    const out = new Uint8ClampedArray(r.width * r.height * 4);
    gl.readPixels(r.x, r.y, r.width, r.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.buffer));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  private drawPass(
    gl: WebGL2RenderingContext,
    h: ProgramHandles,
    lighting: PaintLighting,
    emitters: readonly LightEmitter[],
    viewTilt: PaintViewTilt,
    flipY: boolean,
    width = this.width,
    height = this.height,
    colorTex: WebGLTexture | null = this.colorTex,
    heightTex: WebGLTexture | null = this.heightTex,
    materialTex: WebGLTexture | null = this.materialTex,
    sculptTex: WebGLTexture | null = this.sculptTex,
    hasMaterial = this.hasMaterial,
    hasSculpt = this.hasSculpt,
    origin: { x: number; y: number } = { x: 0, y: 0 },
  ): void {
    gl.viewport(0, 0, width, height);
    gl.useProgram(h.program);
    if (h.vao) gl.bindVertexArray(h.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, colorTex);
    gl.uniform1i(h.uColorTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, heightTex);
    gl.uniform1i(h.uHeightTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, materialTex);
    gl.uniform1i(h.uMaterialTex, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, sculptTex);
    gl.uniform1i(h.uSculptTex, 3);

    gl.uniform2f(h.uSize, width, height);
    if (h.uOrigin) gl.uniform2f(h.uOrigin, origin.x, origin.y);
    gl.uniform1i(h.uFlipY, flipY ? 1 : 0);
    gl.uniform1i(h.uHasMaterial, hasMaterial ? 1 : 0);
    gl.uniform1i(h.uHasSculpt, hasSculpt ? 1 : 0);

    const az = (lighting.azimuth * Math.PI) / 180;
    const el = (lighting.elevation * Math.PI) / 180;
    gl.uniform3f(h.uDirLight, Math.cos(el) * Math.sin(az), -Math.cos(el) * Math.cos(az), Math.sin(el));

    const vx = viewTilt.x * 1.25;
    const vy = viewTilt.y * 1.25;
    const vz = 1;
    const vl = Math.hypot(vx, vy, vz);
    gl.uniform3f(h.uViewVec, vx / vl, vy / vl, vz / vl);
    gl.uniform1f(h.uRelief, lighting.relief);

    const emCast = lighting.emissiveCast ?? 0;
    const activeEmitters = emCast > 0 ? emitters.slice(0, MAX_LIGHT_EMITTERS) : [];
    const dirScale = lighting.point && lighting.point.intensity > 0 ? 0.22 : emCast > 0 && activeEmitters.length > 0 ? 1 - 0.55 * emCast : 1;
    gl.uniform1f(h.uDirScale, dirScale);

    if (lighting.point && lighting.point.intensity > 0) {
      let rgb: [number, number, number] = [255, 245, 230];
      try {
        rgb = parseHexColor(lighting.point.color, 'point light color');
      } catch {
        rgb = [255, 245, 230];
      }
      gl.uniform1i(h.uHasPoint, 1);
      gl.uniform3f(h.uPointPos, lighting.point.x, lighting.point.y, lighting.point.z);
      gl.uniform3f(h.uPointColor, SRGB_TO_LINEAR[rgb[0]], SRGB_TO_LINEAR[rgb[1]], SRGB_TO_LINEAR[rgb[2]]);
      gl.uniform2f(h.uPointParams, lighting.point.intensity, lighting.point.radius);
    } else {
      gl.uniform1i(h.uHasPoint, 0);
      gl.uniform3f(h.uPointPos, 0, 0, 0);
      gl.uniform3f(h.uPointColor, 1, 1, 1);
      gl.uniform2f(h.uPointParams, 0, 1);
    }

    gl.uniform1i(h.uEmitterCount, activeEmitters.length);
    const emitPos = new Float32Array(MAX_LIGHT_EMITTERS * 4);
    const emitCol = new Float32Array(MAX_LIGHT_EMITTERS * 4);
    for (let i = 0; i < activeEmitters.length; i++) {
      const em = activeEmitters[i];
      const o = i * 4;
      emitPos[o] = em.x;
      emitPos[o + 1] = em.y;
      emitPos[o + 2] = em.z;
      emitPos[o + 3] = em.radius;
      emitCol[o] = em.color[0];
      emitCol[o + 1] = em.color[1];
      emitCol[o + 2] = em.color[2];
      emitCol[o + 3] = em.intensity * emCast;
    }
    if (h.uEmitPos) gl.uniform4fv(h.uEmitPos, emitPos);
    if (h.uEmitCol) gl.uniform4fv(h.uEmitCol, emitCol);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.framesRendered++;
  }

  /** Renders into the offscreen FBO and returns straight RGBA pixels, or `null` when unsupported. */
  render(
    lighting: PaintLighting,
    emitters: readonly LightEmitter[] = [],
    viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT,
  ): Uint8ClampedArray | null {
    const gl = this.gl;
    const h = this.handles;
    if (!gl || !h || !this.fbo || !(this.width > 0 && this.height > 0) || gl.isContextLost()) return null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    this.drawPass(gl, h, lighting, emitters, viewTilt, false);
    const out = new Uint8ClampedArray(this.width * this.height * 4);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.buffer));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  /** Renders directly to the default framebuffer (`canvas`) without CPU readback for 60–120fps dragging. */
  renderToCanvas(
    lighting: PaintLighting,
    emitters: readonly LightEmitter[] = [],
    viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT,
  ): boolean {
    const gl = this.gl;
    const h = this.handles;
    if (!gl || !h || !(this.width > 0 && this.height > 0) || gl.isContextLost()) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.drawPass(gl, h, lighting, emitters, viewTilt, true);
    return true;
  }

  dispose(): void {
    this.disposed = true;
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.handles?.vao) gl.deleteVertexArray(this.handles.vao);
      if (this.handles?.vbo) gl.deleteBuffer(this.handles.vbo);
      if (this.handles?.program) gl.deleteProgram(this.handles.program);
      if (this.colorTex) gl.deleteTexture(this.colorTex);
      if (this.heightTex) gl.deleteTexture(this.heightTex);
      if (this.materialTex) gl.deleteTexture(this.materialTex);
      if (this.sculptTex) gl.deleteTexture(this.sculptTex);
      if (this.fbo) gl.deleteFramebuffer(this.fbo);
      if (this.rbo) gl.deleteRenderbuffer(this.rbo);
      for (const slot of this.layerSlots.values()) {
        gl.deleteTexture(slot.colorTex);
        gl.deleteTexture(slot.heightTex);
        gl.deleteTexture(slot.materialTex);
        gl.deleteTexture(slot.sculptTex);
        gl.deleteFramebuffer(slot.fbo);
        gl.deleteRenderbuffer(slot.rbo);
      }
    }
    this.layerSlots.clear();
    this.slotPixels = 0;
    this.gl = null;
    this.handles = null;
    this.colorTex = null;
    this.heightTex = null;
    this.materialTex = null;
    this.sculptTex = null;
    this.fbo = null;
    this.rbo = null;
    this.lastColor = null;
    this.lastHeight = null;
    this.lastMaterial = null;
    this.lastSculpt = null;
    this.width = 0;
    this.height = 0;
  }
}
