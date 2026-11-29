#if canImport(Network)
import Foundation
import Observation

/**
 Owns an app's in-process Streamable HTTP MCP server, `UserDefaults` settings persistence,
 window/document `MCPToolTarget` lifecycle, and `initialize` client-to-`ToolActor` attribution.

 ```swift
 let bridge = MCPAppBridge(
     configuration: .init(
         serverName: "swash",
         displayName: "Swash",
         serverVersion: "1.4",
         defaultPort: 4478,
         legacyDefaultPort: 4477,
         singular: "document"
     ),
     catalog: catalog.registry
 )
 bridge.startIfEnabled()
 ```
 */
@MainActor
@Observable
public final class MCPAppBridge {
    /// Controls when the HTTP listener stays active while the bridge is enabled.
    public enum ListenerPolicy: Sendable, Equatable {
        /// Listen whenever `isEnabled` is true, even when zero targets are attached.
        case whileEnabled
        /// Listen only while `isEnabled` is true and at least one target is attached.
        case whileTargetsAttached
    }

    /// Host-app configuration for `MCPAppBridge`.
    public struct Configuration: Sendable {
        /// Key in `mcpServers` JSON snippets (e.g. `"swash"`).
        public var serverName: String
        /// User-facing app name for the 401 realm and status text (e.g. `"Swash"`).
        public var displayName: String
        /// Reported `serverInfo.version` in `initialize`.
        public var serverVersion: String
        /// Default TCP port when no valid port is stored.
        public var defaultPort: UInt16
        /// Optional prior default port to preserve for users who enabled the bridge before
        /// `defaultPort` changed.
        public var legacyDefaultPort: UInt16?
        /// `UserDefaults` key storing the enable toggle (`Bool`).
        public var enabledDefaultsKey: String
        /// `UserDefaults` key storing the listening port (`Int`).
        public var portDefaultsKey: String
        /// `UserDefaults` key storing the optional Bearer token (`String`).
        public var tokenDefaultsKey: String
        /// Whether the listener stays open with zero attached targets.
        public var listenerPolicy: ListenerPolicy
        /// Router configuration (`list_<plural>`, target argument name, messages).
        public var routerConfiguration: MCPToolRouter.Configuration
        /// Optional custom 401 message returned on invalid/missing Bearer tokens.
        public var unauthorizedMessage: String?
        /// `os_log` subsystem for `MCPServerController`.
        public var logSubsystem: String

        public init(
            serverName: String,
            displayName: String,
            serverVersion: String,
            defaultPort: UInt16,
            legacyDefaultPort: UInt16? = nil,
            enabledDefaultsKey: String = "agentBridgeEnabled",
            portDefaultsKey: String = "agentBridgePort",
            tokenDefaultsKey: String = "agentBridgeToken",
            listenerPolicy: ListenerPolicy = .whileEnabled,
            singular: String = "document",
            plural: String? = nil,
            listToolDescription: String? = nil,
            noTargetsMessage: String? = nil,
            instructions: String? = nil,
            unauthorizedMessage: String? = nil,
            logSubsystem: String = "com.pixerate.PixerateCore"
        ) {
            self.serverName = serverName
            self.displayName = displayName
            self.serverVersion = serverVersion
            self.defaultPort = defaultPort
            self.legacyDefaultPort = legacyDefaultPort
            self.enabledDefaultsKey = enabledDefaultsKey
            self.portDefaultsKey = portDefaultsKey
            self.tokenDefaultsKey = tokenDefaultsKey
            self.listenerPolicy = listenerPolicy
            self.routerConfiguration = MCPToolRouter.Configuration(
                serverName: displayName,
                serverVersion: serverVersion,
                singular: singular,
                plural: plural,
                listToolDescription: listToolDescription,
                noTargetsMessage: noTargetsMessage,
                instructions: instructions
            )
            self.unauthorizedMessage = unauthorizedMessage
            self.logSubsystem = logSubsystem
        }
    }

    public let configuration: Configuration
    @ObservationIgnored public let defaults: UserDefaults
    @ObservationIgnored public let router: MCPToolRouter
    public let server: MCPServerController

    /// Number of currently attached targets (windows/documents/canvases).
    public private(set) var targetCount = 0

    /// Bumped whenever settings change so views observing `MCPAppBridge` refresh immediately.
    private var settingsRevision = 0

    public init(
        configuration: Configuration,
        catalog: ToolRegistry,
        defaults: UserDefaults = .standard
    ) {
        self.configuration = configuration
        self.defaults = defaults

        if let legacyDefaultPort = configuration.legacyDefaultPort {
            Self.migrateStoredPort(
                defaults: defaults,
                enabledKey: configuration.enabledDefaultsKey,
                portKey: configuration.portDefaultsKey,
                legacyDefaultPort: legacyDefaultPort
            )
        }

        let router = MCPToolRouter(configuration: configuration.routerConfiguration, catalog: catalog)
        self.router = router
        let controller = MCPServerController(
            serverName: configuration.serverName,
            realm: configuration.displayName,
            defaultPort: configuration.defaultPort,
            logSubsystem: configuration.logSubsystem
        ) { [weak router] method, params in
            guard let router else { return .failure(code: -32603, message: "Server shut down.") }
            if method == "initialize" {
                router.actor = MCPAppBridge.actor(forInitialize: params)
            }
            return await router.handle(method: method, params: params)
        }
        if let unauthorizedMessage = configuration.unauthorizedMessage {
            controller.unauthorizedMessage = unauthorizedMessage
        }
        self.server = controller
    }

    /// Preserves `legacyDefaultPort` for users who turned the bridge on before the app's
    /// default port changed, so previously copied MCP client configs keep working.
    public static func migrateStoredPort(
        defaults: UserDefaults = .standard,
        enabledKey: String,
        portKey: String,
        legacyDefaultPort: UInt16
    ) {
        if defaults.object(forKey: portKey) == nil && defaults.bool(forKey: enabledKey) {
            defaults.set(Int(legacyDefaultPort), forKey: portKey)
        }
    }

    /// Attributes `initialize` calls to a `ToolActor` derived from `clientInfo` (`title` then `name`)
    /// so reconnecting MCP clients keep their caret identity.
    public static func actor(forInitialize params: JSONObject?) -> ToolActor {
        let info = params?["clientInfo"]?.objectValue
        let name = (info?["title"]?.stringValue ?? info?["name"]?.stringValue ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? ToolActor(id: "mcp", name: "MCP Client") : ToolActor(id: "mcp:\(name)", name: name)
    }

    // MARK: - Settings & Status

    public var isEnabled: Bool {
        get {
            _ = settingsRevision
            return defaults.bool(forKey: configuration.enabledDefaultsKey)
        }
        set {
            defaults.set(newValue, forKey: configuration.enabledDefaultsKey)
            settingsChanged()
        }
    }

    public var rawPort: Int {
        get {
            _ = settingsRevision
            return (defaults.object(forKey: configuration.portDefaultsKey) as? Int) ?? Int(configuration.defaultPort)
        }
        set {
            defaults.set(newValue, forKey: configuration.portDefaultsKey)
            settingsChanged()
        }
    }

    /// Validated port currently targeted by the server (falls back to `defaultPort` when out of range).
    public var port: UInt16 {
        _ = settingsRevision
        return server.validatedPort(defaults.object(forKey: configuration.portDefaultsKey) as? Int)
    }

    /// Whether the stored/configured port is inside `MCPHTTP.validPorts`.
    public var isPortValid: Bool {
        MCPHTTP.validPorts.contains(rawPort)
    }

    public var token: String? {
        get {
            _ = settingsRevision
            return defaults.string(forKey: configuration.tokenDefaultsKey).flatMap { $0.isEmpty ? nil : $0 }
        }
        set {
            defaults.set(newValue ?? "", forKey: configuration.tokenDefaultsKey)
            settingsChanged()
        }
    }

    public var status: MCPServerStatus { server.status }
    public var endpointURL: String { MCPHTTP.endpointURL(port: port) }
    public var orderedTargets: [MCPToolTarget] { router.orderedTargets }
    public var defaultTarget: MCPToolTarget? { router.defaultTarget }

    private var shouldListen: Bool {
        guard isEnabled else { return false }
        switch configuration.listenerPolicy {
        case .whileEnabled:
            return true
        case .whileTargetsAttached:
            return targetCount > 0
        }
    }

    // MARK: - Lifecycle

    /// Starts the MCP server at app launch if enabled and permitted by `listenerPolicy`.
    public func startIfEnabled() {
        if shouldListen {
            settingsChanged()
        }
    }

    /// Attaches a target and makes it the default for subsequent tool calls.
    public func attach(_ target: MCPToolTarget) {
        router.attach(target)
        targetCount = router.orderedTargets.count
        if shouldListen && server.status == .stopped {
            settingsChanged()
        }
    }

    /// Marks an already-attached target as the most recently active default target.
    public func activate(_ target: MCPToolTarget) {
        router.activate(target)
    }

    /// Detaches a target and stops the server if `listenerPolicy == .whileTargetsAttached` and no targets remain.
    public func detach(_ target: MCPToolTarget) {
        router.detach(target)
        targetCount = router.orderedTargets.count
        if configuration.listenerPolicy == .whileTargetsAttached && targetCount == 0 {
            server.stop()
        }
    }

    /// Applies the current `UserDefaults` settings (`enabled`, `port`, `token`) to the listener.
    public func settingsChanged() {
        settingsRevision += 1
        server.update(enabled: shouldListen, port: port, token: token)
    }

    /// Restarts the listener, waiting for the old socket to close before rebinding.
    public func restartServer() {
        guard shouldListen else {
            settingsChanged()
            return
        }
        settingsChanged()
        if server.status != .starting {
            server.restart()
        }
    }

    /// Stops the server regardless of stored preferences.
    public func stop() {
        server.stop()
    }

    /// Builds the `mcpServers` JSON snippet for a "Copy MCP Config" action (`"type": "http"`).
    public func mcpConfigSnippet() -> String {
        MCPHTTP.configSnippet(serverName: configuration.serverName, url: endpointURL, token: token)
    }
}
#endif
