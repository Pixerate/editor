import { describe, expect, it } from "vitest";
import { ToolRegistry } from "@pixerate/editor/tools";
import { ManualClock } from "@pixerate/editor/animation";
import { createVideoDialogueToolProvider, createVideoEditorToolProvider, createVideoEffectsToolProvider, createVideoMusicToolProvider, VideoEditorController, videoClipEnd } from "@pixerate/editor/video-editor";
import { createFakeEffectProvider } from "@pixerate/editor/effects";
import { flairEffects } from "@pixerate/flair/integrations";
import { runAgentScript } from "./agentScript";
import { VIDEO_SCRIPTS } from "./agentScripts";
import { sampleProject } from "./videoSample";

// The Video tab's scripts, replayed against the tab's sample project through the real tools.
function setup(script?: string) {
  // The Flair turn names Flair's effect ids; the others use the built-in test effects.
  const effects = script === "video-effects-flair" ? flairEffects() : createFakeEffectProvider();
  const controller = new VideoEditorController({ project: sampleProject(), clock: new ManualClock(), effects });
  const registry = new ToolRegistry();
  registry.register(createVideoEditorToolProvider(controller, { id: "video", namespace: "video" }));
  registry.register(createVideoEffectsToolProvider(controller, { id: "video-effects", namespace: "videofx" }));
  registry.register(createVideoDialogueToolProvider(controller, { id: "video-dialogue", namespace: "videodialogue" }));
  registry.register(createVideoMusicToolProvider(controller, { id: "video-music", namespace: "videomusic" }));
  return { controller, registry };
}

const clip = (c: VideoEditorController, id: string) => c.getProject().tracks.flatMap((t) => t.clips).find((x) => x.id === id);

describe("video agent scripts", () => {
  it.each(VIDEO_SCRIPTS.map((s) => [s.id, s] as const))("%s runs to the end", async (id, script) => {
    const { controller, registry } = setup(id);
    const errors: string[] = [];
    const { ok } = await runAgentScript(registry, script, { control: { speed: Infinity, stopped: false }, onEvent: (e) => e.type === "error" && errors.push(e.message) });
    expect(errors).toEqual([]);
    expect(ok).toBe(true);
    expect(controller.getState().issues.filter((i) => i.severity === "error")).toEqual([]);
    controller.destroy();
  });

  it("the Flair turn applies Flair's film look, pixel dissolve and lens flare from the real catalog", async () => {
    const { controller, registry } = setup("video-effects-flair");
    const script = VIDEO_SCRIPTS.find((s) => s.id === "video-effects-flair")!;
    const { ok } = await runAgentScript(registry, script, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    expect(clip(controller, "shot-1")?.effects?.[0]).toMatchObject({ effect: "film-look", provider: "flair", values: { uTint: "#ffd9a8", uGrain: 0.12 } });
    expect(clip(controller, "shot-2")?.transition).toMatchObject({ type: "effect", effect: { effect: "transition-pixel-dissolve", provider: "flair" } });
    expect(controller.getProject().tracks.find((t) => t.id === "titles")?.clips.some((c) => c.type === "effect" && c.effect === "lens-flare")).toBe(true);
    controller.destroy();
  });

  it("tints the sunrise with keyframes and swaps in the provider's crossfade", async () => {
    const { controller, registry } = setup();
    const script = VIDEO_SCRIPTS.find((s) => s.id === "video-effects")!;
    await runAgentScript(registry, script, { control: { speed: Infinity, stopped: false } });
    expect(clip(controller, "shot-1")?.effects?.[0]).toMatchObject({ effect: "fake.tint", values: { color: "#ff7a1a", amount: { keys: [{ t: 0, v: 0 }, { t: 2000, v: 0.35, ease: "ease-out" }] } } });
    expect(clip(controller, "shot-2")?.transition).toMatchObject({ type: "effect", duration: 800, effect: { effect: "fake.crossfade" } });
    controller.destroy();
  });

  it("tightens the cut: the forest shot moves up with its dip, music and markers follow", async () => {
    const { controller, registry } = setup();
    await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-tighten")!, { control: { speed: Infinity, stopped: false } });
    expect(clip(controller, "shot-2")).toMatchObject({ start: 4000, duration: 2000 });
    expect(clip(controller, "shot-3")).toMatchObject({ start: 6000, transition: { type: "dip" } });
    expect(videoClipEnd(clip(controller, "score")!)).toBe(10000);
    expect(clip(controller, "end-card")).toMatchObject({ start: 8000, duration: 2000 });
    expect(controller.getProject().markers?.map((m) => [m.label, m.time])).toEqual([
      ["Ocean", 4000],
      ["Forest", 6000],
    ]);
    expect(controller.getState().duration).toBe(10000);
    controller.destroy();
  });

  it("reframes for 9:16 as one undo step for the clip changes", async () => {
    const { controller, registry } = setup();
    await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-vertical")!, { control: { speed: Infinity, stopped: false } });
    expect(controller.getProject()).toMatchObject({ width: 1080, height: 1920 });
    expect(clip(controller, "shot-1")?.fit).toBe("cover");
    expect(controller.frame(1000).layers.find((l) => l.clip === "shot-1")!.rect.height).toBeGreaterThanOrEqual(1920);
    controller.undo();
    expect(clip(controller, "shot-1")?.fit).toBeUndefined();
    expect(controller.getProject().width).toBe(1080);
    controller.destroy();
  });

  it("zooms land on the sample screen recording's clicks, as one undo step", async () => {
    const { controller, registry } = setup();
    const { ok } = await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-screen-zooms")!, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    // Clicks at source 3.3 s and 6.6 s play at 1.3 s and 4.6 s; the 9.9 s one is too near the clip's end.
    for (const [time, x, y] of [
      [1300, 640, 360],
      [4600, 1040, 220],
    ]) {
      const layer = controller.frame(time).layers.find((l) => l.clip === "screen-rec")!;
      expect(layer.rect.width).toBeCloseTo(controller.getProject().width * 2, 3);
      // The click sits at the frame's centre, or as near as the picture's edge allows.
      const at = { x: layer.rect.x + (x / 1280) * layer.rect.width, y: layer.rect.y + (y / 720) * layer.rect.height };
      expect(layer.rect.x).toBeLessThanOrEqual(1e-6);
      expect(layer.rect.y).toBeLessThanOrEqual(1e-6);
      expect(Math.abs(at.x - 640) + Math.abs(at.y - 360)).toBeLessThan(400);
    }
    controller.undo();
    expect(clip(controller, "screen-rec")?.transform).toBeUndefined();
    controller.destroy();
  });

  it("motion-blurs the zooms' glides out from the centre, keeping the title and the held zoom sharp", async () => {
    const { controller, registry } = setup();
    const { ok } = await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-screen-zoom-blur")!, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    expect(controller.getProject().motionBlur).toEqual({ amount: 0.8 });
    const blurOf = (time: number, id: string) => controller.frame(time).layers.find((l) => l.clip === id)?.motionBlur;
    // Mid-way into the first zoom the recording streaks out from the centre (a zoom), held it is sharp.
    expect(blurOf(800, "screen-rec")).toMatchObject({ kind: "radial" });
    expect(blurOf(800, "screen-rec")!.length).toBeGreaterThan(20);
    expect(blurOf(1300, "screen-rec")).toBeUndefined();
    expect(blurOf(800, "title")).toBeUndefined();
    // The plain ffmpeg export says it leaves the blur out.
    const exported = await registry.callTool("video__export_video_ffmpeg", {});
    expect(JSON.stringify(exported.structuredContent)).toMatch(/Motion blur is not in ffmpeg/);
    controller.undo();
    expect(controller.getProject().motionBlur).toBeUndefined();
    controller.destroy();
  });

  it("draws the sample screen recording's cursor on its clicks, as one undo step", async () => {
    const { controller, registry } = setup();
    const { ok } = await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-screen-cursor")!, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    // The click at source 3.3 s plays at 1.3 s: the drawn cursor is on it, its ripple starting.
    const layer = controller.frame(1300).layers.find((l) => l.clip === "screen-rec")!;
    expect(layer.cursor).toMatchObject({ x: 640, y: 360, size: 2, opacity: 1, clicks: [expect.objectContaining({ x: 640, y: 360, effect: "ripple", progress: 0 })] });
    controller.undo();
    expect((clip(controller, "screen-rec") as { cursor?: unknown }).cursor).toBeUndefined();
    controller.destroy();
  });

  it("shows the sample screen recording's shortcuts and blurs its secret, each as one undo step", async () => {
    const { controller, registry } = setup();
    const { ok } = await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-screen-keys-secrets")!, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    // Source 2.6 s (Cmd+K), 4.7 s (Enter), 5.2 + 5.45 s (Cmd+Z twice) and 7.6 s play 2 s earlier; "hello" is typing and left out.
    const keys = controller.getProject().tracks.find((t) => t.keystrokes)!;
    expect(keys.clips.map((c) => [c.type === "text" ? c.text : "", c.start])).toEqual([
      ["⌘K", 600],
      ["↵", 2700],
      ["⌘Z ×2", 3200],
      ["⇧⌘P", 5600],
    ]);
    const layer = controller.frame(3300).layers.find((l) => l.clip === "screen-rec")!;
    expect(layer.regions).toEqual([expect.objectContaining({ kind: "sensitive", style: "blur", blur: 30 })]);
    expect(controller.frame(3300).layers.some((l) => l.text?.text === "⌘Z ×2")).toBe(true);
    controller.undo();
    expect((clip(controller, "screen-rec") as { regions?: unknown }).regions).toBeUndefined();
    controller.undo();
    expect(controller.getProject().tracks.find((t) => t.keystrokes)).toBeUndefined();
    controller.destroy();
  });

  it("captions the sample screen recording's narration word by word and exports WebVTT, as one undo step", async () => {
    const { controller, registry } = setup();
    const { ok } = await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-screen-captions")!, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    const track = controller.getProject().tracks.find((t) => t.captions)!;
    expect(track.captions).toMatchObject({ source: "screen", reveal: "word", lineGrowth: "center" });
    // The clip plays the recording from 2 s, so the first cue (2.2 s) starts at 0.2 s.
    const captions = track.clips.map((c) => [c.type === "text" ? c.text : "", c.start]);
    expect(captions[0]).toEqual(["Open the command palette\nand find the file.", 200]);
    expect(captions.map((c) => String(c[0]).replace(/\n/g, " ")).join(" ")).toBe("Open the command palette and find the file. Undo twice, then run the build from here. And that is the whole flow.");
    // Half-way through the first caption only the words said so far have come in.
    const layer = controller.frame(1200).layers.find((l) => l.text?.words)!;
    const shown = layer.text!.words!.filter((w) => w.started).map((w) => w.text);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(layer.text!.words!.length);
    const vtt = await registry.callTool("video__export_video_captions", { format: "vtt" });
    expect((vtt.structuredContent as { text: string; stale: boolean }).stale).toBe(false);
    expect((vtt.structuredContent as { text: string }).text).toContain("WEBVTT\n\n00:00:00.200 --> ");
    expect((vtt.structuredContent as { text: string }).text).toContain("<v Jack>Open the command palette\nand find the file.");
    controller.undo();
    expect(controller.getProject().tracks.find((t) => t.captions)).toBeUndefined();
    controller.destroy();
  });

  it("lays the presenter out over the screen: full frame, a bubble that springs in, then a split", async () => {
    const { controller, registry } = setup();
    const { ok } = await runAgentScript(registry, VIDEO_SCRIPTS.find((s) => s.id === "video-screen-layout")!, { control: { speed: Infinity, stopped: false } });
    expect(ok).toBe(true);
    expect(controller.getProject().layouts?.map((r) => [r.start, r.end, r.type, r.screen, r.camera])).toEqual([
      [0, 2000, "camera-full", "screen", "camera"],
      [2000, 6000, "camera-overlay", "screen", "camera"],
      [6000, 8000, "split", "screen", "camera"],
    ]);
    expect(controller.getState().issues.filter((i) => i.code.startsWith("layout-"))).toEqual([]);
    const layer = (time: number, clipId: string) => controller.frame(time).layers.find((l) => l.clip === clipId);
    // Full frame: the camera covers the frame and the screen is hidden under it.
    expect(layer(1000, "presenter-cam")?.rect).toMatchObject({ x: 0, y: 0, width: 1280, height: 720 });
    expect(layer(1000, "screen-rec")).toBeUndefined();
    // In the bubble the camera is a circle in the bottom-right corner, over the whole screen.
    const bubble = layer(4000, "presenter-cam")!;
    const xs = bubble.mask!.points.map(([x]) => x);
    const ys = bubble.mask!.points.map(([, y]) => y);
    expect(Math.max(...xs)).toBeCloseTo(1280 - 40, 0);
    expect(Math.max(...ys)).toBeCloseTo(720 - 40, 0);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(Math.max(...ys) - Math.min(...ys), 0);
    expect(layer(4000, "screen-rec")?.layout?.role).toBe("screen");
    // Mid-transition the bubble is between full frame and its corner.
    const mid = controller.frame(2000).layers.find((l) => l.clip === "presenter-cam")!;
    expect(mid.layout?.transition).toBeTruthy();
    controller.undo();
    expect(controller.getProject().layouts).toHaveLength(2);
    controller.destroy();
  });

  it("the sample screen recording's clicks and keys read on the timeline through its trim", async () => {
    const { controller, registry } = setup();
    expect(controller.getState().issues.some((i) => i.code === "events-out-of-range")).toBe(false);
    const r = await registry.callTool("video__get_video_asset_events", { clip: "screen-rec", kinds: ["click", "key"] });
    expect(r.isError).toBeFalsy();
    const read = r.structuredContent as { counts: Record<string, number>; events: { kind: string; t: number; time: number }[] };
    // The clip plays source 2–10 s from 0: the first click (1.1 s) and Cmd+S (11 s) are cut out.
    expect(read.counts).toMatchObject({ click: 3, key: 10 });
    expect(read.events.find((e) => e.kind === "click")).toMatchObject({ kind: "click", t: 3300, time: 1300 });
    controller.destroy();
  });
});
