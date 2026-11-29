#if canImport(SwiftUI) && canImport(Network)
import Foundation
import PixerateCore
import SwiftUI
#if os(macOS)
import AppKit
#elseif canImport(UIKit)
import UIKit
#endif

/// Reusable SwiftUI `Form` sections for configuring an `MCPAppBridge` instance (enable toggle,
/// listener status badge, port field, optional Bearer token, and "Copy MCP Config" / "Restart").
@MainActor
public struct MCPAgentServerSettingsSections: View {
    private let bridge: MCPAppBridge
    private let serverFooter: String
    private let clientSetupFooter: String

    @AppStorage private var enabled: Bool
    @AppStorage private var port: Int
    @AppStorage private var token: String
    @State private var copiedConfig = false

    public init(
        bridge: MCPAppBridge,
        serverFooter: String? = nil,
        clientSetupFooter: String = "Add the copied mcpServers entry to your MCP client's configuration. Leave Token blank for local-only access without a bearer token."
    ) {
        self.bridge = bridge
        let appName = bridge.configuration.displayName
        self.serverFooter = serverFooter ?? "\(appName) runs a local Streamable HTTP MCP server. Agents such as Antigravity, Claude Code, and Cursor connect directly to read and edit open \(bridge.configuration.routerConfiguration.plural)."
        self.clientSetupFooter = clientSetupFooter
        _enabled = AppStorage(wrappedValue: false, bridge.configuration.enabledDefaultsKey, store: bridge.defaults)
        _port = AppStorage(wrappedValue: Int(bridge.configuration.defaultPort), bridge.configuration.portDefaultsKey, store: bridge.defaults)
        _token = AppStorage(wrappedValue: "", bridge.configuration.tokenDefaultsKey, store: bridge.defaults)
    }

    private var statusText: String {
        guard enabled else { return "Off" }
        switch bridge.status {
        case .stopped:
            if bridge.configuration.listenerPolicy == .whileTargetsAttached && bridge.targetCount == 0 {
                let plural = bridge.configuration.routerConfiguration.plural
                return "Waiting for open \(plural)"
            }
            return "Stopped"
        case .starting:
            return "Starting…"
        case .listening(let listeningPort):
            let count = bridge.targetCount
            let singular = bridge.configuration.routerConfiguration.singular
            let plural = bridge.configuration.routerConfiguration.plural
            if count == 0 {
                return "Listening on \(MCPHTTP.endpointURL(port: listeningPort))"
            }
            return "Listening on \(MCPHTTP.endpointURL(port: listeningPort)) (\(count) \(count == 1 ? singular : plural))"
        case .failed(let message):
            return "Failed: \(message)"
        }
    }

    private var statusColor: Color {
        guard enabled else { return .secondary }
        switch bridge.status {
        case .listening:
            return .green
        case .starting:
            return .orange
        case .failed:
            return .red
        case .stopped:
            return .secondary
        }
    }

    public var body: some View {
        SwiftUI.Section {
            Toggle("Let agents connect to \(bridge.configuration.displayName)", isOn: $enabled)
                .onChange(of: enabled) { _, _ in
                    bridge.settingsChanged()
                }
            LabeledContent("Status") {
                Label(statusText, systemImage: "circle.fill")
                    .labelStyle(.titleAndIcon)
                    .foregroundStyle(statusColor)
                    .textSelection(.enabled)
            }
        } header: {
            Text("MCP Server")
        } footer: {
            Text(serverFooter)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }

        SwiftUI.Section {
            TextField("Port", value: $port, format: .number.grouping(.never))
                .onSubmit {
                    bridge.settingsChanged()
                }
                .onChange(of: port) { _, newValue in
                    if MCPHTTP.validPorts.contains(newValue) {
                        bridge.settingsChanged()
                    }
                }
            if !MCPHTTP.validPorts.contains(port) {
                Text("Use a port from \(String(MCPHTTP.validPorts.lowerBound)) to \(String(MCPHTTP.validPorts.upperBound)). \(bridge.configuration.displayName) listens on \(String(bridge.port)) until then.")
                    .foregroundStyle(.red)
                    .font(.footnote)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            SecureField("Token (optional)", text: $token)
                .onSubmit {
                    bridge.settingsChanged()
                }
                .onChange(of: token) { _, _ in
                    bridge.settingsChanged()
                }
            LabeledContent("Client Setup") {
                HStack {
                    Button(copiedConfig ? "Copied" : "Copy MCP Config") {
                        Self.copyToPasteboard(bridge.mcpConfigSnippet())
                        copiedConfig = true
                        Task { @MainActor in
                            try? await Task.sleep(for: .seconds(2))
                            copiedConfig = false
                        }
                    }
                    if enabled {
                        Button("Restart") {
                            bridge.restartServer()
                        }
                    }
                }
            }
        } footer: {
            Text(clientSetupFooter)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private static func copyToPasteboard(_ text: String) {
        #if os(macOS)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #elseif canImport(UIKit)
        UIPasteboard.general.string = text
        #endif
    }
}

/// Complete grouped `Form` hosting `MCPAgentServerSettingsSections`.
@MainActor
public struct MCPAgentServerSettingsView: View {
    private let bridge: MCPAppBridge
    private let serverFooter: String?
    private let clientSetupFooter: String

    public init(
        bridge: MCPAppBridge,
        serverFooter: String? = nil,
        clientSetupFooter: String = "Add the copied mcpServers entry to your MCP client's configuration. Leave Token blank for local-only access without a bearer token."
    ) {
        self.bridge = bridge
        self.serverFooter = serverFooter
        self.clientSetupFooter = clientSetupFooter
    }

    public var body: some View {
        Form {
            MCPAgentServerSettingsSections(
                bridge: bridge,
                serverFooter: serverFooter,
                clientSetupFooter: clientSetupFooter
            )
        }
        .formStyle(.grouped)
    }
}

// MARK: - Previews

@MainActor
private enum MCPServerSettingsPreview {
    static func makeBridge(
        suiteName: String,
        enabled: Bool,
        port: Int = 4478
    ) -> MCPAppBridge {
        let defaults = UserDefaults(suiteName: suiteName)!
        defaults.removePersistentDomain(forName: suiteName)
        defaults.set(enabled, forKey: "agentBridgeEnabled")
        defaults.set(port, forKey: "agentBridgePort")
        return MCPAppBridge(
            configuration: .init(
                serverName: "swash",
                displayName: "Swash",
                serverVersion: "1.4",
                defaultPort: 4478,
                legacyDefaultPort: 4477,
                singular: "document"
            ),
            catalog: ToolRegistry(),
            defaults: defaults
        )
    }
}

#Preview("MCP Server — Off") {
    MCPAgentServerSettingsView(
        bridge: MCPServerSettingsPreview.makeBridge(suiteName: "MCPPreviewOff", enabled: false)
    )
}

#Preview("MCP Server — Enabled") {
    MCPAgentServerSettingsView(
        bridge: MCPServerSettingsPreview.makeBridge(suiteName: "MCPPreviewOn", enabled: true)
    )
}

#Preview("MCP Server — Invalid Port") {
    MCPAgentServerSettingsView(
        bridge: MCPServerSettingsPreview.makeBridge(suiteName: "MCPPreviewBadPort", enabled: true, port: 80)
    )
}
#endif
