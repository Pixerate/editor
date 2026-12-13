import Foundation
import PixerateCore
#if canImport(ImageIO)
import ImageIO
import UniformTypeIdentifiers
#endif

/**
 * Picked images as brush sources (`imageFileToPngDataUrl` and `addBrushSourceFromFile` in
 * `brushes/ui.ts`): the brush editor's "Add image tip…" and "Add grain image…" read a file or
 * photo with these and apply the source with `withBrushSource`.
 */

private let PNG_SIGNATURE: [UInt8] = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]

/**
 * An image's bytes as PNG: a PNG as it is; any other image ImageIO reads (JPEG, HEIC, WebP, TIFF…)
 * drawn once and encoded as PNG. Throws a `BrushSourceError` saying what is wrong when the data is
 * not an image, or has more than `MAX_BRUSH_SOURCE_INPUT_PIXELS` pixels.
 */
public func brushSourcePNG(_ data: Data) throws -> [UInt8] {
    let bytes = [UInt8](data)
    if bytes.count >= 8 && Array(bytes.prefix(8)) == PNG_SIGNATURE { return bytes }
    #if canImport(ImageIO)
    guard let source = CGImageSourceCreateWithData(data as CFData, nil), CGImageSourceGetCount(source) > 0 else {
        throw BrushSourceError("The file is not an image this device can read; pick a PNG, JPEG or HEIC image.")
    }
    if let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
       let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int, w * h > MAX_BRUSH_SOURCE_INPUT_PIXELS {
        throw BrushSourceError("The image is \(w)×\(h) pixels; pick one of at most \(MAX_BRUSH_SOURCE_INPUT_PIXELS) pixels (it is scaled down to \(MAX_BRUSH_SOURCE_SIZE) px anyway).")
    }
    let options: [CFString: Any] = [kCGImageSourceShouldCache: false, kCGImageSourceCreateThumbnailWithTransform: true]
    guard let image = CGImageSourceCreateImageAtIndex(source, 0, options as CFDictionary) else {
        throw BrushSourceError("The image could not be decoded; pick a PNG, JPEG or HEIC image.")
    }
    let out = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(out as CFMutableData, UTType.png.identifier as CFString, 1, nil) else {
        throw BrushSourceError("The image could not be converted to PNG.")
    }
    CGImageDestinationAddImage(dest, image, nil)
    guard CGImageDestinationFinalize(dest) else { throw BrushSourceError("The image could not be converted to PNG.") }
    return [UInt8](out as Data)
    #else
    throw BrushSourceError("Only PNG images can be read here; convert the image to PNG.")
    #endif
}

/// A source name from a file name: without its extension, trimmed, or "Image".
public func brushSourceName(fileName: String?) -> String {
    guard let fileName else { return "Image" }
    let stem = fileName.replacingOccurrences(of: #"\.[a-z0-9]+$"#, with: "", options: [.regularExpression, .caseInsensitive])
    let trimmed = stem.trimmingCharacters(in: .whitespacesAndNewlines)
    return trimmed.isEmpty ? "Image" : trimmed
}

/**
 * Adds an image to the library as a source, named after `fileName` unless `name` is given, as the
 * brush editor's "Add image" does. Returns the stored source, its `source:<id>` ref and what
 * reading it changed. Nothing is added when it throws.
 */
public func addBrushSource(_ library: BrushLibrary, imageData: Data, fileName: String? = nil, name: String? = nil, channel: String? = nil) throws -> (result: AddBrushSourceResult, ref: String) {
    let given = name?.trimmingCharacters(in: .whitespacesAndNewlines)
    let sourceName = (given?.isEmpty == false ? given : nil) ?? brushSourceName(fileName: fileName)
    let png = try brushSourcePNG(imageData)
    let result = try library.addSource(BrushSourceInput(name: sourceName, bytes: png, channel: channel, origin: fileName))
    return (result, brushSourceRef(result.source.id))
}

/// `addBrushSource` from a file (a picked file's URL, read inside its security scope when it has one).
public func addBrushSource(_ library: BrushLibrary, imageAt url: URL, name: String? = nil, channel: String? = nil) throws -> (result: AddBrushSourceResult, ref: String) {
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    let data: Data
    do { data = try Data(contentsOf: url) } catch { throw BrushSourceError("The file \"\(url.lastPathComponent)\" could not be read (\(error.localizedDescription)).") }
    return try addBrushSource(library, imageData: data, fileName: url.lastPathComponent, name: name, channel: channel)
}
