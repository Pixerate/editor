#if canImport(Network)
import Foundation
import XCTest
@testable import PixerateCore

@MainActor
final class MCPAppBridgeTests: XCTestCase {
    private func makeDefaults(_ suffix: String) -> (UserDefaults, String) {
        let suite = "PixerateCoreTests.MCPAppBridge.\(suffix).\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return (defaults, suite)
    }

    private func freePort() -> UInt16 {
        UInt16.random(in: 41000...58000)
    }

    private func makeCatalog(onCall: (@Sendable (String, ToolActor?) -> Void)? = nil) throws -> ToolRegistry {
        let catalog = ToolRegistry()
        try catalog.register(AgentToolProvider(id: "doc", namespace: "", tools: [
            AgentTool(
                name: "echo_actor",
                description: "Returns the caller's actor id and name.",
                inputSchema: ["type": "object", "properties": [:], "additionalProperties": false]
            ) { _, ctx in
                onCall?("echo_actor", ctx.actor)
                let actorId = ctx.actor?.id ?? "none"
                let actorName = ctx.actor?.name ?? "none"
                return .text("\(actorId)|\(actorName)")
            }
        ]))
        return catalog
    }

    private func waitFor(_ bridge: MCPAppBridge, timeout: TimeInterval = 5, _ predicate: (MCPServerStatus) -> Bool) async throws {
        let deadline = Date().addingTimeInterval(timeout)
        while !predicate(bridge.status) {
            if Date() > deadline {
                return XCTFail("Timed out waiting for status; current=\(bridge.status)")
            }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    private func postMCP(_ port: UInt16, _ body: String, token: String? = nil) async throws -> (Int, JSONValue?) {
        var req = URLRequest(url: URL(string: MCPHTTP.endpointURL(port: port))!)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        req.httpBody = Data(body.utf8)
        let (data, response) = try await URLSession.shared.data(for: req)
        return ((response as? HTTPURLResponse)?.statusCode ?? 0, data.isEmpty ? nil : try? JSONValue.parse(data))
    }

    // MARK: Port Migration & Validation

    func testLegacyPortMigrationPreservesPriorDefaultWhenEnabled() throws {
        let (defaults, suite) = makeDefaults("migration")
        defer { defaults.removePersistentDomain(forName: suite) }

        defaults.set(true, forKey: "agentBridgeEnabled")
        let bridge = MCPAppBridge(
            configuration: .init(
                serverName: "swash",
                displayName: "Swash",
                serverVersion: "1.0",
                defaultPort: 4478,
                legacyDefaultPort: 4477
            ),
            catalog: try makeCatalog(),
            defaults: defaults
        )

        XCTAssertEqual(bridge.port, 4477)
        XCTAssertEqual(defaults.object(forKey: "agentBridgePort") as? Int, 4477)
    }

    func testNewInstallGetsDefaultPortAndInvalidPortFallsBack() throws {
        let (defaults, suite) = makeDefaults("validation")
        defer { defaults.removePersistentDomain(forName: suite) }

        let bridge = MCPAppBridge(
            configuration: .init(
                serverName: "swash",
                displayName: "Swash",
                serverVersion: "1.0",
                defaultPort: 4478,
                legacyDefaultPort: 4477
            ),
            catalog: try makeCatalog(),
            defaults: defaults
        )

        XCTAssertEqual(bridge.port, 4478)
        XCTAssertTrue(bridge.isPortValid)

        defaults.set(80, forKey: "agentBridgePort")
        bridge.settingsChanged()
        XCTAssertFalse(bridge.isPortValid)
        XCTAssertEqual(bridge.port, 4478)

        defaults.set(70_000, forKey: "agentBridgePort")
        bridge.settingsChanged()
        XCTAssertFalse(bridge.isPortValid)
        XCTAssertEqual(bridge.port, 4478)

        defaults.set(4599, forKey: "agentBridgePort")
        bridge.settingsChanged()
        XCTAssertTrue(bridge.isPortValid)
        XCTAssertEqual(bridge.port, 4599)
    }

    // MARK: Target Lifecycle & Listener Policies

    func testAttachActivateDetachOrderingAndWhileTargetsAttachedPolicy() async throws {
        let (defaults, suite) = makeDefaults("lifecycle")
        defer { defaults.removePersistentDomain(forName: suite) }

        let port = freePort()
        defaults.set(true, forKey: "agentBridgeEnabled")
        defaults.set(Int(port), forKey: "agentBridgePort")

        let catalog = try makeCatalog()
        let bridge = MCPAppBridge(
            configuration: .init(
                serverName: "swash",
                displayName: "Swash",
                serverVersion: "1.0",
                defaultPort: port,
                listenerPolicy: .whileTargetsAttached
            ),
            catalog: catalog,
            defaults: defaults
        )
        defer { bridge.stop() }

        bridge.startIfEnabled()
        XCTAssertEqual(bridge.status, .stopped, "does not listen before a target attaches")
        XCTAssertEqual(bridge.targetCount, 0)

        let docA = MCPToolTarget(id: "doc-a", name: "Alpha.md", registry: catalog)
        let docB = MCPToolTarget(id: "doc-b", name: "Beta.md", registry: catalog)

        bridge.attach(docA)
        try await Task.sleep(nanoseconds: 2_000_000)
        bridge.attach(docB)

        XCTAssertEqual(bridge.targetCount, 2)
        XCTAssertEqual(bridge.defaultTarget?.id, "doc-b")
        try await waitFor(bridge) { $0 == .listening(port: port) }

        try await Task.sleep(nanoseconds: 2_000_000)
        bridge.activate(docA)
        XCTAssertEqual(bridge.defaultTarget?.id, "doc-a")
        XCTAssertEqual(bridge.orderedTargets.map(\.id), ["doc-a", "doc-b"])

        bridge.detach(docA)
        XCTAssertEqual(bridge.targetCount, 1)
        XCTAssertEqual(bridge.defaultTarget?.id, "doc-b")
        XCTAssertEqual(bridge.status, .listening(port: port))

        bridge.detach(docB)
        XCTAssertEqual(bridge.targetCount, 0)
        XCTAssertEqual(bridge.status, .stopped)
    }

    // MARK: Actor Attribution & Config Snippet

    func testActorForInitializeAttributesClientInfoAndRoutesEndToEnd() async throws {
        XCTAssertEqual(
            MCPAppBridge.actor(forInitialize: ["clientInfo": ["title": "Claude Desktop", "name": "claude-code"]]),
            ToolActor(id: "mcp:Claude Desktop", name: "Claude Desktop")
        )
        XCTAssertEqual(
            MCPAppBridge.actor(forInitialize: ["clientInfo": ["name": "  Cursor  "]]),
            ToolActor(id: "mcp:Cursor", name: "Cursor")
        )
        XCTAssertEqual(
            MCPAppBridge.actor(forInitialize: [:]),
            ToolActor(id: "mcp", name: "MCP Client")
        )

        let (defaults, suite) = makeDefaults("actor")
        defer { defaults.removePersistentDomain(forName: suite) }

        let port = freePort()
        defaults.set(true, forKey: "agentBridgeEnabled")
        defaults.set(Int(port), forKey: "agentBridgePort")
        defaults.set("tok-123", forKey: "agentBridgeToken")

        let catalog = try makeCatalog()
        let bridge = MCPAppBridge(
            configuration: .init(
                serverName: "swash",
                displayName: "Swash",
                serverVersion: "1.4",
                defaultPort: port
            ),
            catalog: catalog,
            defaults: defaults
        )
        defer { bridge.stop() }

        bridge.attach(MCPToolTarget(id: "doc-1", name: "Notes.md", registry: catalog))
        bridge.startIfEnabled()
        try await waitFor(bridge) { $0 == .listening(port: port) }

        let snippet = try JSONValue.parse(bridge.mcpConfigSnippet())
        let expectedURL: JSONValue = .string("http://127.0.0.1:\(port)/mcp")
        XCTAssertEqual(
            snippet,
            ["mcpServers": ["swash": ["headers": ["Authorization": "Bearer tok-123"], "type": "http", "url": expectedURL]]]
        )

        let (initStatus, _) = try await postMCP(
            port,
            #"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"Claude Code"}}}"#,
            token: "tok-123"
        )
        XCTAssertEqual(initStatus, 200)

        let (callStatus, callJSON) = try await postMCP(
            port,
            #"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"echo_actor","arguments":{}}}"#,
            token: "tok-123"
        )
        XCTAssertEqual(callStatus, 200)
        XCTAssertEqual(
            callJSON?.objectValue?["result"]?.objectValue?["content"],
            [["type": "text", "text": "mcp:Claude Code|Claude Code"]]
        )
    }
}
#endif
