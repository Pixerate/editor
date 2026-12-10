import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, parseVideoProject } from "@pixerate/editor/video-editor";
import { VideoAutoZoomPanel, VideoEditor } from "../src/video-editor";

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

/** A 1920 × 1080 screen recording with clicks at 2 s and 9 s on clip "rec", and a colour clip "bg". */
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
          down: [
            { t: 2000, x: 400, y: 300, button: 0 },
            { t: 9000, x: 1500, y: 900, button: 0 },
          ],
          up: [
            { t: 2080, x: 400, y: 300, button: 0 },
            { t: 9080, x: 1500, y: 900, button: 0 },
          ],
        },
      },
    ],
    tracks: [
      { id: "v1", kind: "video", clips: [{ id: "rec", type: "media", asset: "screen", start: 0, duration: 20000 }] },
      { id: "v2", kind: "video", clips: [{ id: "bg", type: "color", color: "#000000", start: 0, duration: 20000 }] },
    ],
  });

const q = <T extends Element = HTMLElement>(sel: string) => target.querySelector(sel) as T;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
async function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function click(el: HTMLElement) {
  el.click();
  await settle();
}
const scaleKeys = (c: VideoEditorController) => (c.getProject().tracks[0].clips[0].transform?.scale as { keys: { t: number; v: number }[] } | undefined)?.keys;

describe("VideoAutoZoomPanel (Svelte)", () => {
  it("plans zooms from the clicks, lists them, and applies them as one undo step", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoAutoZoomPanel, { controller: c, clip: "rec" });
    expect(q('[aria-label="Proposed zooms"]')).toBeNull();
    await click(q("[data-plan-zooms]"));
    expect([...target.querySelectorAll("[data-zoom]")].map((li) => li.getAttribute("data-zoom"))).toEqual(["zoom1", "zoom2"]);
    expect(q('[data-zoom="zoom1"]').textContent).toMatch(/1 click/);
    await click(q("[data-apply-zooms]"));
    expect(scaleKeys(c)?.map((k) => k.v)).toEqual([1, 2, 2, 1, 1, 2, 2, 1]);
    expect(q('[aria-label="Proposed zooms"]')).toBeNull();
    c.undo();
    expect(c.getProject().tracks[0].clips[0].transform).toBeUndefined();
  });

  it("turns a zoom off, sets another's level and target, and uses the parameter row", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoAutoZoomPanel, { controller: c, clip: "rec" });
    await type(q('input[aria-label="Zoom level"]'), "3");
    await click(q("[data-plan-zooms]"));
    expect(q<HTMLInputElement>('input[aria-label="zoom1 level"]').value).toBe("3");
    await click(q('input[aria-label="Use zoom1"]'));
    await type(q('input[aria-label="zoom2 level"]'), "1.5");
    await type(q('input[aria-label="zoom2 target x"]'), "960");
    await click(q("[data-apply-zooms]"));
    expect(scaleKeys(c)!.map((k) => [k.t, k.v])).toEqual([
      [8400, 1],
      [9000, 1.5],
      [10500, 1.5],
      [11100, 1],
    ]);
  });

  it("says why it cannot plan for a clip without events", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoAutoZoomPanel, { controller: c, clip: "bg" });
    await click(q("[data-plan-zooms]"));
    expect(q('[role="alert"]').textContent).toMatch(/media clip/);
  });

  it("shows in the video editor only when the selected clip's asset has events", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoEditor, { controller: c, showTranscript: false });
    await settle();
    expect(q("[data-auto-zoom-section]")).toBeNull();
    c.select(["bg"]);
    await settle();
    expect(q("[data-auto-zoom-section]")).toBeNull();
    c.select(["rec"]);
    await settle();
    expect(q("[data-auto-zoom-section]")).not.toBeNull();
  });
});
