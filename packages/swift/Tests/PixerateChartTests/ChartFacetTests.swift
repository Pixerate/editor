import Foundation
import PixerateChart
import PixerateCore
import XCTest

/// Small multiples (#567): the grid, the panels and the controller's checks.
final class ChartFacetTests: XCTestCase {
    private func spec(_ facet: JSONValue) -> ChartSpec {
        normalizeChartSpec([
            "type": "line",
            "categories": ["2021", "2022", "2023"],
            "series": [
                ["id": "a", "name": "Apples", "values": [1, 2, 3]],
                ["id": "b", "name": "Pears", "values": [6, 4, 2]],
                ["id": "c", "name": "Plums", "values": [2, 2, 9]]
            ],
            "facet": facet
        ]).spec
    }

    func testGrid() {
        XCTAssertTrue(chartFacetGrid(6, nil, 696) == (3, 2, false))
        XCTAssertTrue(chartFacetGrid(6, 6, 300) == (2, 3, true))
    }

    func testPanelsPerSeries() {
        let scene = layoutChart(spec(["by": "series"]), ChartLayoutOptions(width: 600, height: 300))
        let titles = scene.marks.compactMap { m -> String? in
            if case .text(let t) = m, t.role == .facetTitle { return t.text }
            return nil
        }
        XCTAssertEqual(titles, ["Apples", "Pears", "Plums"])
        XCTAssertFalse(scene.marks.contains { $0.role == .legendSwatch })
        XCTAssertNil(scene.valueScale)
        XCTAssertEqual(scene.warnings, [])
    }

    func testControllerRefusesAndRemoves() {
        let controller = ChartController(ChartControllerOptions(spec: spec(.null)))
        XCTAssertTrue(controller.setFacets(["by": "category", "columns": 2]).ok)
        XCTAssertEqual(controller.getSpec().facet, ChartFacet(by: .category, columns: 2, sharedY: true))
        XCTAssertTrue(controller.setFacets(["sharedY": false]).ok)
        XCTAssertEqual(controller.getSpec().facet, ChartFacet(by: .category, columns: 2, sharedY: false))
        XCTAssertTrue(controller.removeFacets().ok)
        XCTAssertNil(controller.getSpec().facet)
        XCTAssertTrue(controller.update(["type": "pie"]).ok)
        let refused = controller.setFacets(["by": "series"])
        XCTAssertFalse(refused.ok)
        XCTAssertTrue(refused.message?.contains("this is a pie chart") ?? false)
    }
}
