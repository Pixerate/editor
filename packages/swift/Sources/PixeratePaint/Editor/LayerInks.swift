import PixerateRaster

/// The smart-ink and ferrofluid channels painted with a layer (`paint-editor/layer-inks.ts`). Strokes
/// that change several layers through their own driver (antimatter, ripple) have no twin strokes to
/// keep these in step with the paint, so the driver takes them with each target and returns the ones
/// it changed.
public struct LayerInks {
    public var fluor: TiledSurface?
    public var thermo: TiledSurface?
    public var chroma: TiledSurface?
    public var phosphor: TiledSurface?
    public var ferro: TiledSurface?

    public init(fluor: TiledSurface? = nil, thermo: TiledSurface? = nil, chroma: TiledSurface? = nil, phosphor: TiledSurface? = nil, ferro: TiledSurface? = nil) {
        self.fluor = fluor
        self.thermo = thermo
        self.chroma = chroma
        self.phosphor = phosphor
        self.ferro = ferro
    }

    /// A layer's ink and ferrofluid channels in `d`.
    init(_ d: PaintDocumentState, _ id: String) {
        self.init(fluor: d.fluor?.get(id), thermo: d.thermo?.get(id), chroma: d.chroma?.get(id), phosphor: d.phosphor?.get(id), ferro: d.ferro?.get(id))
    }
}

extension PaintDocumentState {
    /// Sets the ink channels present in `inks` on a layer (an emptied one is removed) and leaves the rest as they are.
    func settingInks(_ layerId: String, _ inks: LayerInks?) {
        guard let inks else { return }
        settingFluor(layerId, inks.fluor)
        settingThermo(layerId, inks.thermo)
        settingChroma(layerId, inks.chroma)
        settingPhosphor(layerId, inks.phosphor)
        settingFerro(layerId, inks.ferro, settings: ferroSettings?.get(layerId) ?? DEFAULT_FERRO)
    }
}
