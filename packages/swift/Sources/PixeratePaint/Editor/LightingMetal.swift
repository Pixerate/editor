import Foundation
import PixerateRaster
#if canImport(Metal)
import Metal
#endif

/// Whether Apple Metal thick-paint interactive lighting can run here, and if not, why.
public struct ThickLightingGpuSupport: Equatable, Sendable {
    public var supported: Bool
    public var reason: String?
    public var adapter: String?
}

/// Pixels the resident layer textures may cover across every editor sharing the engine
/// (`lighting-gpu.ts` `GPU_LIGHTING_PIXEL_BUDGET`); a layer past it is lit on the CPU.
public let GPU_LIGHTING_PIXEL_BUDGET = 48 * 1024 * 1024

/// Process-wide shared engine (shader compiles once).
private let sharedLightingEngine = Locked<(engine: ThickLightingMetalEngine?, support: ThickLightingGpuSupport)?>(nil)

extension ThickLightingMetalEngine {
    /// Returns the shared Metal lighting engine (creating and compiling on first call).
    public static func shared() -> (engine: ThickLightingMetalEngine?, support: ThickLightingGpuSupport) {
        sharedLightingEngine.with { v in
            if v == nil { v = create() }
            return v!
        }
    }
}

#if canImport(Metal)

private let THICK_LIGHTING_MSL = #"""
#include <metal_stdlib>
using namespace metal;

struct LightUniforms {
    uint4 dims;       // x: width, y: height, z: hasMaterial, w: hasSculpt
    float4 dirLight;  // xyz: unit light vector, w: relief
    float4 viewVec;   // xyz: unit view vector, w: dirScale
    float4 pointPos;  // xyz: point pos (px), w: hasPoint (0 or 1)
    float4 pointCol;  // rgb: linear color, w: intensity
    float4 pointMeta; // x: radius, y: emitterCount
    uint4 region;     // x, y: first pixel lit; z, w: size of the lit region
};

struct MetalEmitter {
    float4 posRad; // xyz: pos (px), w: radius
    float4 colInt; // rgb: linear color, w: intensity
};

constant float RELIEF_PX = 7.0f;
constant float AMBIENT = 0.38f;
constant float SCULPT_H_SCALE = 2.4f / 255.0f;
constant float SCULPT_BASE_RELIEF_PX = 22.0f;

static inline float srgbToLin1(float c) {
    return c <= 0.04045f ? c / 12.92f : pow((c + 0.055f) / 1.055f, 2.4f);
}

static inline float3 srgbToLin3(float3 c) {
    return float3(srgbToLin1(c.x), srgbToLin1(c.y), srgbToLin1(c.z));
}

static inline float linToSrgb1(float c) {
    float cl = clamp(c, 0.0f, 1.0f);
    return cl <= 0.0031308f ? 12.92f * cl : 1.055f * pow(cl, 1.0f / 2.4f) - 0.055f;
}

static inline float3 linToSrgb3(float3 c) {
    return float3(linToSrgb1(c.x), linToSrgb1(c.y), linToSrgb1(c.z));
}

static inline float readH(texture2d<float, access::read> tex, int2 p, int maxX, int maxY) {
    int2 cp = clamp(p, int2(0), int2(maxX, maxY));
    return tex.read(uint2(cp)).r * 255.0f;
}

static inline float readS(texture2d<float, access::read> tex, int2 p, int maxX, int maxY, bool hasSculpt) {
    if (!hasSculpt) return 0.0f;
    int2 cp = clamp(p, int2(0), int2(maxX, maxY));
    return tex.read(uint2(cp)).r;
}

static inline float sampleBilinearH(texture2d<float, access::read> tex, float2 f, int maxX, int maxY) {
    float2 fl = floor(f);
    float2 fr = f - fl;
    int2 p0 = int2(int(fl.x), int(fl.y));
    float h00 = readH(tex, p0, maxX, maxY);
    float h10 = readH(tex, p0 + int2(1, 0), maxX, maxY);
    float h01 = readH(tex, p0 + int2(0, 1), maxX, maxY);
    float h11 = readH(tex, p0 + int2(1, 1), maxX, maxY);
    return mix(mix(h00, h10, fr.x), mix(h01, h11, fr.x), fr.y);
}

kernel void thickInteractiveLight(
    texture2d<float, access::read> colorTex [[texture(0)]],
    texture2d<float, access::read> heightTex [[texture(1)]],
    texture2d<float, access::read> matTex [[texture(2)]],
    texture2d<float, access::read> sculptTex [[texture(3)]],
    texture2d<float, access::write> outTex [[texture(4)]],
    constant LightUniforms& u [[buffer(0)]],
    constant MetalEmitter* emitters [[buffer(1)]],
    uint2 rgid [[thread_position_in_grid]]
) {
    if (rgid.x >= u.region.z || rgid.y >= u.region.w) return;
    uint2 gid = rgid + u.region.xy;
    if (gid.x >= u.dims.x || gid.y >= u.dims.y) return;
    int maxX = int(u.dims.x) - 1;
    int maxY = int(u.dims.y) - 1;
    bool hasMaterial = u.dims.z != 0;
    bool hasSculpt = u.dims.w != 0;
    float relief = u.dirLight.w;
    float dirScale = u.viewVec.w;
    float3 dirL = u.dirLight.xyz;
    float3 viewV = u.viewVec.xyz;

    int2 coord = int2(int(gid.x), int(gid.y));
    float2 fCoord = float2(float(gid.x), float(gid.y));
    float2 wxwy = fCoord + u.pointMeta.zw + 0.5f;

    float4 col = colorTex.read(gid);
    float h = relief > 0.0f ? readH(heightTex, coord, maxX, maxY) : 0.0f;
    float h0Val = h * SCULPT_H_SCALE;
    float sc = readS(sculptTex, coord, maxX, maxY, hasSculpt);
    float sculptReliefPx = SCULPT_BASE_RELIEF_PX * relief;
    float sculptFlatDiffuse = 0.35f + 0.65f * max(0.25f, dirL.z);
    float flatDiffuse = AMBIENT + (1.0f - AMBIENT) * dirL.z;
    float k = (RELIEF_PX / 255.0f) * relief * 2.0f;

    float hLen = max(1e-6f, length(dirL.xy));
    float2 rDir = dirL.xy / hLen;
    float raySlope = dirL.z / hLen;
    float maxBlock = 0.0f;
    if (hasSculpt && relief > 0.0f) {
        for (int d = 1; d <= 26; d++) {
            float df = float(d);
            float2 sp = fCoord + rDir * df;
            float sh = sampleBilinearH(heightTex, sp, maxX, maxY);
            if (!(sh > 0.0f)) continue;
            float ss = readS(sculptTex, int2(int(round(sp.x)), int(round(sp.y))), maxX, maxY, hasSculpt);
            if (!(ss > 0.0f)) continue;
            float rayH = h0Val + (df / sculptReliefPx) * raySlope;
            float diffH = sh * SCULPT_H_SCALE - rayH;
            if (diffH > 0.0f) {
                float soft = 1.0f - (df / 26.0f) * 0.45f;
                float occ = clamp(diffH * 3.4f * soft, 0.0f, 1.0f) * ss;
                maxBlock = max(maxBlock, occ);
                if (maxBlock >= 0.96f) break;
            }
        }
    }

    float shadowAlpha = maxBlock > 0.0f ? min(0.62f, maxBlock * 0.56f) * dirScale : 0.0f;
    float gx = relief > 0.0f ? (readH(heightTex, coord + int2(1, 0), maxX, maxY) - readH(heightTex, coord - int2(1, 0), maxX, maxY)) * 0.5f : 0.0f;
    float gy = relief > 0.0f ? (readH(heightTex, coord + int2(0, 1), maxX, maxY) - readH(heightTex, coord - int2(0, 1), maxX, maxY)) * 0.5f : 0.0f;
    bool hasSlope = relief > 0.0f && (h != 0.0f || gx != 0.0f || gy != 0.0f);

    float3 N = float3(0.0f, 0.0f, 1.0f);
    float gloss = 0.3f;
    float metal = 0.0f;
    // Like the CPU pass: material gloss and metal only where there is relief to catch the light.
    if (hasMaterial && (hasSlope || sc > 0.0f)) {
        float4 mat = matTex.read(gid);
        gloss = mat.r;
        metal = mat.g;
    }
    float ao = 1.0f;
    float curvature = 0.0f;
    float shade = 1.0f;
    float spec = 0.0f;

    if (col.a > 0.0f && (hasSlope || (relief > 0.0f && sc > 0.0f))) {
        if (hasSlope) {
            N = normalize(float3(-gx * k, -gy * k, 1.0f));
        }
        if (sc > 0.0f) {
            float gx5 =
                (readH(heightTex, coord + int2(1, 0), maxX, maxY) - readH(heightTex, coord - int2(1, 0), maxX, maxY)) * 0.28f +
                (readH(heightTex, coord + int2(2, 0), maxX, maxY) - readH(heightTex, coord - int2(2, 0), maxX, maxY)) * 0.11f +
                (readH(heightTex, coord + int2(1, -1), maxX, maxY) - readH(heightTex, coord - int2(1, -1), maxX, maxY) +
                 readH(heightTex, coord + int2(1, 1), maxX, maxY) - readH(heightTex, coord - int2(1, 1), maxX, maxY)) * 0.14f;
            float gy5 =
                (readH(heightTex, coord + int2(0, 1), maxX, maxY) - readH(heightTex, coord - int2(0, 1), maxX, maxY)) * 0.28f +
                (readH(heightTex, coord + int2(0, 2), maxX, maxY) - readH(heightTex, coord - int2(0, 2), maxX, maxY)) * 0.11f +
                (readH(heightTex, coord + int2(-1, 1), maxX, maxY) - readH(heightTex, coord + int2(-1, -1), maxX, maxY) +
                 readH(heightTex, coord + int2(1, 1), maxX, maxY) - readH(heightTex, coord + int2(1, -1), maxX, maxY)) * 0.14f;
            float ks = SCULPT_H_SCALE * sculptReliefPx;
            float3 sN = normalize(float3(-gx5 * ks, -gy5 * ks, 1.0f));
            N = sc >= 0.999f ? sN : normalize(mix(N, sN, sc));

            float ringNear = 0.0f;
            float ringFar = 0.0f;
            for (int a = 0; a < 8; a++) {
                float ang = float(a) * 0.78539816339f;
                float2 dir = float2(cos(ang), sin(ang));
                ringNear += readH(heightTex, coord + int2(int(round(dir.x * 3.0f)), int(round(dir.y * 3.0f))), maxX, maxY);
                ringFar += readH(heightTex, coord + int2(int(round(dir.x * 8.0f)), int(round(dir.y * 8.0f))), maxX, maxY);
            }
            float ringNearVal = ringNear * 0.125f * SCULPT_H_SCALE;
            float ringFarVal = ringFar * 0.125f * SCULPT_H_SCALE;
            float valley = max(0.0f, (ringNearVal - h0Val) * 0.72f + (ringFarVal - h0Val) * 0.52f);
            ao = 1.0f - sc * min(0.62f, valley * 0.75f);
            curvature = max(0.0f, h0Val - ringNearVal);
        }

        float dotNL = dot(N, dirL);
        float diffuse = max(0.0f, dotNL);
        float classicShade = (AMBIENT + (1.0f - AMBIENT) * diffuse) / flatDiffuse;
        float3 H = normalize(dirL + viewV);
        float shininess = 6.0f + 90.0f * gloss;
        float nh = max(0.0f, dot(N, H));
        float classicSpec = max(0.0f, pow(nh, shininess) - pow(H.z, shininess)) * (0.25f + 0.75f * gloss) * relief;
        if (sc > 0.0f) {
            float shadow = 1.0f - 0.62f * maxBlock;
            float wrap = max(0.0f, (dotNL + 0.38f) / 1.38f);
            float shadeS = (0.35f * ao + 0.65f * (diffuse * 0.72f + wrap * 0.28f) * shadow * (0.72f + 0.28f * ao)) / sculptFlatDiffuse;
            float specBroad = max(0.0f, pow(nh, 12.0f + 28.0f * gloss) - pow(H.z, 12.0f + 28.0f * gloss)) * 0.24f * gloss;
            float specWet = max(0.0f, pow(nh, 100.0f + 185.0f * gloss) - pow(H.z, 100.0f + 185.0f * gloss)) * (0.95f + 2.55f * min(0.95f, curvature * 1.9f)) * gloss;
            float specS = (specBroad + specWet) * (0.2f + 0.8f * shadow) * relief;
            shade = mix(classicShade, shadeS, sc);
            spec = mix(classicSpec, specS, sc);
        } else {
            shade = classicShade * (1.0f - 0.62f * maxBlock);
            spec = classicSpec * (1.0f - 0.62f * maxBlock);
        }
    } else if (maxBlock > 0.0f) {
        shade = 1.0f - 0.62f * maxBlock;
    }

    float3 localDiff = float3(0.0f);
    float3 localSpec = float3(0.0f);
    float localShadowAlpha = 0.0f;
    bool isOpaque = col.a > 0.0f;
    bool hasPoint = u.pointPos.w > 0.5f && u.pointCol.w > 0.0f;
    int emitterCount = min(16, int(u.pointMeta.y));
    bool hasLocal = hasPoint || emitterCount > 0;

    if (hasLocal) {
        float localHScale = (sc > 0.0f || hasSculpt) ? SCULPT_H_SCALE : (RELIEF_PX / 255.0f) * relief * 0.55f;
        float localReliefPx = (sc > 0.0f || hasSculpt) ? sculptReliefPx : max(4.0f, RELIEF_PX * relief);
        float h0Local = h * localHScale;
        float shininessL = 6.0f + 90.0f * gloss;
        int totalLights = (hasPoint ? 1 : 0) + emitterCount;

        for (int li = 0; li < totalLights; li++) {
            float3 lPos;
            float lRad;
            float3 lCol;
            float lInt;
            if (hasPoint && li == 0) {
                lPos = u.pointPos.xyz;
                lRad = u.pointMeta.x;
                lCol = u.pointCol.xyz;
                lInt = u.pointCol.w;
            } else {
                int ei = hasPoint ? li - 1 : li;
                lPos = emitters[ei].posRad.xyz;
                lRad = emitters[ei].posRad.w;
                lCol = emitters[ei].colInt.xyz;
                lInt = emitters[ei].colInt.w;
            }
            float3 dlt = float3(lPos.xy - wxwy, lPos.z);
            float xyDist = length(dlt.xy);
            float dLen = length(dlt);
            float atten = lInt / (1.0f + (dLen * dLen) / (lRad * lRad));
            if (atten < 0.008f) continue;
            float3 L = dlt / max(1.0f, dLen);
            float blockL = 0.0f;
            if (relief > 0.0f && xyDist >= 2.0f) {
                float2 dir2 = dlt.xy / xyDist;
                float raySlopeL = L.z / max(0.2f, length(L.xy));
                int maxStepsL = min(hasSculpt ? 24 : 18, int(floor(xyDist * 0.5f)));
                for (int step = 1; step <= maxStepsL; step++) {
                    float dist = float(step) * 2.0f;
                    float sh = sampleBilinearH(heightTex, fCoord + dir2 * dist, maxX, maxY);
                    if (!(sh > 0.0f)) continue;
                    float rayH = h0Local + (dist / localReliefPx) * raySlopeL;
                    float diffH = sh * localHScale - rayH;
                    if (diffH > 0.0f) {
                        float occ = min(1.0f, diffH * 3.2f * (1.0f - (float(step) / float(maxStepsL + 2)) * 0.45f));
                        blockL = max(blockL, occ);
                        if (blockL >= 0.96f) break;
                    }
                }
            }
            if (!isOpaque) {
                if (blockL > 0.0f) localShadowAlpha = max(localShadowAlpha, blockL * min(1.0f, atten) * 0.52f);
                continue;
            }
            float dotNLL = dot(N, L);
            float ndl = max(0.0f, dotNLL);
            float wrapL = max(0.0f, (dotNLL + 0.35f) / 1.35f);
            float diffL = (0.14f + 0.86f * (ndl * 0.78f + wrapL * 0.22f)) * (1.0f - blockL * 0.82f) * ao;
            float3 HL = normalize(L + viewV);
            float nhL = max(0.0f, dot(N, HL));
            float specL = (hasSlope || (relief > 0.0f && sc > 0.0f))
                ? (pow(nhL, max(16.0f, shininessL)) * 0.55f + pow(nhL, 16.0f) * 0.14f) * (0.25f + 0.75f * gloss) * relief * (1.0f - blockL * 0.88f)
                : 0.0f;
            localDiff += diffL * lCol * atten;
            localSpec += specL * lCol * atten;
        }
    }

    if (!isOpaque) {
        float combShadow = max(shadowAlpha, localShadowAlpha);
        if (combShadow > 0.0f) {
            outTex.write(float4(18.0f / 255.0f, 22.0f / 255.0f, 32.0f / 255.0f, min(0.66f, combShadow)), gid);
        } else {
            outTex.write(float4(0.0f), gid);
        }
        return;
    }

    float coolShadow = maxBlock > 0.0f ? 0.62f * maxBlock * 0.035f * (sc > 0.0f ? sc : 1.0f) : 0.0f;
    float3 aLin = srgbToLin3(col.rgb);
    float3 effShade = float3(shade, shade, shade + coolShadow);
    float3 specTint = metal * aLin + (1.0f - metal);
    float3 v;
    if (hasSlope || (relief > 0.0f && sc > 0.0f)) {
        v = aLin * effShade * (1.0f - 0.35f * metal) + spec * specTint * (1.0f + metal);
    } else {
        v = maxBlock > 0.0f ? aLin * effShade : aLin;
    }
    if (hasLocal) {
        v = v * dirScale + aLin * localDiff * (1.0f - 0.35f * metal) + localSpec * specTint * (1.0f + metal);
    }

    float3 srgbOut = linToSrgb3(v);
    if (shadowAlpha > 0.0f && col.a < 1.0f) {
        float combA = col.a + shadowAlpha * (1.0f - col.a);
        float wPaint = combA > 0.0f ? col.a / combA : 1.0f;
        float3 scRgb = float3(18.0f / 255.0f, 22.0f / 255.0f, 32.0f / 255.0f);
        outTex.write(float4(mix(scRgb, srgbOut, wPaint), combA), gid);
    } else {
        outTex.write(float4(srgbOut, col.a), gid);
    }
}
"""#

private struct MetalLightUniforms {
    var dims: SIMD4<UInt32>      // width, height, hasMaterial, hasSculpt
    var dirLight: SIMD4<Float>   // lx, ly, lz, relief
    var viewVec: SIMD4<Float>    // vx, vy, vz, dirScale
    var pointPos: SIMD4<Float>   // x, y, z, hasPoint
    var pointCol: SIMD4<Float>   // r, g, b, intensity
    var pointMeta: SIMD4<Float>  // radius, emitterCount, origin x, origin y
    var region: SIMD4<UInt32>    // first pixel x, y; width, height lit
}

private struct MetalEmitter {
    var posRad: SIMD4<Float>     // x, y, z, radius
    var colInt: SIMD4<Float>     // r, g, b, intensity
}

private struct MetalLayerSlot {
    var width: Int
    var height: Int
    var colorTex: MTLTexture
    var heightTex: MTLTexture
    var matTex: MTLTexture
    var sculptTex: MTLTexture
    var outTex: MTLTexture
    var hasMaterial: Bool
    var hasSculpt: Bool
    var surfaceKey: String
}

/// Real-time Apple Metal GPU compute lighting engine for thick and sculptural paint (`ThickLightingMetalEngine`).
public final class ThickLightingMetalEngine: @unchecked Sendable {
    private let lock = NSLock()
    private let device: MTLDevice
    private let queue: MTLCommandQueue
    private let pipeline: MTLComputePipelineState
    public let adapter: String?
    public private(set) var framesRendered = 0

    private var colorTex: MTLTexture?
    private var heightTex: MTLTexture?
    private var matTex: MTLTexture?
    private var sculptTex: MTLTexture?
    private var outTex: MTLTexture?
    private var texW = 0
    private var texH = 0
    private var layerSlots: [String: MetalLayerSlot] = [:]
    private var slotPixels = 0
    /// Why the last `uploadLayer` refused, or nil.
    public private(set) var uploadRefusal: String?

    private init(device: MTLDevice, queue: MTLCommandQueue, pipeline: MTLComputePipelineState) {
        self.device = device
        self.queue = queue
        self.pipeline = pipeline
        self.adapter = device.name
    }

    /// Initializes the Metal compute pipeline for interactive thick lighting, or explains why unavailable.
    public static func create() -> (engine: ThickLightingMetalEngine?, support: ThickLightingGpuSupport) {
        func no(_ reason: String, _ adapter: String? = nil) -> (ThickLightingMetalEngine?, ThickLightingGpuSupport) {
            (nil, ThickLightingGpuSupport(supported: false, reason: reason, adapter: adapter))
        }
        guard let device = MTLCreateSystemDefaultDevice() else { return no("This device has no Metal GPU; thick lighting runs on the CPU.") }
        guard let queue = device.makeCommandQueue() else { return no("Could not create a Metal command queue.", device.name) }
        do {
            let lib = try device.makeLibrary(source: THICK_LIGHTING_MSL, options: nil)
            guard let fn = lib.makeFunction(name: "thickInteractiveLight") else { return no("The Metal lighting kernel was not found.", device.name) }
            let pipeline = try device.makeComputePipelineState(function: fn)
            return (ThickLightingMetalEngine(device: device, queue: queue, pipeline: pipeline), ThickLightingGpuSupport(supported: true, reason: nil, adapter: device.name))
        } catch {
            return no("Metal lighting shader compile failed: \(error.localizedDescription)", device.name)
        }
    }

    private func allocTextureSet(width: Int, height: Int) -> (color: MTLTexture, height: MTLTexture, mat: MTLTexture, sculpt: MTLTexture, out: MTLTexture)? {
        let rgbaDesc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm, width: width, height: height, mipmapped: false)
        rgbaDesc.usage = [.shaderRead]
        let r8Desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .r8Unorm, width: width, height: height, mipmapped: false)
        r8Desc.usage = [.shaderRead]
        let outDesc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm, width: width, height: height, mipmapped: false)
        outDesc.usage = [.shaderWrite, .shaderRead]
        guard let c = device.makeTexture(descriptor: rgbaDesc),
              let h = device.makeTexture(descriptor: r8Desc),
              let m = device.makeTexture(descriptor: rgbaDesc),
              let s = device.makeTexture(descriptor: r8Desc),
              let o = device.makeTexture(descriptor: outDesc)
        else { return nil }
        return (c, h, m, s, o)
    }

    private func ensureTextures(width: Int, height: Int) -> Bool {
        if texW == width, texH == height, colorTex != nil, heightTex != nil, matTex != nil, sculptTex != nil, outTex != nil {
            return true
        }
        guard let set = allocTextureSet(width: width, height: height) else { return false }
        colorTex = set.color; heightTex = set.height; matTex = set.mat; sculptTex = set.sculpt; outTex = set.out
        texW = width; texH = height
        return true
    }

    public func hasLayer(_ layerId: String, surfaceKey: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return layerSlots[layerId]?.surfaceKey == surfaceKey
    }

    public func removeLayer(_ layerId: String) {
        lock.lock()
        defer { lock.unlock() }
        if let slot = layerSlots.removeValue(forKey: layerId) { slotPixels -= slot.width * slot.height }
    }

    /// Resident slot keys that start with `prefix` (one editor's layers).
    public func layerKeys(_ prefix: String) -> [String] {
        lock.lock()
        defer { lock.unlock() }
        return layerSlots.keys.filter { $0.hasPrefix(prefix) }
    }

    /// Frees every resident slot whose key starts with `prefix` (an editor going away).
    public func removeLayers(_ prefix: String) {
        lock.lock()
        defer { lock.unlock() }
        for key in layerSlots.keys where key.hasPrefix(prefix) {
            if let slot = layerSlots.removeValue(forKey: key) { slotPixels -= slot.width * slot.height }
        }
    }

    /// Replaces `region` of a resident layer's textures (`lighting-gpu.ts` `updateLayerRegion`).
    public func updateLayerRegion(
        _ layerId: String,
        surfaceKey: String,
        region: RasterRect,
        color: [UInt8],
        heightMap: [UInt8],
        material: [UInt8]? = nil,
        sculpt: [UInt8]? = nil
    ) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard var slot = layerSlots[layerId] else { return false }
        if slot.hasMaterial != (material != nil) || slot.hasSculpt != (sculpt != nil) { return false }
        let (x, y, w, h) = (region.x, region.y, region.width, region.height)
        guard w > 0, h > 0, x >= 0, y >= 0, x + w <= slot.width, y + h <= slot.height,
              color.count == w * h * 4, heightMap.count == w * h else { return false }
        let r = MTLRegionMake2D(x, y, w, h)
        slot.colorTex.replace(region: r, mipmapLevel: 0, withBytes: color, bytesPerRow: w * 4)
        slot.heightTex.replace(region: r, mipmapLevel: 0, withBytes: heightMap, bytesPerRow: w)
        if let material, material.count == w * h * 4 { slot.matTex.replace(region: r, mipmapLevel: 0, withBytes: material, bytesPerRow: w * 4) }
        if let sculpt, sculpt.count == w * h { slot.sculptTex.replace(region: r, mipmapLevel: 0, withBytes: sculpt, bytesPerRow: w) }
        slot.surfaceKey = surfaceKey
        layerSlots[layerId] = slot
        return true
    }

    public func uploadLayer(
        _ layerId: String,
        surfaceKey: String,
        width: Int,
        height: Int,
        color: [UInt8],
        heightMap: [UInt8],
        material: [UInt8]? = nil,
        sculpt: [UInt8]? = nil
    ) -> Bool {
        guard width > 0, height > 0 else { return false }
        lock.lock()
        defer { lock.unlock() }
        var slot = layerSlots[layerId]
        let resized = slot == nil || slot!.width != width || slot!.height != height
        uploadRefusal = nil
        if resized {
            let nextPixels = slotPixels - (slot.map { $0.width * $0.height } ?? 0) + width * height
            if nextPixels > GPU_LIGHTING_PIXEL_BUDGET {
                uploadRefusal = "GPU lighting memory budget reached (\(GPU_LIGHTING_PIXEL_BUDGET) px of resident layers)"
                if let old = layerSlots.removeValue(forKey: layerId) { slotPixels -= old.width * old.height }
                return false
            }
        }
        if resized || slot?.surfaceKey != surfaceKey {
            if resized {
                guard let set = allocTextureSet(width: width, height: height) else { return false }
                slotPixels += width * height - (slot.map { $0.width * $0.height } ?? 0)
                slot = MetalLayerSlot(width: width, height: height, colorTex: set.color, heightTex: set.height, matTex: set.mat, sculptTex: set.sculpt, outTex: set.out, hasMaterial: false, hasSculpt: false, surfaceKey: "")
            }
            guard var active = slot else { return false }
            let region = MTLRegionMake2D(0, 0, width, height)
            if color.count == width * height * 4 {
                active.colorTex.replace(region: region, mipmapLevel: 0, withBytes: color, bytesPerRow: width * 4)
            }
            if heightMap.count == width * height {
                active.heightTex.replace(region: region, mipmapLevel: 0, withBytes: heightMap, bytesPerRow: width)
            }
            let hasMat = material != nil && material!.count == width * height * 4
            if let material, hasMat {
                active.matTex.replace(region: region, mipmapLevel: 0, withBytes: material, bytesPerRow: width * 4)
            }
            let hasSculpt = sculpt != nil && sculpt!.count == width * height
            if let sculpt, hasSculpt {
                active.sculptTex.replace(region: region, mipmapLevel: 0, withBytes: sculpt, bytesPerRow: width)
            }
            active.hasMaterial = hasMat
            active.hasSculpt = hasSculpt
            active.surfaceKey = surfaceKey
            layerSlots[layerId] = active
        }
        return true
    }

    public func renderLayer(
        _ layerId: String,
        origin: (x: Int, y: Int),
        lighting: PaintLighting,
        emitters: [LightEmitter] = [],
        viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT,
        region: RasterRect? = nil
    ) -> [UInt8]? {
        lock.lock()
        defer { lock.unlock() }
        guard let slot = layerSlots[layerId] else { return nil }
        if let region, region.width <= 0 || region.height <= 0 || region.x < 0 || region.y < 0 || region.x + region.width > slot.width || region.y + region.height > slot.height { return nil }
        return dispatch(
            width: slot.width,
            height: slot.height,
            colorTex: slot.colorTex,
            heightTex: slot.heightTex,
            matTex: slot.matTex,
            sculptTex: slot.sculptTex,
            outTex: slot.outTex,
            hasMat: slot.hasMaterial,
            hasSculpt: slot.hasSculpt,
            origin: origin,
            lighting: lighting,
            emitters: emitters,
            viewTilt: viewTilt,
            region: region
        )
    }

    /**
     * Uploads `color` (RGBA8), `height` (R8), optional `material` (RGBA8) and `sculpt` (R8) textures
     * if provided, then executes the Metal compute shader and returns lit RGBA8 pixels.
     */
    public func render(
        width: Int,
        height: Int,
        color: [UInt8]?,
        heightMap: [UInt8]?,
        material: [UInt8]? = nil,
        sculpt: [UInt8]? = nil,
        lighting: PaintLighting,
        emitters: [LightEmitter] = [],
        viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT
    ) -> [UInt8]? {
        guard width > 0, height > 0 else { return nil }
        lock.lock()
        defer { lock.unlock() }
        guard ensureTextures(width: width, height: height),
              let colorTex, let heightTex, let matTex, let sculptTex, let outTex
        else { return nil }

        let region = MTLRegionMake2D(0, 0, width, height)
        if let color, color.count == width * height * 4 {
            colorTex.replace(region: region, mipmapLevel: 0, withBytes: color, bytesPerRow: width * 4)
        }
        if let heightMap, heightMap.count == width * height {
            heightTex.replace(region: region, mipmapLevel: 0, withBytes: heightMap, bytesPerRow: width)
        }
        let hasMat = material != nil && material!.count == width * height * 4
        if let material, hasMat {
            matTex.replace(region: region, mipmapLevel: 0, withBytes: material, bytesPerRow: width * 4)
        }
        let hasSculpt = sculpt != nil && sculpt!.count == width * height
        if let sculpt, hasSculpt {
            sculptTex.replace(region: region, mipmapLevel: 0, withBytes: sculpt, bytesPerRow: width)
        }

        return dispatch(
            width: width,
            height: height,
            colorTex: colorTex,
            heightTex: heightTex,
            matTex: matTex,
            sculptTex: sculptTex,
            outTex: outTex,
            hasMat: hasMat,
            hasSculpt: hasSculpt,
            origin: (0, 0),
            lighting: lighting,
            emitters: emitters,
            viewTilt: viewTilt
        )
    }

    private func dispatch(
        width: Int,
        height: Int,
        colorTex: MTLTexture,
        heightTex: MTLTexture,
        matTex: MTLTexture,
        sculptTex: MTLTexture,
        outTex: MTLTexture,
        hasMat: Bool,
        hasSculpt: Bool,
        origin: (x: Int, y: Int),
        lighting: PaintLighting,
        emitters: [LightEmitter],
        viewTilt: PaintViewTilt,
        region lit: RasterRect? = nil
    ) -> [UInt8]? {
        // A region lights and reads back only that part (a stroke's dirty rect), not the whole layer.
        let rr = lit ?? RasterRect(x: 0, y: 0, width: width, height: height)
        let region = MTLRegionMake2D(rr.x, rr.y, rr.width, rr.height)

        let az = (lighting.azimuth * Double.pi) / 180.0
        let el = (lighting.elevation * Double.pi) / 180.0
        let lx = Float(JS.cos(el) * JS.sin(az))
        let ly = Float(-JS.cos(el) * JS.cos(az))
        let lz = Float(JS.sin(el))
        let vxRaw = viewTilt.x * 1.25, vyRaw = viewTilt.y * 1.25, vzRaw = 1.0
        let vl = JS.hypot(vxRaw, vyRaw, vzRaw)

        let emCast = lighting.emissiveCast ?? 0.0
        let activeEmitters = emCast > 0 ? Array(emitters.prefix(MAX_LIGHT_EMITTERS)) : []
        let dirScale: Float = (lighting.point?.intensity ?? 0) > 0 ? 0.22 : (emCast > 0 && !activeEmitters.isEmpty ? Float(1.0 - 0.55 * emCast) : 1.0)

        var ptPos = SIMD4<Float>(0, 0, 0, 0)
        var ptCol = SIMD4<Float>(1, 1, 1, 0)
        var ptRad: Float = 1.0
        if let pt = lighting.point, pt.intensity > 0 {
            let rgb = parseHexColour(pt.color) ?? [255, 245, 230]
            ptPos = SIMD4<Float>(Float(pt.x), Float(pt.y), Float(pt.z), 1.0)
            ptCol = SIMD4<Float>(Float(SRGB_TO_LINEAR[rgb[0]]), Float(SRGB_TO_LINEAR[rgb[1]]), Float(SRGB_TO_LINEAR[rgb[2]]), Float(pt.intensity))
            ptRad = Float(pt.radius)
        }

        var uniforms = MetalLightUniforms(
            dims: SIMD4<UInt32>(UInt32(width), UInt32(height), hasMat ? 1 : 0, hasSculpt ? 1 : 0),
            dirLight: SIMD4<Float>(lx, ly, lz, Float(lighting.relief)),
            viewVec: SIMD4<Float>(Float(vxRaw / vl), Float(vyRaw / vl), Float(vzRaw / vl), dirScale),
            pointPos: ptPos,
            pointCol: ptCol,
            pointMeta: SIMD4<Float>(ptRad, Float(activeEmitters.count), Float(origin.x), Float(origin.y)),
            region: SIMD4<UInt32>(UInt32(rr.x), UInt32(rr.y), UInt32(rr.width), UInt32(rr.height))
        )

        var emBufData = activeEmitters.map { em in
            MetalEmitter(
                posRad: SIMD4<Float>(Float(em.x), Float(em.y), Float(em.z), Float(em.radius)),
                colInt: SIMD4<Float>(Float(em.color.0), Float(em.color.1), Float(em.color.2), Float(em.intensity * emCast))
            )
        }
        if emBufData.isEmpty {
            emBufData.append(MetalEmitter(posRad: .zero, colInt: .zero))
        }

        guard let cmd = queue.makeCommandBuffer(), let enc = cmd.makeComputeCommandEncoder() else { return nil }
        enc.setComputePipelineState(pipeline)
        enc.setTexture(colorTex, index: 0)
        enc.setTexture(heightTex, index: 1)
        enc.setTexture(matTex, index: 2)
        enc.setTexture(sculptTex, index: 3)
        enc.setTexture(outTex, index: 4)
        enc.setBytes(&uniforms, length: MemoryLayout<MetalLightUniforms>.stride, index: 0)
        emBufData.withUnsafeBytes { raw in
            enc.setBytes(raw.baseAddress!, length: raw.count, index: 1)
        }
        let tg = MTLSize(width: 16, height: 16, depth: 1)
        let grid = MTLSize(width: ((rr.width + 15) / 16) * 16, height: ((rr.height + 15) / 16) * 16, depth: 1)
        enc.dispatchThreads(grid, threadsPerThreadgroup: tg)
        enc.endEncoding()
        #if os(macOS)
        // A managed texture (discrete GPUs on Intel and AMD Macs) must be synchronized before the
        // CPU reads it, or getBytes can return stale pixels.
        if outTex.storageMode == .managed, let blit = cmd.makeBlitCommandEncoder() {
            blit.synchronize(resource: outTex)
            blit.endEncoding()
        }
        #endif
        cmd.commit()
        cmd.waitUntilCompleted()
        if cmd.status != .completed { return nil }

        framesRendered += 1
        var out = [UInt8](repeating: 0, count: rr.width * rr.height * 4)
        outTex.getBytes(&out, bytesPerRow: rr.width * 4, from: region, mipmapLevel: 0)
        return out
    }
}

#else

public final class ThickLightingMetalEngine: @unchecked Sendable {
    public let adapter: String? = nil
    public private(set) var framesRendered = 0
    public func hasLayer(_ layerId: String, surfaceKey: String) -> Bool { false }
    public func removeLayer(_ layerId: String) {}
    public var uploadRefusal: String? { nil }
    public func layerKeys(_ prefix: String) -> [String] { [] }
    public func removeLayers(_ prefix: String) {}
    public func updateLayerRegion(_ layerId: String, surfaceKey: String, region: RasterRect, color: [UInt8], heightMap: [UInt8], material: [UInt8]? = nil, sculpt: [UInt8]? = nil) -> Bool { false }
    public func uploadLayer(_ layerId: String, surfaceKey: String, width: Int, height: Int, color: [UInt8], heightMap: [UInt8], material: [UInt8]? = nil, sculpt: [UInt8]? = nil) -> Bool { false }
    public func renderLayer(_ layerId: String, origin: (x: Int, y: Int), lighting: PaintLighting, emitters: [LightEmitter] = [], viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT, region: RasterRect? = nil) -> [UInt8]? { nil }
    public static func create() -> (engine: ThickLightingMetalEngine?, support: ThickLightingGpuSupport) {
        (nil, ThickLightingGpuSupport(supported: false, reason: "Metal is unavailable on this platform.", adapter: nil))
    }
}

#endif
