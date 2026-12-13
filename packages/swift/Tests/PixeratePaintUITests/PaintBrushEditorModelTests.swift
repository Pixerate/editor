import CoreGraphics
import ImageIO
import PixerateCore
import PixeratePaint
import PixerateRaster
import UniformTypeIdentifiers
import XCTest
@testable import PixeratePaintUI

/// The brush editor (`PaintBrushEditor`): sections for the active brush, edits through `setBrushSpec`, Save as.
@MainActor
final class PaintBrushEditorModelTests: XCTestCase {
    private func control(_ model: PaintEditorModel, _ path: String) -> BrushEditorControl? {
        model.brushEditorSectionList.flatMap(\.controls).first { $0.path == path }
    }

    func testSectionsFollowTheActiveBrush() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        XCTAssertEqual(model.brushEditorSectionList.first?.id, "medium")
        XCTAssertNotNil(control(model, "tip.size"))
        XCTAssertEqual(control(model, "glitter")?.value, .bool(false))
        XCTAssertNil(model.brushEditorScopeNote)
        model.selectBrush("velvet")
        XCTAssertEqual(control(model, "flock")?.value, .bool(true))
        XCTAssertNotNil(control(model, "flock.sheen"))
    }

    /// A small opaque test image (a dark disc on white) as PNG or JPEG bytes.
    private func image(_ type: UTType, size: Int = 48) throws -> Data {
        var px = [UInt8](repeating: 255, count: size * size * 4)
        for y in 0..<size { for x in 0..<size {
            let dx = Double(x - size / 2), dy = Double(y - size / 2)
            if dx * dx + dy * dy < Double(size * size) / 9 { let i = (y * size + x) * 4; px[i] = 20; px[i + 1] = 30; px[i + 2] = 40 }
        } }
        if type == .png { return Data(encodePng(size, size, px)) }
        let provider = try XCTUnwrap(CGDataProvider(data: Data(px) as CFData))
        let cg = try XCTUnwrap(CGImage(width: size, height: size, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: size * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent))
        let out = NSMutableData()
        let dest = try XCTUnwrap(CGImageDestinationCreateWithData(out as CFMutableData, type.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(dest, cg, nil)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
        return out as Data
    }

    func testAnAddedImageBecomesTheTipOrTheGrainWithoutAnUndoStep() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let undo = model.undoLabel
        let ref = try XCTUnwrap(model.addBrushImage(try image(.png), fileName: "Leaf scan.PNG", as: .tip))
        XCTAssertEqual(ref, "source:leaf-scan")
        XCTAssertEqual(model.controller.brushLibrary.listSources().first { $0.id == "leaf-scan" }?.name, "Leaf scan")
        XCTAssertEqual(model.brushSpec?["tip"]?.objectValue?["shape"], .string("stamp"))
        XCTAssertEqual(model.brushSpec?["tip"]?.objectValue?["stamps"], .array([.string(ref)]))
        XCTAssertEqual(model.undoLabel, undo)
        // A JPEG is converted to PNG and becomes the grain.
        let grain = try XCTUnwrap(model.addBrushImage(try image(.jpeg), fileName: "paper.jpg", as: .grain))
        XCTAssertEqual(grain, "source:paper")
        XCTAssertEqual(model.brushSpec?["tip"]?.objectValue?["grain"]?.objectValue?["source"], .string(grain))
        // The editor offers both as sources now.
        XCTAssertTrue(model.brushEditorSources.contains { $0.id == "paper" })
    }

    func testAnImageThatCannotBeReadLeavesTheBrushAndLibraryAsTheyWere() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let before = model.brushSpec
        let sources = model.controller.brushLibrary.listSources().count
        XCTAssertNil(model.addBrushImage(Data("not an image".utf8), fileName: "notes.txt", as: .tip))
        XCTAssertEqual(model.error, "The file is not an image this device can read; pick a PNG, JPEG or HEIC image.")
        XCTAssertEqual(model.brushSpec, before)
        XCTAssertEqual(model.controller.brushLibrary.listSources().count, sources)
        // A broken PNG is refused by the library with its own reason.
        XCTAssertNil(model.addBrushImage(Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3]), fileName: "broken.png", as: .grain))
        XCTAssertEqual(model.error?.hasPrefix("The image can't be read as a PNG"), true)
        XCTAssertEqual(model.brushSpec, before)
    }

    func testAMissingFileReportsItsName() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        XCTAssertNil(model.addBrushImage(at: URL(fileURLWithPath: "/nonexistent/leaf.png"), as: .tip))
        XCTAssertEqual(model.error?.hasPrefix("The file \"leaf.png\" could not be read"), true)
    }

    func testSourceNamesComeFromTheFileName() {
        XCTAssertEqual(brushSourceName(fileName: "Leaf scan.PNG"), "Leaf scan")
        XCTAssertEqual(brushSourceName(fileName: "photo.heic"), "photo")
        XCTAssertEqual(brushSourceName(fileName: ".png"), "Image")
        XCTAssertEqual(brushSourceName(fileName: nil), "Image")
    }

    func testEditsApplyToTheBrushWithoutAnUndoStep() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let undo = model.undoLabel
        XCTAssertEqual(model.setBrushEditorValue("tip.size", .number(42)), [])
        XCTAssertEqual(model.brush.tip.size, 42)
        XCTAssertEqual(model.brush.id, "ink-pen")
        model.setBrushEditorValue("glitter", .bool(true))
        XCTAssertNotNil(model.brushSpec?["glitter"])
        XCTAssertNotNil(control(model, "glitter.amount"))
        XCTAssertNotNil(model.brushEditorSectionList.first { $0.id == "specialty" }?.controls.first { $0.path == "glitter" }?.hint)
        model.setBrushEditorValue("glitter", .bool(false))
        XCTAssertNil(model.brushSpec?["glitter"])
        XCTAssertEqual(model.undoLabel, undo)
    }

    func testClampedValuesReportTheirProblems() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let problems = model.setBrushEditorValue("tip.size", .number(100000))
        XCTAssertFalse(problems.isEmpty)
        XCTAssertNotNil(model.error)
        XCTAssertEqual(model.brush.tip.size, MAX_BRUSH_SIZE)
    }

    func testSaveAsKeepsTheEditedBrushInTheLibrary() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        model.setBrushEditorValue("tip.size", .number(33))
        XCTAssertEqual(model.saveBrushAs("My Fat Pen!"), "my-fat-pen")
        XCTAssertEqual(model.brush.id, "my-fat-pen")
        XCTAssertEqual(model.brush.tip.size, 33)
        XCTAssertTrue(model.brushes.contains { $0.id == "my-fat-pen" })
        XCTAssertNil(model.saveBrushAs("   "))
        XCTAssertEqual(brushIdFromName("  --Hello, World--  "), "hello-world")
    }

    // MARK: Preview stroke (#1110)

    func testThePreviewRedrawsAfterAnEdit() async throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        let key = model.brushPreviewKey
        let first = await model.renderBrushPreview()
        XCTAssertEqual(first?.width, 240)
        XCTAssertEqual(first?.height, 64)
        model.setBrushEditorValue("tip.size", .number(30))
        XCTAssertNotEqual(model.brushPreviewKey, key, "an edit changes what the preview depends on")
        let second = await model.renderBrushPreview()
        XCTAssertNotEqual(first?.dataProvider?.data as Data?, second?.dataProvider?.data as Data?)
    }

    func testThePreviewUsesTheBrushsOwnColour() throws {
        let model = try PaintEditorModel(controller: PaintEditorController(width: 120, height: 80))
        model.selectBrush("ink-pen")
        XCTAssertEqual(model.brushPreviewColor, model.color)
        model.setBrushEditorValue("colour.default", .string("#336699"))
        XCTAssertEqual(model.brushPreviewColor, "#336699")
    }

    func testARunningPreviewKeepsTheBrushItStartedWith() throws {
        let c = try PaintEditorController(width: 120, height: 80)
        _ = try c.setBrushFacets(id: "ink-pen")
        let job = c.brushPreviewJob(width: 120, height: 40)
        let before = try job()
        var spec = try XCTUnwrap(c.getBrushSpec())
        var tip: JSONObject = spec["tip"]?.objectValue ?? [:]
        tip["size"] = .number(30)
        spec["tip"] = .object(tip)
        _ = try c.setBrushSpec(spec)
        XCTAssertEqual(try job().data, before.data, "the job took the brush when it was made")
        XCTAssertNotEqual(try c.brushPreviewJob(width: 120, height: 40)().data, before.data)
    }
}
