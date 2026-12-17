import PixerateCore

// The brush panel's slider tables and the controls each engine adds (`brushEngineControls`), as
// plain data: paths into the engine brush. The port of `paint-editor/brush-controls.ts`; the brush
// editor descriptor (`brushEditorSections`) reuses them, so the panels and the editor agree.

/// One slider of a panel: a path into the brush (or paper) settings.
public struct SliderControl: Equatable, Sendable {
    public var path: String
    public var label: String
    public var min: Double
    public var max: Double
    public var step: Double

    public init(path: String, label: String, min: Double, max: Double, step: Double) {
        self.path = path
        self.label = label
        self.min = min
        self.max = max
        self.step = step
    }
}

private func s(_ path: String, _ label: String, _ min: Double, _ max: Double, _ step: Double) -> SliderControl {
    SliderControl(path: path, label: label, min: min, max: max, step: step)
}

public let BRUSH_SLIDERS: [SliderControl] = [
    s("tip.size", "Size", 1, 400, 1),
    s("tip.opacity", "Opacity", 0, 1, 0.01),
    s("tip.flow", "Flow", 0, 1, 0.01),
    s("tip.hardness", "Hardness", 0, 1, 0.01),
    s("tip.spacing", "Spacing", 0.01, 1, 0.01),
    s("tip.roundness", "Roundness", 0.05, 1, 0.01),
    s("tip.angle", "Angle", -180, 180, 1),
    s("grain", "Grain", 0, 1, 0.01),
    s("tip.smoothing", "Smoothing", 0, 0.95, 0.01),
    s("pressureSmoothing", "Pressure smoothing", 0, 0.95, 0.01),
    s("dynamics.minSize", "Min size", 0, 1, 0.01),
    s("dynamics.tiltSize", "Tilt size", 0, 1, 0.01),
    s("dynamics.velocitySize", "Speed size", -1, 1, 0.01),
]

/// The controls an engine adds to the brush panel.
public struct BrushEngineControls: Equatable, Sendable {
    /// Section heading.
    public var title: String
    public var sliders: [SliderControl]
    /// Where the RGB / pigment choice is stored (`behavior.mixing`, `blender.mixing`, `smudge.mixing`), or nil when the engine has none.
    public var mixingPath: String?
    /// The dirty-brush toggle (`behavior.dirty`).
    public var dirty: Bool
    /// The multi-colour controls (`behavior.multicolor`; the panels show the brush gradient, `brush.paint`, instead).
    public var multicolor: Bool
    /// Load / Clean buttons and a swatch of what the brush carries.
    public var load: Bool
    /// The wet tool menu (`wet.tool`) and medium menu (`wet.medium`).
    public var wetTool = false
    /// The impasto tool menu (`impasto.tool`).
    public var impastoTool = false
    /// The particle menus: kind, render, ribbon pairs and the textured-dot stamps, order and rotation.
    public var particleMenus = false
    /// The sticker picker for the brush's stickers (`sticker.stamps`).
    public var stickerStamps = false
    /// The vortex direction menu (`vortex.direction`).
    public var vortexDirection = false
    /// Light paint: the "light follows pressure" toggle (`light.pressure`); the Light slider is in `sliders`.
    public var light = false
    /// Thin-film iridescence: whether the brush can lay a thin-film iridescent coat.
    public var iridescence = false
    /// Biopaint (`culture`): whether the brush can seed living mycelial ink.
    public var culture = false
}

/// The light paint slider (every engine that lays colour but sticker brushes; wet brushes when they paint).
private let LIGHT_SLIDER = s("light.amount", "Light", 0, 1, 0.01)

/// The vortex sliders (`vortex` engine and `wet` engine with `wet.tool == "vortex"`).
public let VORTEX_SLIDERS: [SliderControl] = [
    s("vortex.reach", "Reach", 1, 8, 0.1),
    s("vortex.turns", "Turns", 0.25, 6, 0.05),
    s("vortex.pull", "Pull", 0, 1, 0.01),
    s("vortex.ink", "Ink", 0, 1, 0.01),
    s("vortex.duration", "Duration", 0, 3, 0.1),
]

/// The water-ripple sliders (`ripple` engine).
public let RIPPLE_SLIDERS: [SliderControl] = [
    s("ripple.reach", "Reach", 1, 12, 0.1),
    s("ripple.amplitude", "Strength", 0, 1, 0.01),
    s("ripple.wavelength", "Wavelength", 0.3, 4, 0.05),
    s("ripple.damping", "Damping", 0, 1, 0.01),
    s("ripple.sheen", "Sheen", 0, 1, 0.01),
    s("ripple.duration", "Duration", 0, 3, 0.1),
]

/// The thin-film iridescence sliders (appended when `brush.iridescence` is set).
public let IRIDESCENCE_SLIDERS: [SliderControl] = [
    s("iridescence.thickness", "Film thickness (nm)", 100, 1000, 5),
    s("iridescence.pressureToThickness", "Pressure → thickness", 0, 1, 0.01),
    s("iridescence.ior", "Refractive index", 1.2, 2, 0.01),
    s("iridescence.contour", "Oil contours", 0, 1, 0.01),
    s("iridescence.settle", "Settle time (s)", 0, 10, 0.1),
]

/// The biopaint (`culture`) sliders (appended when `brush.culture` is set).
public let CULTURE_SLIDERS: [SliderControl] = [
    s("culture.reach", "Reach", 1, 100, 1),
    s("culture.branching", "Branching", 0, 1, 0.01),
    s("culture.wander", "Wander", 0, 1, 0.01),
    s("culture.appetite", "Appetite", 0, 1, 0.01),
    s("culture.digest", "Digest", 0, 1, 0.01),
    s("culture.fuse", "Fuse", 0, 1, 0.01),
    s("culture.thickness", "Thread width", 0.02, 0.5, 0.01),
    s("culture.glow", "Bioluminescence", 0, 1, 0.01),
]

private let PICKUP_SLIDERS: [SliderControl] = [
    s("behavior.pickup", "Pick-up", 0, 1, 0.01),
    s("behavior.mix", "Mix", 0, 1, 0.01),
]

public let GHOST_SLIDERS: [SliderControl] = [
    s("ghost.linger", "Linger", 0.5, 60, 0.5),
    s("ghost.smear", "Smear", 0, 1, 0.01),
]

public let MUTATION_SLIDERS: [SliderControl] = [
    s("mutation.settle", "Settle", 0.5, 10, 0.5),
    s("mutation.patience", "Patience", 5, 300, 5),
    s("mutation.fade", "Fade", 0.5, 10, 0.5),
]

public let ANTIMATTER_SLIDERS: [SliderControl] = [
    s("antimatter.blastRadius", "Blast size", 1, 6, 0.1),
    s("antimatter.blastSpacing", "Blast spacing", 0.5, 8, 0.1),
    s("antimatter.threshold", "Fuel threshold", 0, 1, 0.01),
    s("antimatter.invert", "Inversion", 0, 1, 0.01),
    s("antimatter.scorch", "Scorch", 0, 1, 0.01),
    s("antimatter.annihilate", "Annihilate", 0, 1, 0.01),
    s("antimatter.sparks", "Sparks", 0, 1, 0.01),
    s("antimatter.sparkReach", "Spark reach", 0.5, 8, 0.1),
    s("antimatter.crater", "Crater depth", 0, 1, 0.01),
    s("antimatter.duration", "Blast duration", 0, 2, 0.05),
]

/**
 * The controls the active brush's engine adds to the brush panel (nil for the eraser): blender
 * strength and blend distance; smudge strength and length; the Mixer Brush's pick-up, mix and load;
 * a dab brush's pick-up and mix ratios. Every engine but the eraser has an RGB / pigment choice; dab
 * and mixer brushes also have the dirty and multi-colour controls. Pick-up and mix always go through
 * `behavior`, which keeps a Mixer Brush's `mixer` block in sync.
 */
public func brushEngineControls(_ brush: PaintBrush) -> BrushEngineControls? {
    guard var c = engineControls(brush) else { return nil }
    let mut = brush.mutation != nil ? MUTATION_SLIDERS : []
    let wetPaint = brush.engine == "wet" && (brush.wet.tool == "paint" || brush.wet.tool == "vortex") && brush.ghost == nil && brush.mutation == nil
    if !(wetPaint || ["dab", "mixer", "particle", "bristle", "impasto", "antimatter", "vortex"].contains(brush.engine)) {
        c.sliders += mut
        return c
    }
    // Light paint: how much light the brush lays (and, for impasto, rim and clarity).
    let extra: [SliderControl] = brush.engine == "impasto" ? [s("impasto.rim", "Rim", 0, 1, 0.01), s("impasto.clarity", "Clarity", 0, 1, 0.01)] : []
    // Antimatter detonates paint: it lays no film and carries no spores. A vortex warps paint and carries none either.
    let canFilm = brush.engine != "antimatter"
    let canCulture = canFilm && brush.engine != "vortex"
    let film = canFilm && brush.iridescence != nil ? IRIDESCENCE_SLIDERS : []
    let cult = canCulture && brush.culture != nil ? CULTURE_SLIDERS : []
    c.sliders += mut + [LIGHT_SLIDER] + extra + film + cult
    c.light = true
    c.iridescence = canFilm
    c.culture = canCulture
    return c
}

private func engineControls(_ brush: PaintBrush) -> BrushEngineControls? {
    switch brush.engine {
    case "particle":
        var c = BrushEngineControls(title: "Particles", sliders: [
            s("particle.count", "Particles", 1, 64, 1),
            s("particle.size", "Mark size", 0, 1, 0.01),
            s("particle.spread", "Spread", 0, 1, 0.01),
            s("particle.stiffness", "Stiffness", 0, 1, 0.01),
            s("particle.damping", "Damping", 0, 1, 0.01),
            s("particle.speed", "Speed", 0, 1, 0.01),
            s("particle.gravity", "Gravity", -1, 1, 0.01),
            s("particle.life", "Life", 0, 1, 0.01),
            s("particle.interval", "Bead spacing", 0, 1, 0.01),
            s("particle.ribbonFill", "Ribbon fill", 0, 1, 0.01),
            s("particle.waveAmplitude", "Wave", 0, 1, 0.01),
            s("particle.waveLength", "Wavelength", 4, 400, 1),
            s("particle.waveSpeed", "Wave speed", 0, 1, 0.01),
            s("particle.wavePhaseJitter", "Wave scatter", 0, 1, 0.01),
        ], mixingPath: nil, dirty: false, multicolor: false, load: false)
        c.particleMenus = true
        return c
    case "bristle":
        return BrushEngineControls(title: "Bristles", sliders: [
            s("bristle.count", "Bristles", 3, 128, 1),
            s("bristle.stiffness", "Stiffness", 0, 1, 0.01),
            s("bristle.splay", "Splay", 0, 1, 0.01),
            s("bristle.thickness", "Bristle width", 0, 1, 0.01),
            s("bristle.load", "Load", 0, 1, 0.01),
            s("bristle.jitter", "Variation", 0, 1, 0.01),
        ], mixingPath: nil, dirty: false, multicolor: false, load: false)
    case "sticker":
        var c = BrushEngineControls(title: "Stickers", sliders: [
            s("sticker.density", "Density", 0, 1, 0.01),
            s("sticker.sizeJitter", "Size jitter", 0, 1, 0.01),
            s("sticker.rotationJitter", "Turn jitter", 0, 1, 0.01),
            s("sticker.scatter", "Scatter", 0, 2, 0.01),
            s("sticker.colorJitter", "Colour jitter", 0, 1, 0.01),
        ], mixingPath: nil, dirty: false, multicolor: false, load: false)
        c.stickerStamps = true
        return c
    case "antimatter":
        return BrushEngineControls(title: "Antimatter", sliders: ANTIMATTER_SLIDERS, mixingPath: nil, dirty: false, multicolor: false, load: false)
    case "scraper":
        return BrushEngineControls(title: "Scraper", sliders: [s("scraper.depth", "Scrape depth", 0, 1, 0.01), s("scraper.sharpness", "Blade sharpness", 0, 1, 0.01)], mixingPath: nil, dirty: false, multicolor: false, load: false)
    case "impasto":
        var c = BrushEngineControls(title: "Thick paint", sliders: [
            s("impasto.thickness", "Thickness", 0, 1, 0.01),
            s("impasto.sculpt", "Sculpt depth", 0, 1, 0.01),
            s("impasto.gloss", "Gloss", 0, 1, 0.01),
            s("impasto.metallic", "Metallic", 0, 1, 0.01),
            s("impasto.reflection", "Reflection", 0, 1, 0.01),
            s("impasto.refraction", "Refraction", 0, 1, 0.01),
            s("impasto.load", "Load", 0, 1, 0.01),
            s("impasto.thinner", "Thinner", 0, 1, 0.01),
            s("impasto.drag", "Drag", 0, 1, 0.01),
        ] + (brush.mutation != nil ? [] : PICKUP_SLIDERS), mixingPath: "behavior.mixing", dirty: brush.mutation == nil, multicolor: false, load: brush.mutation == nil)
        c.impastoTool = true
        return c
    case "wet":
        return wetControls(brush)
    case "vortex":
        var c = BrushEngineControls(title: "Vortex", sliders: VORTEX_SLIDERS, mixingPath: nil, dirty: false, multicolor: false, load: false)
        c.vortexDirection = true
        return c
    case "ripple":
        return BrushEngineControls(title: "Ripple", sliders: RIPPLE_SLIDERS, mixingPath: nil, dirty: false, multicolor: false, load: false)
    case "blender":
        return BrushEngineControls(title: "Blender", sliders: [s("blender.strength", "Strength", 0, 1, 0.01), s("blender.distance", "Blend distance", 0, 1, 0.01)], mixingPath: "blender.mixing", dirty: false, multicolor: false, load: false)
    case "smudge":
        return BrushEngineControls(title: "Smudge", sliders: [s("smudge.strength", "Strength", 0, 1, 0.01), s("smudge.length", "Length", 0, 1, 0.01)], mixingPath: "smudge.mixing", dirty: false, multicolor: false, load: false)
    case "mixer":
        return BrushEngineControls(title: "Mixer Brush", sliders: PICKUP_SLIDERS + [s("mixer.load", "Load", 0, 1, 0.01)], mixingPath: "behavior.mixing", dirty: true, multicolor: true, load: true)
    case "dab":
        let plain = brush.mutation == nil
        return BrushEngineControls(title: "Paint behaviour", sliders: plain ? PICKUP_SLIDERS : [], mixingPath: "behavior.mixing", dirty: plain, multicolor: plain, load: plain)
    default:
        return nil
    }
}

private func wetControls(_ brush: PaintBrush) -> BrushEngineControls {
    let tool = brush.wet.tool
    let ghost = tool == "paint" && (brush.ghost != nil || brush.mutation != nil)
    let sliders: [SliderControl]
    switch tool {
    case "paint":
        sliders = [
            s("wet.water", "Water", 0, 1, 0.01),
            s("wet.pigment", "Pigment", 0, 1, 0.01),
            s("wet.body", "Body (opacity)", 0, 1, 0.01),
            s("wet.rewet", "Re-wet", 0, 1, 0.01),
            s("wet.load", "Load", 0, 1, 0.01),
            s("wet.thinner", "Thinner", 0, 1, 0.01),
        ] + (brush.mutation != nil ? [s("ghost.smear", "Smear", 0, 1, 0.01)] : ghost ? GHOST_SLIDERS : PICKUP_SLIDERS)
    case "water":
        sliders = [s("wet.water", "Water", 0, 1, 0.01), s("wet.rewet", "Re-wet", 0, 1, 0.01)]
    case "vortex":
        sliders = [s("wet.water", "Water", 0, 1, 0.01), s("wet.rewet", "Re-wet", 0, 1, 0.01)] + VORTEX_SLIDERS
    default:
        sliders = [s("wet.strength", "Strength", 0, 1, 0.01)]
    }
    var c = BrushEngineControls(title: "Wet brush", sliders: sliders, mixingPath: tool == "paint" ? "behavior.mixing" : nil, dirty: tool == "paint" && !ghost, multicolor: false, load: tool == "paint" && !ghost)
    c.wetTool = true
    c.vortexDirection = tool == "vortex"
    return c
}

/// The multi-colour sliders for a mode: softness, and dabs per colour in `dab` mode.
public func multiColorSliders(_ mode: String) -> [SliderControl] {
    if mode == "off" { return [] }
    let soft = s("behavior.multicolor.softness", "Colour softness", 0, 1, 0.01)
    return mode == "dab" ? [soft, s("behavior.multicolor.length", "Dabs per colour", 1, 100, 1)] : [soft]
}
