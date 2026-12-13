import PixerateCore
import PixeratePaint
import SwiftUI

/**
 * Agents' cursors over the painting (`PaintPresenceLayer`, #1120): for each actor of a
 * `PaintPresence`, a pen nib at its position (document pixels, placed through the view's `transform`
 * so zoom, rotation and mirroring move it with the paint), a ring that fills while the pen is down,
 * and a tag with its name, or what it is saying. It takes no input.
 */
public struct PaintPresenceOverlay: View {
    private let presence: PaintPresence
    private let transform: CGAffineTransform
    private let hidden: Set<String>

    /// `transform` maps document pixels to the view (`paintViewMatrix`), as `PaintCanvasView` draws.
    /// The actors in `hidden` get no cursor: the host draws its own figure for them.
    public init(presence: PaintPresence, transform: CGAffineTransform, hidden: Set<String> = []) {
        self.presence = presence
        self.transform = transform
        self.hidden = hidden
    }

    private var shown: [PaintPresenceActor] { hidden.isEmpty ? presence.actors : presence.actors.filter { !hidden.contains($0.id) } }

    public var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(shown) { actor in
                PaintPresenceCursor(actor: actor)
                    .position(CGPoint(x: actor.x, y: actor.y).applying(transform))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(shown.map { a in a.message.map { "\(a.name): \($0)" } ?? "\(a.name) is painting" }.joined(separator: ", "))
    }
}

/// One actor's cursor: centred on the pen tip, its tag to the lower right.
private struct PaintPresenceCursor: View {
    let actor: PaintPresenceActor

    var body: some View {
        let color = Color(hex: actor.color)
        ZStack {
            Circle()
                .fill(actor.pressed ? color.opacity(0.35) : .clear)
                .stroke(color, lineWidth: 2)
                .frame(width: actor.pressed ? 18 : 12, height: actor.pressed ? 18 : 12)
            Circle().fill(color).frame(width: 4, height: 4)
            Text(actor.message ?? actor.name)
                .font(.caption2.weight(.semibold))
                .lineLimit(2)
                .foregroundStyle(.white)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(color, in: RoundedRectangle(cornerRadius: 5))
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: 180, alignment: .leading)
                .alignmentGuide(HorizontalAlignment.center) { d in d[.leading] - 14 }
                .alignmentGuide(VerticalAlignment.center) { d in d[.top] - 12 }
        }
        .animation(.easeOut(duration: 0.12), value: actor.pressed)
    }
}

#if DEBUG
@MainActor
private func presencePreview(pressed: Bool, message: String?) -> (PaintEditorModel, PaintPresence) {
    let model = paintPreviewModel(director: true)
    let presence = model.presence!
    presence.update("agent") {
        $0.name = "Agent"
        $0.x = 180
        $0.y = 120
        $0.pressed = pressed
        $0.message = message
    }
    presence.update("helper") {
        $0.name = "Helper"
        $0.x = 70
        $0.y = 60
    }
    return (model, presence)
}

#Preview("Cursors, pen up") {
    let (model, _) = presencePreview(pressed: false, message: nil)
    PaintCanvasView(model: model, interactive: false).frame(width: 480, height: 330)
}

#Preview("Cursor painting, with a note") {
    let (model, _) = presencePreview(pressed: true, message: "Laying in the sky")
    PaintCanvasView(model: model, interactive: false).frame(width: 480, height: 330)
}

#Preview("Agent painting live") {
    @Previewable @State var model = paintPreviewModel(director: true)
    PaintCanvasView(model: model)
        .frame(width: 480, height: 330)
        .task {
            // An agent brushes a wave through the registry; its cursor paints it live.
            _ = await model.registry.callTool("stroke_path", ["path": "M 30 160 C 110 40 210 220 290 90", "color": "#16a34a"])
        }
}
#endif
