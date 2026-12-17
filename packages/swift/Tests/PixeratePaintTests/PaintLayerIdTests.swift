import Foundation
import Testing
@testable import PixeratePaint

@Suite struct PaintLayerIdTests {
    @Test func idsCarryTheClockSoAnotherLaunchCannotRepeatThem() throws {
        let before = Int64(Date().timeIntervalSince1970 * 1000)
        let id = newPaintLayerId()
        let after = Int64(Date().timeIntervalSince1970 * 1000)
        #expect(isGeneratedPaintId(id))
        // `pl`, then eight base-36 digits of the clock in milliseconds (until 2059), then the counter.
        let clock = try #require(Int64(id.dropFirst(2).prefix(8), radix: 36))
        #expect(clock >= before && clock <= after)
    }

    @Test func idsAreUniqueWithinASession() {
        let ids = (0..<2000).map { _ in newPaintLayerId() }
        #expect(Set(ids).count == ids.count)
    }
}
