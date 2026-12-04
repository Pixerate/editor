import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, parseVideoProject, type VideoMediaClip } from "@pixerate/editor/video-editor";
import { VideoEditor, VideoSpeedUpPanel } from "../src/video-editor";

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

/** A 20 s screen recording on clip "rec" with clicks at 1.5, 2.5, 15 and 16.5 s (idle in between), and a colour clip "bg" on a track that does not ripple. */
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
        duration: 20000,
        width: 1920,
        height: 1080,
        events: {
          down: [1500, 2500, 15000, 16500].map((t) => ({ t, x: 400, y: 300, button: 0 })),
          up: [1580, 2580, 15080, 16580].map((t) => ({ t, x: 400, y: 300, button: 0 })),
        },
      },
    ],
    tracks: [
      { id: "v1", kind: "video", clips: [{ id: "rec", type: "media", asset: "screen", start: 0, duration: 20000 }] },
      { id: "v2", kind: "video", syncLocked: false, clips: [{ id: "bg", type: "color", color: "#000000", start: 0, duration: 20000 }] },
    ],
  });

const q = <T extends Element = HTMLElement>(sel: string) => target.querySelector(sel) as T;
const qq = (sel: string) => [...target.querySelectorAll(sel)];
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
async function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function choose(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}
async function click(el: HTMLElement) {
  el.click();
  await settle();
}
const rec = (c: VideoEditorController) => c.getProject().tracks[0].clips[0] as VideoMediaClip;

describe("VideoSpeedUpPanel (Svelte)", () => {
  it("finds idle stretches, applies one, then the rest, each as one undo step", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoSpeedUpPanel, { controller: c, clip: "rec" });
    await click(q("[data-find-speed-ups]"));
    expect(qq("[data-speed-up]").map((li) => li.getAttribute("data-speed-up"))).toEqual(["speed1", "speed2"]);
    expect(q('[data-speed-up="speed1"]').textContent).toMatch(/6× · saves 9\.6 s/);
    await click(q('[data-apply-speed-up="speed1"]'));
    expect(q('[role="alert"]')?.textContent ?? null).toBeNull();
    expect(rec(c).timeRemap).toBeDefined();
    const one = rec(c).duration;
    expect(one).toBeLessThan(20000 - 9000);
    expect(q('[data-speed-up="speed1"]').hasAttribute("data-applied")).toBe(true);
    expect(q('[data-apply-speed-up="speed1"]')).toBeNull();
    await click(q("[data-apply-all-speed-ups]"));
    expect(rec(c).duration).toBeLessThan(one - 2000);
    expect(q('[aria-label="Speed-up suggestions"]')).toBeNull();
    c.undo();
    expect(rec(c).duration).toBeCloseTo(one, 6);
    c.undo();
    expect(rec(c).timeRemap).toBeUndefined();
    expect(rec(c).duration).toBe(20000);
  });

  it("uses the source, factor and min length, and says why a source cannot be used", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoSpeedUpPanel, { controller: c, clip: "rec" });
    await type(q('input[aria-label="Speed-up factor"]'), "4");
    await type(q('input[aria-label="Minimum length"]'), "5000");
    await click(q("[data-find-speed-ups]"));
    expect(qq("[data-speed-up]")).toHaveLength(1);
    expect(q('[data-speed-up="speed1"]').textContent).toMatch(/4×/);
    await choose(q('select[aria-label="Speed-up source"]'), "typing");
    expect(q<HTMLInputElement>('input[aria-label="Speed-up factor"]').value).toBe("3");
    await click(q("[data-find-speed-ups]"));
    expect(q('[role="alert"]').textContent).toMatch(/no typing/);
    await choose(q('select[aria-label="Speed-up source"]'), "pauses");
    await click(q("[data-find-speed-ups]"));
    expect(q('[role="alert"]').textContent).toMatch(/no transcript/);
  });

  it("shows in the video editor for a video clip and marks the found stretches on the timeline", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoEditor, { controller: c, showTranscript: false });
    await settle();
    expect(q("[data-speed-up-section]")).toBeNull();
    c.select(["bg"]);
    await settle();
    expect(q("[data-speed-up-section]")).toBeNull();
    c.select(["rec"]);
    await settle();
    expect(q("[data-speed-up-section]")).not.toBeNull();
    expect(qq('[data-video-highlight="rec"]')).toHaveLength(0);
    await click(q("[data-find-speed-ups]"));
    const marks = qq('[data-video-highlight="rec"]');
    expect(marks).toHaveLength(2);
    expect(marks[0].getAttribute("title")).toMatch(/speed1: 6×/);
    await click(q("[data-apply-all-speed-ups]"));
    expect(qq('[data-video-highlight="rec"]')).toHaveLength(0);
  });
});
