// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoEditorController, parseVideoProject } from "@pixerate/editor/video-editor";
import { VideoEditor, VideoLayoutPanel } from "../src/video-editor";

/** A 10 s screen recording on track "v1" (with pointer events) and a webcam on track "cam" above it. */
const raw = () => ({
  version: 1,
  width: 1920,
  height: 1080,
  fps: 30,
  assets: [
    { id: "screen", kind: "video", src: "screen.mp4", duration: 10000, width: 1920, height: 1080, events: { pointer: [{ t: 0, x: 10, y: 10 }] } },
    { id: "webcam", kind: "video", src: "webcam.mp4", duration: 10000, width: 1280, height: 720 },
  ],
  tracks: [
    { id: "cam", kind: "video", name: "Webcam", clips: [{ id: "face", type: "media", asset: "webcam", start: 0, duration: 10000 }] },
    { id: "v1", kind: "video", clips: [{ id: "rec", type: "media", asset: "screen", start: 0, duration: 10000 }] },
  ],
});
const project = () => parseVideoProject(raw());

let container: HTMLDivElement;
let root: any;
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const $ = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T;
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
async function choose(el: HTMLSelectElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
async function blur(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await settle();
}
async function click(el: HTMLElement) {
  act(() => el.click());
  await settle();
}
const layouts = (c: VideoEditorController) => c.getProject().layouts ?? [];

describe("VideoLayoutPanel (React)", () => {
  it("adds a range at the playhead with a preset, switches it, edits it and removes it, each as one undo step", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoLayoutPanel controller={c} />));
    await settle();
    expect($<HTMLSelectElement>('select[aria-label="Layout screen track"]').value).toBe("v1");
    expect($<HTMLSelectElement>('select[aria-label="Layout camera track"]').value).toBe("cam");
    await click($('[data-layout-preset="camera-full"]'));
    expect(layouts(c)).toEqual([expect.objectContaining({ start: 0, end: 5000, type: "camera-full", screen: "v1", camera: "cam" })]);
    expect($('[role="status"]').textContent).toMatch(/Added camera full from 0.00 s to 5.00 s/);
    // The range under the playhead switches type instead of adding one.
    await click($('[data-layout-preset="camera-overlay"]'));
    expect(layouts(c)).toHaveLength(1);
    expect(layouts(c)[0].type).toBe("camera-overlay");
    await choose($<HTMLSelectElement>('select[aria-label="Bubble position"]'), "top-left");
    await blur($<HTMLInputElement>('input[aria-label="Bubble size"]'), "20");
    await click($('input[aria-label="Shrink while zoomed"]'));
    expect(layouts(c)[0].overlay).toEqual({ anchor: "top-left", size: 0.2, shrinkWhenZoomed: true });
    await blur($<HTMLInputElement>('input[aria-label="Layout transition"]'), "500");
    expect(layouts(c)[0].transition).toEqual({ duration: 500 });
    act(() => c.undo());
    await settle();
    expect(layouts(c)[0].transition).toBeUndefined();
    // A second range at the playhead, after a gap, runs to the project's end.
    act(() => c.seek(6000));
    await settle();
    expect($("[data-layout-range]")).toBeNull();
    await click($('[data-layout-preset="split"]'));
    expect(layouts(c).map((r) => [r.start, r.end, r.type])).toEqual([[0, 5000, "camera-overlay"], [6000, 10000, "split"]]);
    await choose($<HTMLSelectElement>('select[aria-label="Split direction"]'), "vertical");
    await blur($<HTMLInputElement>('input[aria-label="Split ratio"]'), "65");
    await click($('input[aria-label="Camera first"]'));
    expect(layouts(c)[1].split).toEqual({ direction: "vertical", ratio: 0.65, flip: true });
    // Moving the split's start into the first range is refused with the reason.
    await blur($<HTMLInputElement>('input[aria-label="Layout start"]'), "4");
    expect($('[role="status"]').textContent).toMatch(/overlaps/);
    await blur($<HTMLInputElement>('input[aria-label="Layout start"]'), "5");
    expect(layouts(c)[1].start).toBe(5000);
    // The list seeks; remove takes the range under the playhead.
    await click($("[data-layout-item]"));
    expect(c.getState().time).toBe(0);
    await click($("[data-remove-layout]"));
    expect(layouts(c).map((r) => r.type)).toEqual(["split"]);
    act(() => c.undo());
    await settle();
    expect(layouts(c)).toHaveLength(2);
  });

  it("binds new ranges to the chosen tracks and is disabled when read-only", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoLayoutPanel controller={c} />));
    await settle();
    await choose($<HTMLSelectElement>('select[aria-label="Layout screen track"]'), "cam");
    await choose($<HTMLSelectElement>('select[aria-label="Layout camera track"]'), "v1");
    expect(layouts(c)).toHaveLength(0);
    await click($('[data-layout-preset="screen-only"]'));
    expect(layouts(c)[0]).toMatchObject({ screen: "cam", camera: "v1", type: "screen-only" });
    act(() => root.render(<VideoLayoutPanel controller={new VideoEditorController({ project: project(), readOnly: true })} />));
    await settle();
    expect($<HTMLButtonElement>('[data-layout-preset="split"]').disabled).toBe(true);
  });

  it("shows in the VideoEditor with two video tracks", async () => {
    act(() => root.render(<VideoEditor controller={new VideoEditorController({ project: project() })} />));
    await settle();
    expect($("[data-layout-section]")).toBeTruthy();
    const single = parseVideoProject({ ...raw(), tracks: [raw().tracks[1]] });
    act(() => root.render(<VideoEditor controller={new VideoEditorController({ project: single })} />));
    await settle();
    expect($("[data-layout-section]")).toBeNull();
  });
});
