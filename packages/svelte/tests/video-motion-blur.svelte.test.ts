import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, findVideoClip, parseVideoProject } from "@pixerate/editor/video-editor";
import { ClipInspector, VideoMotionBlurPanel } from "../src/video-editor";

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
  parseVideoProject({
    version: 1,
    width: 1920,
    height: 1080,
    fps: 30,
    assets: [],
    tracks: [{ id: "v1", kind: "video", clips: [{ id: "a", type: "color", color: "#000000", start: 0, duration: 2000, transform: { x: { keys: [{ t: 0, v: 0 }, { t: 2000, v: 2000 }] } } }] }],
  });
const q = <T extends Element = HTMLElement>(sel: string) => target.querySelector(sel) as T;
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
async function input(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function blur(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new FocusEvent("blur"));
  await settle();
}
async function change(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
}

describe("VideoMotionBlurPanel (Svelte)", () => {
  it("sets the amount, samples and shutter as single undo steps, and turns it off", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoMotionBlurPanel, { controller: c });
    await settle();
    expect(q("[data-motion-blur-exposure]").textContent).toBe("Off");
    await input(q<HTMLInputElement>('input[aria-label="Motion blur amount"]'), "0.8");
    expect(c.getProject().motionBlur).toEqual({ amount: 0.8 });
    expect(q("[data-motion-blur-exposure]").textContent).toBe("13.3 ms shutter");
    // The moving clip now blurs.
    expect(c.frame(1000).layers[0].motionBlur?.kind).toBe("directional");
    await blur(q<HTMLInputElement>('input[aria-label="Motion blur samples"]'), "12");
    await blur(q<HTMLInputElement>('input[aria-label="Motion blur shutter angle"]'), "270");
    expect(c.getProject().motionBlur).toEqual({ amount: 0.8, samples: 12, shutterAngle: 270 });
    c.undo();
    await settle();
    expect(c.getProject().motionBlur).toEqual({ amount: 0.8, samples: 12 });
    q<HTMLButtonElement>("button").click();
    await settle();
    expect(c.getProject().motionBlur).toBeUndefined();
    expect(c.frame(1000).layers[0].motionBlur).toBeUndefined();
  });

  it("shows samples out of range as an error and changes nothing", async () => {
    const c = new VideoEditorController({ project: { ...project(), motionBlur: { amount: 1 } } });
    render(VideoMotionBlurPanel, { controller: c });
    await settle();
    await blur(q<HTMLInputElement>('input[aria-label="Motion blur samples"]'), "99");
    expect(c.getProject().motionBlur).toEqual({ amount: 1 });
    expect(q('[role="alert"]')?.textContent).toMatch(/samples/);
  });

  it("disables its fields when the editor is read-only", async () => {
    const c = new VideoEditorController({ project: project(), readOnly: true });
    render(VideoMotionBlurPanel, { controller: c });
    await settle();
    expect(q<HTMLInputElement>('input[aria-label="Motion blur amount"]').disabled).toBe(true);
  });

  it("the clip inspector sets and clears a clip's own amount", async () => {
    const c = new VideoEditorController({ project: { ...project(), motionBlur: { amount: 1 } } });
    c.select(["a"]);
    render(ClipInspector, { controller: c });
    await settle();
    const field = q<HTMLInputElement>('input[aria-label="Clip motion blur"]');
    expect(field.placeholder).toBe("Project (1)");
    await change(field, "0");
    expect(findVideoClip(c.getProject(), "a")!.clip.motionBlur).toBe(0);
    expect(c.frame(1000).layers[0].motionBlur).toBeUndefined();
    await change(q<HTMLInputElement>('input[aria-label="Clip motion blur"]'), "");
    expect(findVideoClip(c.getProject(), "a")!.clip.motionBlur).toBeUndefined();
  });
});
