import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { flushSync, mount, unmount } from "svelte";
import { nameColor } from "@pixerate/editor/color";
import { ColorOrb, ColorSuggestionsTray } from "../src/color";
import { GradientStopBar, LuminousFillEditor } from "../src/gradient";

let cleanups: (() => void)[] = [];

beforeEach(() => {
  cleanups = [];
});

afterEach(() => {
  vi.useRealTimers();
  cleanups.forEach((fn) => fn());
  cleanups = [];
});

function render(component: any, props: Record<string, any>) {
  const target = document.createElement("div");
  document.body.appendChild(target);
  const instance = mount(component, { target, props });
  flushSync();
  cleanups.push(() => {
    unmount(instance);
    target.remove();
  });
  return { target, instance };
}

describe("Svelte ColorOrb, GradientStopBar & LuminousFillEditor", () => {
  it("renders ColorOrb with perceptual name, orb slider, hue slider, and optional alpha slider", () => {
    const named = nameColor("#c800de");
    expect(named).not.toBeNull();

    const { target } = render(ColorOrb, {
      value: "#c800de",
      onchange: () => {},
    });

    expect(target.textContent).toContain(named!.name);
    expect(target.querySelector('[aria-label="Saturation and brightness orb"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Hue"]')).not.toBeNull();
    expect(target.querySelector('[aria-label="Opacity"]')).toBeNull();

    const { target: withAlpha } = render(ColorOrb, {
      value: "#c800de",
      alpha: true,
      onchange: () => {},
    });
    expect(withAlpha.querySelector('[aria-label="Opacity"]')).not.toBeNull();
  });

  it("reveals suggestions after the configured settle delay", () => {
    vi.useFakeTimers();
    const { target } = render(ColorOrb, {
      value: "#3b82f6",
      onchange: () => {},
      suggestionDelayMs: 1500,
      showSuggestions: true,
    });

    const tray = target.querySelector("[data-suggestions]") as HTMLElement;
    expect(tray.getAttribute("data-suggestions")).toBe("hidden");

    vi.advanceTimersByTime(1400);
    flushSync();
    expect(tray.getAttribute("data-suggestions")).toBe("hidden");

    vi.advanceTimersByTime(150);
    flushSync();
    expect(tray.getAttribute("data-suggestions")).toBe("visible");
  });

  it("renders standalone ColorSuggestionsTray and handles selection and stop addition", () => {
    const onSelectColor = vi.fn();
    const onAddStop = vi.fn();

    const { target } = render(ColorSuggestionsTray, {
      baseColor: "#3b82f6",
      visible: true,
      onSelectColor,
      onAddStop,
      position: "inline",
    });

    const addBtn = target.querySelector('button[aria-label$="as gradient stop"]') as HTMLButtonElement;
    expect(addBtn).not.toBeNull();
    addBtn.click();
    flushSync();
    expect(onAddStop).toHaveBeenCalledTimes(1);
    expect(onSelectColor).not.toHaveBeenCalled();
  });

  it("works standalone as a 1-stop solid strip that expands to 2+ gradient stops", () => {
    const onChangeStops = vi.fn();
    const { target } = render(GradientStopBar, {
      stops: [{ id: "s1", offset: 0, color: "#c800de" }],
      selectedStopId: "s1",
      onSelectStop: () => {},
      onChangeStops,
    });

    const addGradientBtn = Array.from(target.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("+ Gradient"),
    ) as HTMLButtonElement;
    expect(addGradientBtn).toBeDefined();
    addGradientBtn.click();
    flushSync();
    expect(onChangeStops).toHaveBeenCalledTimes(1);
    expect(onChangeStops.mock.calls[0][0]).toHaveLength(2);
  });

  it("disables the space, reverse and remove controls when disabled", () => {
    const onChangeStops = vi.fn();
    const onChangeInterpolation = vi.fn();
    const { target } = render(GradientStopBar, {
      stops: [
        { id: "a", offset: 0, color: "#000000" },
        { id: "b", offset: 1, color: "#ffffff" },
      ],
      onSelectStop: () => {},
      onChangeStops,
      onChangeInterpolation,
      disabled: true,
    });
    const buttons = Array.from(target.querySelectorAll("button")).filter(
      (b) => !b.getAttribute("aria-label")?.startsWith("Gradient stop"),
    ) as HTMLButtonElement[];
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    for (const b of buttons) {
      expect(b.disabled).toBe(true);
      b.click();
    }
    flushSync();
    expect(onChangeStops).not.toHaveBeenCalled();
    expect(onChangeInterpolation).not.toHaveBeenCalled();
  });

  it("composes LuminousFillEditor with optional gradient bar and opacity", () => {
    const { target } = render(LuminousFillEditor, {
      stops: [{ id: "s1", offset: 0, color: "#ff6600" }],
      selectedStopId: "s1",
      allowGradient: false,
      alpha: true,
      onChangeStops: () => {},
    });

    expect(target.querySelector(".pixerate-gradient-stop-bar")).toBeNull();
    expect(target.querySelector('[aria-label="Opacity"]')).not.toBeNull();

    const { target: gradTarget } = render(LuminousFillEditor, {
      stops: [
        { id: "s1", offset: 0, color: "#ff6600" },
        { id: "s2", offset: 1, color: "#0066ff" },
      ],
      selectedStopId: "s1",
      allowGradient: true,
      onChangeStops: () => {},
    });
    expect(gradTarget.querySelector(".pixerate-gradient-stop-bar")).not.toBeNull();
    expect(gradTarget.querySelectorAll('[aria-label^="Gradient stop"]').length).toBe(2);
  });
});
