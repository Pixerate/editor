import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, parseVideoProject, videoKeystrokeTrack, type VideoMediaClip, type VideoTextClip } from "@pixerate/editor/video-editor";
import { VideoEditor, VideoKeystrokePanel, VideoRegionMaskPanel } from "../src/video-editor";

let cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.forEach((fn) => fn());
  cleanups = [];
});

let target: HTMLElement;
function render(component: any, props: Record<string, any>) {
  target = document.createElement("div");
  document.body.appendChild(target);
  const instance = mount(component, { target, props });
  flushSync();
  cleanups.push(() => {
    unmount(instance);
    target.remove();
  });
}

/** A 10 s screen recording on clip "rec" with ⌘K, typing "ab", ⌘S, and a colour clip "bg". */
const project = () =>
  parseVideoProject({
    version: 1,
    width: 1920,
    height: 1080,
    fps: 30,
    assets: [
      {
        id: "screen",
        kind: "video",
        src: "screen.mp4",
        duration: 10000,
        width: 1920,
        height: 1080,
        events: {
          keys: [
            { t: 1000, key: "k", mods: ["meta"] },
            { t: 2000, key: "a" },
            { t: 2100, key: "b" },
            { t: 5000, key: "s", mods: ["meta"] },
          ],
        },
      },
    ],
    tracks: [
      { id: "v1", kind: "video", clips: [{ id: "rec", type: "media", asset: "screen", start: 0, duration: 10000 }] },
      { id: "v2", kind: "video", syncLocked: false, clips: [{ id: "bg", type: "color", color: "#000000", start: 0, duration: 10000 }] },
    ],
  });
const q = <T extends Element = HTMLElement>(sel: string) => target.querySelector(sel) as T;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
async function choose(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}
async function blur(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new FocusEvent("blur"));
  await settle();
}
async function click(el: HTMLElement) {
  el.click();
  await settle();
}
const overlays = (c: VideoEditorController) => (videoKeystrokeTrack(c.getProject())?.clips ?? []) as VideoTextClip[];
const regions = (c: VideoEditorController) => (c.getProject().tracks.find((t) => t.id === "v1")!.clips[0] as VideoMediaClip).regions ?? [];

describe("VideoKeystrokePanel (Svelte)", () => {
  it("drafts the style, generates shortcut overlays in one undo step, restyles and regenerates", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoKeystrokePanel, { controller: c, clip: "rec" });
    await settle();
    expect(q("[data-video-keystrokes]").textContent).toMatch(/4 key presses recorded/);
    // No track yet: the style is a draft used by the first generation.
    await choose(q<HTMLSelectElement>('select[aria-label="Keystroke position"]'), "top-right");
    expect(videoKeystrokeTrack(c.getProject())).toBeFalsy();
    const generate = q<HTMLButtonElement>("[data-generate-keystrokes]");
    expect(generate.textContent).toMatch(/Generate overlays/);
    await click(generate);
    const first = overlays(c);
    expect(first.map((o) => o.keystroke)).toEqual(["⌘K", "⌘S"]);
    expect(first.every((o) => o.anchor === "top-right")).toBe(true);
    expect(q('[role="status"]').textContent).toMatch(/2 overlays: ⌘K, ⌘S/);
    expect(q("[data-generate-keystrokes]").textContent).toMatch(/Regenerate overlays/);
    // With a track, style changes go to the track and its overlays.
    await blur(q<HTMLInputElement>('input[aria-label="Keystroke size"]'), "60");
    expect(videoKeystrokeTrack(c.getProject())?.keystrokes?.fontSize).toBe(60);
    expect(overlays(c).every((o) => o.fontSize === 60)).toBe(true);
    c.undo();
    await settle();
    expect(overlays(c).every((o) => o.fontSize !== 60)).toBe(true);
    // Showing letters and regenerating replaces this clip's overlays.
    await click(q('input[aria-label="Show letters"]'));
    await click(q("[data-generate-keystrokes]"));
    expect(overlays(c).length).toBeGreaterThan(2);
    c.undo();
    await settle();
    expect(overlays(c).map((o) => o.keystroke)).toEqual(["⌘K", "⌘S"]);
  });

  it("reports an invalid style and is disabled when read-only", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoKeystrokePanel, { controller: c, clip: "rec" });
    await settle();
    await click(q("[data-generate-keystrokes]"));
    await blur(q<HTMLInputElement>('input[aria-label="Keystroke size"]'), "4000");
    expect(q('[role="status"]').textContent).toMatch(/fontSize/);
    cleanups.forEach((fn) => fn());
    cleanups = [];
    const ro = new VideoEditorController({ project: project(), readOnly: true });
    render(VideoKeystrokePanel, { controller: ro, clip: "rec" });
    await settle();
    expect(q<HTMLButtonElement>("[data-generate-keystrokes]").disabled).toBe(true);
    expect(q<HTMLSelectElement>('select[aria-label="Keystroke position"]').disabled).toBe(true);
  });
});

describe("VideoRegionMaskPanel (Svelte)", () => {
  it("adds regions at the playhead, edits them as single undo steps and removes them", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoRegionMaskPanel, { controller: c, clip: "rec" });
    await settle();
    c.seek(2000);
    await settle();
    await click(q('[data-add-region="sensitive"]'));
    expect(regions(c)).toHaveLength(1);
    const [r] = regions(c);
    expect(r).toMatchObject({ id: "region1", kind: "sensitive", from: 2000, to: 5000 });
    expect(q('[data-region="region1"]')).not.toBeNull();
    await blur(q<HTMLInputElement>('input[aria-label="Region region1 x"]'), "100");
    expect(regions(c)[0].bounds?.x).toBe(100);
    await choose(q<HTMLSelectElement>('select[aria-label="Region region1 style"]'), "pixelate");
    await blur(q<HTMLInputElement>('input[aria-label="Region region1 pixel size"]'), "30");
    expect(regions(c)[0]).toMatchObject({ style: "pixelate", pixelSize: 30 });
    c.undo();
    await settle();
    expect(regions(c)[0].pixelSize).toBeUndefined();
    await choose(q<HTMLSelectElement>('select[aria-label="Region region1 kind"]'), "highlight");
    expect(regions(c)[0].kind).toBe("highlight");
    await blur(q<HTMLInputElement>('input[aria-label="Region region1 dim"]'), "0.4");
    expect(regions(c)[0].dim).toBe(0.4);
    await blur(q<HTMLInputElement>('input[aria-label="Region region1 dim"]'), "3");
    expect(q('[role="alert"]').textContent).toMatch(/dim/);
    expect(regions(c)[0].dim).toBe(0.4);
    await click(q('button[aria-label="Remove region region1"]'));
    expect(regions(c)).toHaveLength(0);
  });

  it("is disabled when read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    render(VideoRegionMaskPanel, { controller: c, clip: "rec" });
    await settle();
    expect(q<HTMLButtonElement>('[data-add-region="highlight"]').disabled).toBe(true);
  });
});

describe("VideoEditor (Svelte) keystroke and region sections", () => {
  it("shows them for a media clip with key events, not for a colour clip", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoEditor, { controller: c, showTranscript: false });
    await settle();
    expect(q("[data-keystrokes-section]")).toBeNull();
    c.select(["bg"]);
    await settle();
    expect(q("[data-keystrokes-section]")).toBeNull();
    expect(q("[data-regions-section]")).toBeNull();
    c.select(["rec"]);
    await settle();
    expect(q("[data-keystrokes-section] [data-video-keystrokes]")).not.toBeNull();
    expect(q("[data-regions-section] [data-video-regions]")).not.toBeNull();
  });
});
