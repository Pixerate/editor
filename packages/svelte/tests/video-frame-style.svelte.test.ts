import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, findVideoClip, parseVideoProject } from "@pixerate/editor/video-editor";
import { VideoFrameStylePanel } from "../src/video-editor";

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

const project = () =>
  parseVideoProject({ version: 1, width: 1920, height: 1080, fps: 25, assets: [], tracks: [{ id: "v1", kind: "video", clips: [{ id: "a", type: "color", color: "#000000", start: 0, duration: 2000 }] }] });
const q = <T extends Element = HTMLElement>(sel: string) => target.querySelector(sel) as T;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
async function change(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}
async function blur(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new FocusEvent("blur"));
  await settle();
}

describe("VideoFrameStylePanel (Svelte)", () => {
  it("sets the aspect, padding and background as single undo steps, and clears them", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoFrameStylePanel, { controller: c });
    await settle();
    expect(q("[data-frame-output]").textContent).toBe("1920 × 1080");
    await change(q<HTMLSelectElement>('select[aria-label="Frame aspect"]'), "9:16");
    expect(c.getProject().frame).toEqual({ aspect: "9:16" });
    expect(q("[data-frame-output]").textContent).toBe("1080 × 1920");
    await blur(q<HTMLInputElement>('input[aria-label="Frame padding"]'), "0.05");
    expect(c.getProject().frame?.padding).toBe(0.05);
    await change(q<HTMLSelectElement>('select[aria-label="Frame background"]'), "gradient");
    expect(c.getProject().frame?.background).toEqual({ type: "gradient", from: "#1e3a8a", to: "#9333ea" });
    expect(q('input[aria-label="Gradient start"]')).not.toBeNull();
    c.undo();
    await settle();
    expect(c.getProject().frame).toEqual({ aspect: "9:16", padding: 0.05 });
    q<HTMLButtonElement>("button").click();
    await settle();
    expect(c.getProject().frame).toBeUndefined();
    expect(q("[data-frame-output]").textContent).toBe("1920 × 1080");
  });

  it("shows a padding out of range as an error and changes nothing", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoFrameStylePanel, { controller: c });
    await settle();
    await blur(q<HTMLInputElement>('input[aria-label="Frame padding"]'), "0.9");
    expect(c.getProject().frame).toBeUndefined();
    expect(q('[role="alert"]')?.textContent).toMatch(/padding/);
  });

  it("disables its fields when the editor is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    render(VideoFrameStylePanel, { controller: c });
    await settle();
    expect(q<HTMLSelectElement>('select[aria-label="Frame aspect"]').disabled).toBe(true);
  });
});
