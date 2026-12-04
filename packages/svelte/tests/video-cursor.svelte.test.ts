import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, parseVideoProject, type VideoMediaClip } from "@pixerate/editor/video-editor";
import { VideoCursorPanel, VideoEditor } from "../src/video-editor";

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

/** A 10 s screen recording on clip "rec" with a pointer sweep and a click at 2 s, and a colour clip "bg". */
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
          pointer: Array.from({ length: 41 }, (_, i) => ({ t: i * 100, x: 100 + i * 20, y: 500 })),
          down: [{ t: 2000, x: 500, y: 500, button: 0 }],
          up: [{ t: 2080, x: 500, y: 500, button: 0 }],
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
const cursor = (c: VideoEditorController) => (c.getProject().tracks[0].clips[0] as VideoMediaClip).cursor;

describe("VideoCursorPanel (Svelte)", () => {
  it("adds the cursor, changes its fields as single undo steps, and removes it", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoCursorPanel, { controller: c, clip: "rec" });
    await settle();
    expect(q('select[aria-label="Cursor smoothing"]')).toBeNull();
    await click(q('input[aria-label="Draw cursor"]'));
    expect(cursor(c)).toEqual({});
    await choose(q<HTMLSelectElement>('select[aria-label="Cursor smoothing"]'), "smooth");
    await blur(q<HTMLInputElement>('input[aria-label="Cursor size"]'), "2");
    await choose(q<HTMLSelectElement>('select[aria-label="Click effect"]'), "circle");
    await blur(q<HTMLInputElement>('input[aria-label="Hide when idle"]'), "1500");
    expect(cursor(c)).toEqual({ smoothing: "smooth", size: 2, click: { effect: "circle" }, idleHideMs: 1500 });
    c.undo();
    await settle();
    expect(cursor(c)).toEqual({ smoothing: "smooth", size: 2, click: { effect: "circle" } });
    await blur(q<HTMLInputElement>('input[aria-label="Cursor size"]'), "20");
    expect(q('[role="alert"]').textContent).toMatch(/cursor\.size must be between 0\.25 and 8/);
    expect(cursor(c)?.size).toBe(2);
    await click(q('input[aria-label="Draw cursor"]'));
    expect(cursor(c)).toBeUndefined();
  });

  it("is disabled when the project is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    render(VideoCursorPanel, { controller: c, clip: "rec" });
    await settle();
    expect(q<HTMLInputElement>('input[aria-label="Draw cursor"]').disabled).toBe(true);
  });

  it("shows in the video editor for a clip whose asset has pointer events", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoEditor, { controller: c, showTranscript: false });
    await settle();
    expect(q("[data-cursor-section]")).toBeNull();
    c.select(["bg"]);
    await settle();
    expect(q("[data-cursor-section]")).toBeNull();
    c.select(["rec"]);
    await settle();
    expect(q("[data-cursor-section] [data-video-cursor]")).not.toBeNull();
  });
});
