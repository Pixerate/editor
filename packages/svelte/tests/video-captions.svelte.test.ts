import { describe, it, expect, afterEach } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { VideoEditorController, parseVideoProject, videoCaptionTracks, type VideoTextClip } from "@pixerate/editor/video-editor";
import { VideoCaptionPanel, VideoEditor } from "../src/video-editor";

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
async function blur(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new FocusEvent("blur"));
  await settle();
}
async function click(el: HTMLElement) {
  el.click();
  await settle();
}
const captionTexts = (c: VideoEditorController) => (videoCaptionTracks(c.getProject())[0]?.clips ?? []).map((k) => (k as VideoTextClip).text);

describe("VideoCaptionPanel (Svelte)", () => {
  it("generates captions with a draft style as one undo step, and restyles them", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoCaptionPanel, { controller: c });
    await settle();
    expect(q("[data-video-captions]").textContent).toContain("No captions yet.");
    await choose(q<HTMLSelectElement>('[aria-label="Caption position"]'), "top");
    expect(videoCaptionTracks(c.getProject())).toHaveLength(0);
    await click(q("[data-generate-captions]"));
    expect(captionTexts(c)).toEqual(["Hello and welcome.", "Thanks a lot."]);
    expect(videoCaptionTracks(c.getProject())[0].captions).toMatchObject({ anchor: "top", source: "v1" });
    expect(q('[role="status"]').textContent).toContain("2 captions from 6 words.");
    await choose(q<HTMLSelectElement>('[aria-label="Caption reveal"]'), "word");
    await choose(q<HTMLSelectElement>('[aria-label="Line growth"]'), "center");
    expect(videoCaptionTracks(c.getProject())[0].captions).toMatchObject({ reveal: "word", lineGrowth: "center" });
    await blur(q<HTMLInputElement>('[aria-label="Caption size"]'), "72");
    expect((videoCaptionTracks(c.getProject())[0].clips[0] as VideoTextClip).fontSize).toBe(72);
    c.undo();
    c.undo();
    c.undo();
    c.undo();
    expect(videoCaptionTracks(c.getProject())).toHaveLength(0);
  });

  it("edits a caption from the list, says when it is stale, and exports SRT and VTT", async () => {
    const c = new VideoEditorController({ project: project() });
    render(VideoCaptionPanel, { controller: c });
    await settle();
    await click(q("[data-generate-captions]"));
    await blur(q<HTMLTextAreaElement>('[aria-label="Caption cap2"]'), "Thanks so much.");
    expect(captionTexts(c)).toEqual(["Hello and welcome.", "Thanks so much."]);
    expect(q("[data-captions-stale]")).toBeNull();
    await click(q("[data-export-captions]"));
    expect(q<HTMLTextAreaElement>('[aria-label="Exported captions"]').value).toBe("1\n00:00:00,500 --> 00:00:01,400\nHello and welcome.\n\n2\n00:00:03,000 --> 00:00:03,800\nThanks so much.\n");
    expect(q<HTMLAnchorElement>("[data-download-captions]").getAttribute("download")).toBe("captions.srt");
    await choose(q<HTMLSelectElement>('[aria-label="Caption format"]'), "vtt");
    await click(q("[data-export-captions]"));
    expect(q<HTMLTextAreaElement>('[aria-label="Exported captions"]').value).toContain("<v Bob>Thanks so much.");
    c.apply({ op: "trim_clip", clip: "v", edge: "start", to: 2000 });
    await settle();
    expect(q("[data-captions-stale]")).not.toBeNull();
    await click(q("[data-generate-captions]"));
    expect(captionTexts(c)).toEqual(["Thanks a lot."]);
    expect(q("[data-captions-stale]")).toBeNull();
  });

  it("shows why it cannot caption, and disables changes while read-only", async () => {
    const bare = parseVideoProject({ ...project(), assets: [{ id: "talk", kind: "video", src: "talk.mp4", duration: 10000 }] });
    render(VideoCaptionPanel, { controller: new VideoEditorController({ project: bare }) });
    await settle();
    expect(q("[data-video-captions]").textContent).toContain("Attach a transcript");
    expect(q<HTMLButtonElement>("[data-generate-captions]").disabled).toBe(true);
    const ro = new VideoEditorController({ project: project() });
    ro.setReadOnly(true);
    render(VideoCaptionPanel, { controller: ro });
    await settle();
    expect(q<HTMLButtonElement>("[data-generate-captions]").disabled).toBe(true);
    expect(q<HTMLSelectElement>('[aria-label="Caption reveal"]').disabled).toBe(true);
  });

  it("appears in the video editor when the media has a transcript", async () => {
    render(VideoEditor, { controller: new VideoEditorController({ project: project() }) });
    await settle();
    expect(q("[data-captions-section] [data-video-captions]")).not.toBeNull();
  });
});
