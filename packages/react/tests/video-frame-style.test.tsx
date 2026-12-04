// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoEditorController, findVideoClip, parseVideoProject } from "@pixerate/editor/video-editor";
import { VideoFrameStylePanel } from "../src/video-editor";

const project = () =>
  parseVideoProject({ version: 1, width: 1920, height: 1080, fps: 25, assets: [], tracks: [{ id: "v1", kind: "video", clips: [{ id: "a", type: "color", color: "#000000", start: 0, duration: 2000 }] }] });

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
async function change(el: HTMLSelectElement, value: string) {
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

describe("VideoFrameStylePanel (React)", () => {
  it("sets the aspect, padding and background as single undo steps, and clears them", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoFrameStylePanel controller={c} />));
    await settle();
    expect($("[data-frame-output]").textContent).toBe("1920 × 1080");
    await change($<HTMLSelectElement>('select[aria-label="Frame aspect"]'), "9:16");
    expect(c.getProject().frame).toEqual({ aspect: "9:16" });
    expect($("[data-frame-output]").textContent).toBe("1080 × 1920");
    await blur($<HTMLInputElement>('input[aria-label="Frame padding"]'), "0.05");
    expect(c.getProject().frame?.padding).toBe(0.05);
    await change($<HTMLSelectElement>('select[aria-label="Frame background"]'), "gradient");
    expect(c.getProject().frame?.background).toEqual({ type: "gradient", from: "#1e3a8a", to: "#9333ea" });
    expect($('input[aria-label="Gradient start"]')).not.toBeNull();
    c.undo();
    await settle();
    expect(c.getProject().frame).toEqual({ aspect: "9:16", padding: 0.05 });
    act(() => $<HTMLButtonElement>("button").click());
    await settle();
    expect(c.getProject().frame).toBeUndefined();
    expect($("[data-frame-output]").textContent).toBe("1920 × 1080");
  });

  it("shows a padding out of range as an error and changes nothing", async () => {
    const c = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoFrameStylePanel controller={c} />));
    await settle();
    await blur($<HTMLInputElement>('input[aria-label="Frame padding"]'), "0.9");
    expect(c.getProject().frame).toBeUndefined();
    expect($('[role="alert"]')?.textContent).toMatch(/padding/);
  });

  it("disables its fields when the editor is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    act(() => root.render(<VideoFrameStylePanel controller={c} />));
    await settle();
    expect($<HTMLSelectElement>('select[aria-label="Frame aspect"]').disabled).toBe(true);
  });
});
