// @vitest-environment jsdom
// Elastic intro / outro retiming, exit-pinned clips and title reference sizes (#650), in the inspectors.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AnimationEditorController, type MotionScene } from "@pixerate/editor/animation-editor";
import { VideoEditorController, findVideoClip, parseVideoProject, videoClipExitTiming } from "@pixerate/editor/video-editor";
import { SceneSettings } from "../src/animation-editor";
import { ClipInspector } from "../src/video-editor";

const square = (x: number) => [{ closed: true, anchors: [{ x, y: 10 }, { x: x + 40, y: 10 }, { x: x + 40, y: 50 }, { x, y: 50 }] }];
const SCENE: MotionScene = {
  version: 1,
  name: "demo",
  artwork: { width: 200, height: 100, nodes: [{ id: "box", type: "path", fill: "#ef4444", subpaths: square(10) }] },
  shots: [
    { id: "in", run: [{ type: "enter", targets: ["box"], duration: 400 }], hold: 400 },
    { id: "out", run: [{ type: "exit", targets: ["box"], duration: 400 }], hold: 0 },
  ],
};
const project = () =>
  parseVideoProject({
    version: 1,
    width: 1080,
    height: 1920,
    fps: 25,
    assets: [],
    tracks: [{ id: "v1", kind: "video", clips: [{ id: "t", type: "text", text: "Hi", start: 0, duration: 4000, animateOut: { effect: "fade", duration: 500 }, opacity: { keys: [{ t: 0, v: 0 }, { t: 500, v: 1 }] } }] }],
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
function change(el: HTMLSelectElement | HTMLInputElement, value: string) {
  act(() => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
/** Types into a commit-on-blur input and leaves it. */
function commit(el: HTMLInputElement, value: string) {
  act(() => {
    el.focus();
    el.value = value;
    el.blur();
  });
}

describe("elastic scene settings (React)", () => {
  it("protects an intro and outro, fits only the middle, and clears, one undo step each", () => {
    const controller = new AnimationEditorController({ scene: SCENE });
    act(() => root.render(<SceneSettings controller={controller} />));
    commit($<HTMLInputElement>('input[aria-label="Protected intro"]'), "400");
    commit($<HTMLInputElement>('input[aria-label="Protected outro"]'), "400");
    expect(controller.getScene().stretch).toEqual({ start: 400, end: 800 });
    change($<HTMLInputElement>('input[aria-label="Fit to"]'), "3");
    act(() => $<HTMLButtonElement>("[data-fit]").click());
    expect(controller.getScene().stretch).toEqual({ start: 400, end: 800, duration: 3000 });
    expect(controller.getState().duration).toBe(3000);
    // The shots keep their speeds: only the stretch changed.
    expect(controller.getScene().shots.every((s) => s.speed === undefined)).toBe(true);
    expect($("[data-stretch-info]").textContent).toContain("Plays 400 / 2200 / 400 ms");
    act(() => controller.undo());
    expect(controller.getScene().stretch).toEqual({ start: 400, end: 800 });
    commit($<HTMLInputElement>('input[aria-label="Protected intro"]'), "1000");
    expect($('[role="alert"]').textContent).toContain("protect at most 1200 ms");
    act(() => $<HTMLButtonElement>('button[aria-label="Clear stretch"]').click());
    expect(controller.getScene().stretch).toBeUndefined();
    controller.destroy();
  });
});

describe("clip retiming in the inspector (React)", () => {
  it("times the exit by hand and pins it again", () => {
    const c = new VideoEditorController({ project: project() });
    c.select(["t"]);
    act(() => root.render(<ClipInspector controller={c} />));
    const exit = () => $<HTMLInputElement>('input[aria-label="Exit at"]');
    expect(exit().placeholder).toBe("pinned to end");
    commit(exit(), "1500");
    expect(videoClipExitTiming(findVideoClip(c.getProject(), "t")!.clip)).toEqual({ start: 1500, end: 2000, pinned: false });
    commit(exit(), "9000");
    expect($('[role="alert"]').textContent).toContain("must start before 4000 ms");
    commit(exit(), "");
    expect(findVideoClip(c.getProject(), "t")!.clip.animateOut).toEqual({ effect: "fade", duration: 500 });
  });

  it("sets and clears an elastic intro and outro, and refits on a trim", () => {
    const c = new VideoEditorController({ project: project() });
    c.select(["t"]);
    act(() => root.render(<ClipInspector controller={c} />));
    commit($<HTMLInputElement>('input[aria-label="Protected intro"]'), "500");
    commit($<HTMLInputElement>('input[aria-label="Protected outro"]'), "500");
    expect(findVideoClip(c.getProject(), "t")!.clip.stretch).toEqual({ start: 500, end: 3500, length: 4000 });
    act(() => void c.apply({ op: "trim_clip", clip: "t", edge: "end", to: 8000 }, "Extend"));
    expect($("[data-stretch-info]").textContent).toContain("Plays 500 / 7000 / 500 ms");
    act(() => $<HTMLButtonElement>('button[aria-label="Clear stretch"]').click());
    expect(findVideoClip(c.getProject(), "t")!.clip.stretch).toBeUndefined();
  });

  it("picks the frame size a title was laid out for", () => {
    const c = new VideoEditorController({ project: project() });
    c.select(["t"]);
    act(() => root.render(<ClipInspector controller={c} />));
    change($<HTMLSelectElement>('select[aria-label="Laid out for"]'), "1920x1080");
    expect((findVideoClip(c.getProject(), "t")!.clip as { reference?: unknown }).reference).toEqual({ width: 1920, height: 1080 });
    expect(c.frame(1000).layers[0].text?.fontSize).toBeCloseTo(36);
    change($<HTMLSelectElement>('select[aria-label="Laid out for"]'), "");
    expect((findVideoClip(c.getProject(), "t")!.clip as { reference?: unknown }).reference).toBeUndefined();
  });
});
