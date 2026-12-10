// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { VideoEditorController, parseVideoProject, videoCaptionTracks, type VideoTextClip } from "@pixerate/editor/video-editor";
import { VideoCaptionPanel, VideoEditor } from "../src/video-editor";

/** A talk on clip "v" whose asset has a word transcript with two speakers. */
const project = () =>
  parseVideoProject({
    version: 1,
    width: 1920,
    height: 1080,
    fps: 30,
    assets: [
      {
        id: "talk",
        kind: "video",
        src: "talk.mp4",
        duration: 10000,
        speakers: [{ id: "ada", name: "Ada" }, { id: "bob", name: "Bob" }],
        transcript: [
          { word: "Hello", start: 500, end: 800, speaker: "ada" },
          { word: "and", start: 850, end: 1000, speaker: "ada" },
          { word: "welcome.", start: 1050, end: 1400, speaker: "ada" },
          { word: "Thanks", start: 3000, end: 3300, speaker: "bob" },
          { word: "a", start: 3350, end: 3400, speaker: "bob" },
          { word: "lot.", start: 3450, end: 3800, speaker: "bob" },
        ],
      },
    ],
    tracks: [{ id: "v1", kind: "video", clips: [{ id: "v", type: "media", asset: "talk", start: 0, duration: 10000 }] }],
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
async function blur(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  await settle();
}
async function click(el: HTMLElement) {
  act(() => el.click());
  await settle();
}
const captionTexts = (c: VideoEditorController) => (videoCaptionTracks(c.getProject())[0]?.clips ?? []).map((k) => (k as VideoTextClip).text);

describe("VideoCaptionPanel", () => {
  it("generates captions with a draft style as one undo step, and restyles them", async () => {
    const controller = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoCaptionPanel controller={controller} />));
    await settle();
    expect(container.textContent).toContain("No captions yet.");
    await choose($<HTMLSelectElement>('[aria-label="Caption position"]'), "top");
    expect(videoCaptionTracks(controller.getProject())).toHaveLength(0);
    await click($('[data-generate-captions]'));
    expect(captionTexts(controller)).toEqual(["Hello and welcome.", "Thanks a lot."]);
    expect(videoCaptionTracks(controller.getProject())[0].captions).toMatchObject({ anchor: "top", source: "v1" });
    expect(container.textContent).toContain("2 captions from 6 words.");
    // The reveal fields show once word reveal is on, and apply to the track at once.
    await choose($<HTMLSelectElement>('[aria-label="Caption reveal"]'), "word");
    await choose($<HTMLSelectElement>('[aria-label="Line growth"]'), "center");
    expect(videoCaptionTracks(controller.getProject())[0].captions).toMatchObject({ reveal: "word", lineGrowth: "center" });
    await blur($<HTMLInputElement>('[aria-label="Caption size"]'), "72");
    expect((videoCaptionTracks(controller.getProject())[0].clips[0] as VideoTextClip).fontSize).toBe(72);
    controller.undo();
    controller.undo();
    controller.undo();
    controller.undo();
    expect(videoCaptionTracks(controller.getProject())).toHaveLength(0);
  });

  it("edits a caption from the list, says when it is stale, and exports SRT and VTT", async () => {
    const controller = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoCaptionPanel controller={controller} />));
    await settle();
    await click($("[data-generate-captions]"));
    await blur($<HTMLTextAreaElement>('[aria-label="Caption cap2"]'), "Thanks so much.");
    expect(captionTexts(controller)).toEqual(["Hello and welcome.", "Thanks so much."]);
    expect($("[data-captions-stale]")).toBeNull();
    await click($("[data-export-captions]"));
    const out = $<HTMLTextAreaElement>('[aria-label="Exported captions"]');
    expect(out.value).toBe("1\n00:00:00,500 --> 00:00:01,400\nHello and welcome.\n\n2\n00:00:03,000 --> 00:00:03,800\nThanks so much.\n");
    expect($<HTMLAnchorElement>("[data-download-captions]").getAttribute("download")).toBe("captions.srt");
    await choose($<HTMLSelectElement>('[aria-label="Caption format"]'), "vtt");
    await click($("[data-export-captions]"));
    expect($<HTMLTextAreaElement>('[aria-label="Exported captions"]').value).toContain("<v Bob>Thanks so much.");
    // A cut after generation makes them stale; regenerating reflows them.
    act(() => void controller.apply({ op: "trim_clip", clip: "v", edge: "start", to: 2000 }));
    await settle();
    expect($("[data-captions-stale]")).not.toBeNull();
    await click($("[data-generate-captions]"));
    expect(captionTexts(controller)).toEqual(["Thanks a lot."]);
    expect($("[data-captions-stale]")).toBeNull();
  });

  it("shows why it cannot caption, and disables changes while read-only", async () => {
    const bare = parseVideoProject({ ...project(), assets: [{ id: "talk", kind: "video", src: "talk.mp4", duration: 10000 }] });
    const controller = new VideoEditorController({ project: bare });
    act(() => root.render(<VideoCaptionPanel controller={controller} />));
    await settle();
    expect(container.textContent).toContain("Attach a transcript");
    expect($<HTMLButtonElement>("[data-generate-captions]").disabled).toBe(true);
    const ro = new VideoEditorController({ project: project() });
    ro.setReadOnly(true);
    act(() => root.render(<VideoCaptionPanel controller={ro} />));
    await settle();
    expect($<HTMLButtonElement>("[data-generate-captions]").disabled).toBe(true);
    expect($<HTMLSelectElement>('[aria-label="Caption reveal"]').disabled).toBe(true);
  });

  it("appears in the video editor when the media has a transcript", async () => {
    const controller = new VideoEditorController({ project: project() });
    act(() => root.render(<VideoEditor controller={controller} />));
    await settle();
    expect($("[data-captions-section] [data-video-captions]")).not.toBeNull();
  });
});
