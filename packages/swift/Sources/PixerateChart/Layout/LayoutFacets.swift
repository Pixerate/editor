// Small multiples (#567), ported from packages/core/src/chart/layout-facets.ts: a bar, line or area
// chart drawn as a grid of matching panels, one per series or per category. Each panel is an
// ordinary cartesian layout in its own rectangle; marks are keyed `facet-<panel>-…` and keep
// targets in the whole chart's terms.
import Foundation
import PixerateCore
import PixerateRaster

/// The narrowest panel the automatic grid lays out, px (fewer panels go in a row below it).
public let CHART_FACET_MIN_WIDTH = 140.0
/// The shortest panel that reads well, title included, px (shorter ones warn `panels-small`).
public let CHART_FACET_MIN_HEIGHT = 90.0
private let FACET_GAP_X = 16.0
private let FACET_GAP_Y = 14.0

/// Why the chart's `facet` cannot be drawn (it is then drawn as one chart), or nil.
public func chartFacetProblem(_ spec: ChartSpec, _ visible: [ChartSeries]) -> String? {
    guard let facet = spec.facet else { return nil }
    if !CHART_FACET_TYPES.contains(spec.type) { return "small multiples split bar, line and area charts; this is a \(spec.type.rawValue) chart." }
    if facet.by == .series && visible.count < 2 { return "small multiples by series need at least two visible series; this chart has \(visible.count)." }
    if facet.by == .category && spec.categories.count < 2 { return "small multiples by category need at least two categories; this chart has \(spec.categories.count)." }
    return nil
}

/// The panel names in order: the visible series' names, or the categories.
public func chartFacetPanelNames(_ spec: ChartSpec, _ by: ChartFacetBy) -> [String] {
    by == .series ? spec.series.filter { !($0.hidden ?? false) }.map(\.name) : spec.categories
}

/// The grid for `count` panels in a `width`-wide area (see `chartFacetGrid` in the TypeScript core).
public func chartFacetGrid(_ count: Int, _ columns: Int?, _ width: Double) -> (columns: Int, rows: Int, narrowed: Bool) {
    let n = Swift.max(1, count)
    let fit = Swift.max(1, Int(floor((width + FACET_GAP_X) / (CHART_FACET_MIN_WIDTH + FACET_GAP_X))))
    var cols: Int
    var narrowed = false
    if let columns {
        cols = Swift.min(columns, n)
        if cols > fit {
            cols = fit
            narrowed = true
        }
    } else {
        cols = Swift.min(n, fit)
        let rows = (n + cols - 1) / cols
        cols = (n + rows - 1) / rows
    }
    return (cols, (n + cols - 1) / cols, narrowed)
}

private struct FacetPanel {
    var title: String
    var fill: String
    var target: ChartSelection
    var spec: ChartSpec
    /// By category: the category this panel shows (its index 0); by series: -1.
    var category: Int
    var seriesId: String?
    var secondary: Bool
}

extension ChartMark {
    /// The mark with another key.
    func withKey(_ key: String) -> ChartMark {
        switch self {
        case .rect(var m): m.key = key; return .rect(m)
        case .path(var m): m.key = key; return .path(m)
        case .circle(var m): m.key = key; return .circle(m)
        case .line(var m): m.key = key; return .line(m)
        case .text(var m): m.key = key; return .text(m)
        }
    }
}

/// One category of a series, as a one-category series (index `i` becomes 0).
private func sliceSeries(_ s: ChartSeries, _ i: Int, _ color: String) -> ChartSeries {
    var out = s
    out.color = color
    out.values = [i < s.values.count ? s.values[i] : nil]
    out.x = nil
    out.sizes = nil
    out.trendlines = nil
    out.xErrorBars = nil
    if let pc = s.pointColors { out.pointColors = [i < pc.count ? pc[i] : nil] }
    if let co = s.callouts { out.callouts = [i < co.count ? co[i] : nil] }
    if var e = s.errorBars {
        // Standard deviation and error are of the whole series, which one category cannot show.
        if e.type == .stddev || e.type == .stderr {
            out.errorBars = nil
        } else {
            if let plus = e.plus { e.plus = [i < plus.count ? plus[i] : nil] }
            if let minus = e.minus { e.minus = [i < minus.count ? minus[i] : nil] }
            out.errorBars = e
        }
    }
    return out
}

private func facetPanels(_ ctx: LayoutCtx, _ visible: [ChartSeries]) -> [FacetPanel] {
    let spec = ctx.spec
    func sub(_ series: [ChartSeries], _ categories: [String]) -> ChartSpec {
        var s = spec
        s.facet = nil
        s.title = ""
        s.subtitle = ""
        s.note = ""
        s.highlight = []
        s.legend = ChartLegend(show: false, position: .top)
        s.varyColors = false
        s.categories = categories
        s.series = series
        return s
    }
    if spec.facet!.by == .series {
        return visible.map { s in
            let color = chartSeriesColor(spec, spec.series.firstIndex(where: { $0.id == s.id }) ?? 0)
            var one = s
            one.axis = nil
            one.color = color
            return FacetPanel(title: s.name, fill: color, target: .series(seriesId: s.id), spec: sub([one], spec.categories), category: -1, seriesId: s.id, secondary: s.axis == .secondary)
        }
    }
    return spec.categories.enumerated().map { i, c in
        FacetPanel(
            title: c,
            fill: ctx.theme.text,
            target: .category(index: i),
            spec: sub(spec.series.enumerated().map { si, s in sliceSeries(s, i, chartSeriesColor(spec, si)) }, [c]),
            category: i,
            seriesId: nil,
            secondary: false
        )
    }
}

/// The chart's selection as the panel sees it (nil when it is about another panel).
private func toPanel(_ selection: ChartSelection?, _ panel: FacetPanel) -> ChartSelection? {
    guard let selection else { return nil }
    if panel.category < 0 {
        switch selection {
        case .series(let id), .point(let id, _), .trendline(let id, _):
            return id == panel.seriesId ? selection : nil
        default:
            return selection
        }
    }
    switch selection {
    case .point(let id, let index): return index == panel.category ? .point(seriesId: id, index: 0) : nil
    case .category(let index): return index == panel.category ? .category(index: 0) : nil
    default: return selection
    }
}

/// A panel's mark target in the whole chart's terms.
private func fromPanel(_ target: ChartSelection, _ panel: FacetPanel) -> ChartSelection {
    if panel.category < 0 { return target }
    switch target {
    case .point(let id, _): return .point(seriesId: id, index: panel.category)
    case .category: return .category(index: panel.category)
    default: return target
    }
}

private struct FacetDomains {
    var y: ChartDomainBounds?
    var y2: ChartDomainBounds?
}

/// Lays the chart's `facet` out as a grid of panels in `area` (see `layoutFacets` in the TypeScript core).
internal func layoutFacets(_ ctx: LayoutCtx, _ area: ChartRect, _ visible: [ChartSeries]) -> FamilyResult {
    let spec = ctx.spec
    let theme = ctx.theme
    let fs = ctx.fs
    let facet = spec.facet!
    let horizontal = spec.orientation == .horizontal
    let panels = facetPanels(ctx, visible)
    let n = panels.count
    let grid = chartFacetGrid(n, facet.columns, area.width)
    let cols = grid.columns
    let rows = grid.rows
    if grid.narrowed, let asked = facet.columns {
        let need = Double(asked) * CHART_FACET_MIN_WIDTH + Double(asked - 1) * FACET_GAP_X
        ctx.warn(.panelsSmall, "\(asked) panels per row need \(JSONValue.jsString(need)) px and the chart is \(JSONValue.jsString(JS.round(area.width))) px wide, so they are drawn \(cols) per row.")
    }
    let pw = (area.width - FACET_GAP_X * Double(cols - 1)) / Double(cols)
    let ph = (area.height - FACET_GAP_Y * Double(rows - 1)) / Double(rows)
    if ph < CHART_FACET_MIN_HEIGHT {
        ctx.warn(.panelsSmall, "Each panel is \(JSONValue.jsString(JS.round(pw))) × \(JSONValue.jsString(JS.round(ph))) px, too small to read (aim for \(JSONValue.jsString(CHART_FACET_MIN_WIDTH)) × \(JSONValue.jsString(CHART_FACET_MIN_HEIGHT)) or more): make the chart taller, put more panels in a row, or split fewer series.")
    }
    let titleH = JS.round(fs * 1.6)
    func cell(_ p: Int) -> (row: Int, col: Int, x: Double, y: Double) {
        let r = p / cols
        let c = p % cols
        return (r, c, area.x + Double(c) * (pw + FACET_GAP_X), area.y + Double(r) * (ph + FACET_GAP_Y))
    }
    func rectOf(_ p: Int) -> ChartRect {
        let c = cell(p)
        return ChartRect(x: c.x, y: c.y + titleH, width: pw, height: Swift.max(1, ph - titleH))
    }
    func run(_ panel: FacetPanel, _ rect: ChartRect, _ domains: FacetDomains?, quiet: Bool) -> (marks: [ChartMark], result: FamilyResult) {
        var options = ctx.options
        options.valueDomain = domains?.y
        options.valueDomain2 = domains?.y2
        options.readout = nil
        let sub = LayoutCtx(
            spec: panel.spec,
            options: options,
            theme: theme,
            measure: ctx.measure,
            fs: fs,
            width: ctx.width,
            height: ctx.height,
            marks: [],
            warnings: [],
            selection: toPanel(ctx.selection, panel)
        )
        let result = layoutCartesian(sub, rect, panel.spec.series.filter { !($0.hidden ?? false) })
        if result.plot.width > 0 { drawCallouts(sub, result.plot) }
        if !quiet {
            for w in sub.warnings { ctx.warn(w.code, w.message) }
        }
        return (sub.marks, result)
    }

    // One value range for every panel: the union of each panel's own (per axis).
    var shared: (primary: FacetDomains, secondary: FacetDomains)? = nil
    if facet.sharedY {
        func union(_ into: ChartDomainBounds?, _ d: (Double, Double)?) -> ChartDomainBounds? {
            guard let d, d.0.isFinite, d.1.isFinite else { return into }
            guard let into else { return ChartDomainBounds(min: d.0, max: d.1) }
            return ChartDomainBounds(min: Swift.min(into.min, d.0), max: Swift.max(into.max, d.1))
        }
        var primary = FacetDomains()
        var secondary = FacetDomains()
        for (p, panel) in panels.enumerated() {
            let result = run(panel, rectOf(p), nil, quiet: true).result
            if panel.secondary {
                secondary.y = union(secondary.y, result.valueScale?.domain)
                secondary.y2 = union(secondary.y2, result.valueScale2?.domain)
            } else {
                primary.y = union(primary.y, result.valueScale?.domain)
                primary.y2 = union(primary.y2, result.valueScale2?.domain)
            }
        }
        shared = (primary, secondary)
    }

    var percent = false
    for (p, panel) in panels.enumerated() {
        let c = cell(p)
        let domains = shared.map { panel.secondary ? $0.secondary : $0.primary }
        let (marks, result) = run(panel, rectOf(p), domains, quiet: false)
        if result.percent == true { percent = true }
        let bottom = p + cols >= n
        let catEdge = horizontal ? c.col == 0 : bottom
        let valueEdge = horizontal ? bottom : c.col == 0
        let title = truncate(panel.title, pw, fs, ctx.measure)
        let selected = ctx.isSelected(panel.target)
        let tx = result.plot.width > 0 ? result.plot.x : c.x
        ctx.marks.append(.text(
            key: "facet-\(p)-title",
            role: .facetTitle,
            x: tx,
            y: c.y,
            text: title,
            anchor: .start,
            baseline: .top,
            size: fs,
            weight: 600,
            fill: panel.fill,
            target: panel.target,
            selected: selected
        ))
        if selected {
            ctx.outline("facet-\(p)-title-selection", ChartRect(x: tx - 4, y: c.y - 3, width: ctx.measure(title, fs, 600) + 8, height: fs * 1.25 + 6))
        }
        for m in marks {
            // A category panel's title already names its one category.
            if (!catEdge || panel.category >= 0) && m.key.hasPrefix("tick-x-") { continue }
            if !catEdge && m.key == "axis-title-x" { continue }
            if !valueEdge && m.key == "axis-title-y" { continue }
            var out = m.withKey("facet-\(p)-\(m.key)")
            if let t = m.target { out.target = fromPanel(t, panel) }
            ctx.marks.append(out)
        }
    }
    return FamilyResult(plot: area, percent: percent)
}
