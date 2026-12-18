// swift-tools-version: 6.0
// The Swift editors (#533). The manifest is at the repository root so the package can be used as a
// git dependency; its sources live under packages/swift/.
import PackageDescription

// Async code runs on its caller's executor (as JavaScript's does), so editors, histories and tool
// registries, which are not Sendable, can be used from async tool handlers without hopping actors.
let settings: [SwiftSetting] = [.enableUpcomingFeature("NonisolatedNonsendingByDefault")]

let package = Package(
    name: "Pixerate",
    platforms: [.macOS(.v14), .iOS(.v17)],
    products: [
        .library(name: "PixerateCore", targets: ["PixerateCore"]),
        .library(name: "PixerateCoreUI", targets: ["PixerateCoreUI"]),
        .library(name: "PixerateColor", targets: ["PixerateColor"]),
        .library(name: "PixerateColorUI", targets: ["PixerateColorUI"]),
        .library(name: "PixerateContracts", targets: ["PixerateContracts"]),
        .library(name: "PixerateRaster", targets: ["PixerateRaster"]),
        .library(name: "PixeratePaint", targets: ["PixeratePaint"]),
        .library(name: "PixerateConformance", targets: ["PixerateConformance"]),
        .library(name: "PixeratePaintUI", targets: ["PixeratePaintUI"]),
        .library(name: "PixerateMarkdown", targets: ["PixerateMarkdown"]),
        .library(name: "PixerateMarkdownTools", targets: ["PixerateMarkdownTools"]),
        .library(name: "PixerateGeometry", targets: ["PixerateGeometry"]),
        .library(name: "PixerateVector", targets: ["PixerateVector"]),
        .library(name: "PixerateVectorUI", targets: ["PixerateVectorUI"]),
        .library(name: "PixerateChart", targets: ["PixerateChart"]),
        .library(name: "PixerateChartUI", targets: ["PixerateChartUI"]),
    ],
    targets: [
        // Foundation only: no SwiftUI, AppKit or UIKit (the UI targets are the only ones that import them).
        .target(name: "PixerateCore", path: "packages/swift/Sources/PixerateCore", swiftSettings: settings),
        // Shared SwiftUI views over PixerateCore: the MCP server settings (`MCPAgentServerSettingsView`)
        // for an `MCPAppBridge`.
        .target(name: "PixerateCoreUI", dependencies: ["PixerateCore"], path: "packages/swift/Sources/PixerateCoreUI", swiftSettings: settings),
        // Headless colour math, OKLab/OKLCH gamut mapping, perceptual naming, harmony, mixing,
        // creative suggestions, picker state and gradient line sampling. Foundation only.
        .target(name: "PixerateColor", path: "packages/swift/Sources/PixerateColor", swiftSettings: settings),
        // Native SwiftUI Luminous Color Orb, delayed suggestions tray and standalone/inline
        // gradient stop bar over PixerateColor. Zero external visual-effects dependency.
        .target(name: "PixerateColorUI", dependencies: ["PixerateColor"], path: "packages/swift/Sources/PixerateColorUI", swiftSettings: settings),
        // The @pixerate/conformance files (contracts and recorded scenarios), bundled as they are.
        .target(
            name: "PixerateContracts",
            path: "packages/conformance",
            exclude: ["README.md", "package.json"],
            sources: ["swift"],
            resources: [.copy("domains"), .copy("schema")],
            swiftSettings: settings
        ),
        // The raster module (`raster/` in the TS core): tiled surfaces, blend modes, the layer
        // compositor, layer effects, transforms and the PNG / zlib codec. Foundation only.
        .target(name: "PixerateRaster", dependencies: ["PixerateCore"], path: "packages/swift/Sources/PixerateRaster", swiftSettings: settings),
        // The paint editor (`paint-editor`, `paint` and `brushes` in the TS core) on the raster module.
        // `Generated/` is written by scripts/gen-swift.mjs from the paint contracts.
        .target(name: "PixeratePaint", dependencies: ["PixerateCore", "PixerateContracts", "PixerateRaster", "PixerateGeometry", "PixerateConformance", "PixerateWetKernel"], path: "packages/swift/Sources/PixeratePaint", swiftSettings: settings),
        // The wet-media step on four cells at a time, in C with clang vector extensions (the Swift
        // compiler made the same SIMD code lane by lane). Bit-exact with `wetStepSlot`; used by
        // `PixeratePaint` only.
        .target(name: "PixerateWetKernel", path: "packages/swift/Sources/PixerateWetKernel"),
        // The paint editor's SwiftUI views (`PaintEditorView`, the canvas and panels) and their view
        // model on `PaintEditorController`. The only paint target that imports SwiftUI (AppKit / UIKit
        // for pen and trackpad input, behind `#if canImport`).
        .target(name: "PixeratePaintUI", dependencies: ["PixeratePaint", "PixerateCore", "PixerateRaster"], path: "packages/swift/Sources/PixeratePaintUI", swiftSettings: settings),
        // The Markdown engine shared with Swash (#546): CommonMark + GFM parser, HTML renderer and
        // HTML → Markdown converter, code highlighter, and the AST formatting and editing commands.
        // Foundation only, with no dependency on the other targets, so apps can take it on its own.
        .target(name: "PixerateMarkdown", path: "packages/swift/Sources/PixerateMarkdown", swiftSettings: settings),
        // Agent tools for a Markdown text (#609), with the web Markdown tools' names, schemas and
        // results: the rich-text tools, the format commands through `createCommandToolProvider`, and
        // text mechanics. A separate target, so the engine keeps no dependency on PixerateCore.
        .target(name: "PixerateMarkdownTools", dependencies: ["PixerateMarkdown", "PixerateCore", "PixerateRaster"], path: "packages/swift/Sources/PixerateMarkdownTools", swiftSettings: settings),
        // The vector editor's path operations (`canvas/pathops`, `curveFit`, `shapeGeometry` and
        // `polygonBoolean` in the TS core): Bézier maths, curve booleans, stroke outlines, the planar
        // map, Pathfinder and curve fitting, bit-exact with the TS. Foundation only.
        .target(name: "PixerateGeometry", dependencies: ["PixerateCore", "PixerateRaster"], path: "packages/swift/Sources/PixerateGeometry", swiftSettings: settings),
        // The vector editor (`vector/` in the TS core): the document model and core geometry (JSON round
        // trips that keep key order and unknown members, anchors ↔ Bézier, bounds, transforms, anchor
        // edits, shape builders), the controller, its commands (metadata from the contracts) and the
        // conformance host. Foundation only.
        .target(name: "PixerateVector", dependencies: ["PixerateCore", "PixerateContracts", "PixerateGeometry", "PixerateRaster", "PixerateConformance", "PixeratePaint"], path: "packages/swift/Sources/PixerateVector", swiftSettings: settings),
        // The vector editor's SwiftUI views (`VectorEditorView`, the canvas, toolbar and panels), the
        // CoreGraphics scene renderer, the canvas input (`VectorCanvasGesture`), the CoreText text
        // shaper and `VectorEditorModel`. The only vector target that imports SwiftUI (AppKit / UIKit
        // for pointer, trackpad and Pencil input, behind `#if canImport`).
        .target(name: "PixerateVectorUI", dependencies: ["PixerateVector", "PixerateGeometry", "PixerateCore", "PixeratePaint"], path: "packages/swift/Sources/PixerateVectorUI", swiftSettings: settings),
        // The chart editor (`chart/` and `chart-maps/` in the TS core): the chart spec, number formats,
        // scales, statistics, trendlines, error bars, presets, recommendations, summaries, trees,
        // Sankey links and maps. Foundation only.
        .target(name: "PixerateChart", dependencies: ["PixerateCore", "PixerateContracts", "PixerateRaster", "PixerateConformance"], path: "packages/swift/Sources/PixerateChart", swiftSettings: settings),
        // The chart editor's SwiftUI views (`ChartEditorView`, `ChartView` and `ChartInspectorView`),
        // CoreGraphics PNG rasterizer, CoreText text measurement, and `ChartEditorModel`.
        .target(name: "PixerateChartUI", dependencies: ["PixerateChart", "PixerateCore", "PixerateRaster"], path: "packages/swift/Sources/PixerateChartUI", swiftSettings: settings),
        // Replays the recorded scenarios against a Swift editor and compares the results.
        .target(name: "PixerateConformance", dependencies: ["PixerateCore", "PixerateContracts"], path: "packages/swift/Sources/PixerateConformance", swiftSettings: settings),
        .testTarget(
            name: "PixerateCoreTests",
            dependencies: ["PixerateCore", "PixerateContracts"],
            path: "packages/swift/Tests/PixerateCoreTests",
            resources: [.copy("Fixtures")],
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateColorTests",
            dependencies: ["PixerateColor"],
            path: "packages/swift/Tests/PixerateColorTests",
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateRasterTests",
            dependencies: ["PixerateRaster", "PixerateCore"],
            path: "packages/swift/Tests/PixerateRasterTests",
            resources: [.copy("Fixtures")],
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixeratePaintTests",
            dependencies: ["PixeratePaint", "PixerateContracts", "PixerateCore", "PixerateConformance", "PixerateRaster"],
            path: "packages/swift/Tests/PixeratePaintTests",
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixeratePaintUITests",
            dependencies: ["PixeratePaintUI", "PixeratePaint", "PixerateCore", "PixerateRaster"],
            path: "packages/swift/Tests/PixeratePaintUITests",
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateMarkdownTests",
            dependencies: ["PixerateMarkdown", "PixerateContracts"],
            path: "packages/swift/Tests/PixerateMarkdownTests",
            resources: [.copy("Fixtures")],
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateMarkdownToolsTests",
            dependencies: ["PixerateMarkdownTools", "PixerateMarkdown", "PixerateCore", "PixerateRaster", "PixerateContracts"],
            path: "packages/swift/Tests/PixerateMarkdownToolsTests",
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateVectorTests",
            dependencies: ["PixerateVector", "PixerateGeometry", "PixerateCore", "PixerateRaster", "PixerateContracts", "PixerateConformance", "PixeratePaint"],
            path: "packages/swift/Tests/PixerateVectorTests",
            resources: [.copy("Fixtures")],
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateVectorUITests",
            dependencies: ["PixerateVectorUI", "PixerateVector", "PixerateGeometry", "PixerateCore"],
            path: "packages/swift/Tests/PixerateVectorUITests",
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateGeometryTests",
            dependencies: ["PixerateGeometry", "PixerateCore"],
            path: "packages/swift/Tests/PixerateGeometryTests",
            resources: [.copy("Fixtures")],
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateChartTests",
            dependencies: ["PixerateChart", "PixerateCore", "PixerateRaster", "PixerateContracts", "PixerateConformance"],
            path: "packages/swift/Tests/PixerateChartTests",
            resources: [.copy("Fixtures")],
            swiftSettings: settings
        ),
        .testTarget(
            name: "PixerateChartUITests",
            dependencies: ["PixerateChartUI", "PixerateChart", "PixerateCore", "PixerateRaster", "PixerateContracts"],
            path: "packages/swift/Tests/PixerateChartUITests",
            swiftSettings: settings
        ),
    ]
)
