// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoEditorController, parseVideoProject, type VideoMediaClip } from "@pixerate/editor/video-editor";
import { VideoCursorPanel, VideoEditor } from "../src/video-editor";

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
const cursor = (c: VideoEditorController) => (c.getProject().tracks[0].clips[0] as VideoMediaClip).cursor;

describe("VideoCursorPanel (React)", () => {
  it("adds the cursor, changes its fields as single undo steps, and removes it", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoCursorPanel controller={c} clip="rec" />));
    await settle();
    expect($('select[aria-label="Cursor smoothing"]')).toBeNull();
    await click($('input[aria-label="Draw cursor"]'));
    expect(cursor(c)).toEqual({});
    await choose($<HTMLSelectElement>('select[aria-label="Cursor smoothing"]'), "smooth");
    await blur($<HTMLInputElement>('input[aria-label="Cursor size"]'), "2");
    await choose($<HTMLSelectElement>('select[aria-label="Click effect"]'), "circle");
    await blur($<HTMLInputElement>('input[aria-label="Hide when idle"]'), "1500");
    expect(cursor(c)).toEqual({ smoothing: "smooth", size: 2, click: { effect: "circle" }, idleHideMs: 1500 });
    act(() => c.undo());
    await settle();
    expect(cursor(c)).toEqual({ smoothing: "smooth", size: 2, click: { effect: "circle" } });
    await blur($<HTMLInputElement>('input[aria-label="Cursor size"]'), "20");
    expect($('[role="alert"]').textContent).toMatch(/cursor\.size must be between 0\.25 and 8/);
    expect(cursor(c)?.size).toBe(2);
    await click($('input[aria-label="Draw cursor"]'));
    expect(cursor(c)).toBeUndefined();
  });

  it("is disabled when the project is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    act(() => root.render(<VideoCursorPanel controller={c} clip="rec" />));
    await settle();
    expect($<HTMLInputElement>('input[aria-label="Draw cursor"]').disabled).toBe(true);
  });

  it("shows in the video editor for a clip whose asset has pointer events", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoEditor controller={c} showTranscript={false} />));
    await settle();
    expect($("[data-cursor-section]")).toBeNull();
    act(() => c.select(["bg"]));
    await settle();
    expect($("[data-cursor-section]")).toBeNull();
    act(() => c.select(["rec"]));
    await settle();
    expect($("[data-cursor-section] [data-video-cursor]")).not.toBeNull();
  });
});
