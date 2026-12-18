// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { nameColor } from "@pixerate/editor/color";
import { ColorOrb, ColorSuggestionsTray } from "../src/color";
import { GradientStopBar, LuminousFillEditor } from "../src/gradient";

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

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
  container.remove();
});

describe("React ColorOrb, GradientStopBar & LuminousFillEditor", () => {
  it("renders ColorOrb with perceptual name, orb slider, hue slider, and optional alpha slider", async () => {
    const named = nameColor("#c800de");
    expect(named).not.toBeNull();

    await act(async () => {
      root.render(<ColorOrb value="#c800de" onChange={() => {}} />);
    });

    expect(container.textContent).toContain(named!.name);
    expect(container.querySelector('[aria-label="Saturation and brightness orb"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Hue"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Opacity"]')).toBeNull();

    await act(async () => {
      root.render(<ColorOrb value="#c800de" alpha={true} onChange={() => {}} />);
    });
    expect(container.querySelector('[aria-label="Opacity"]')).not.toBeNull();
  });

  it("reveals suggestions only after the configured settle delay", async () => {
    vi.useFakeTimers();
    await act(async () => {
      root.render(
        <ColorOrb
          value="#3b82f6"
          onChange={() => {}}
          suggestionDelayMs={1500}
          showSuggestions={true}
        />,
      );
    });

    const trayBefore = container.querySelector('[data-suggestions]') as HTMLElement;
    expect(trayBefore.getAttribute("data-suggestions")).toBe("hidden");

    await act(async () => {
      vi.advanceTimersByTime(1400);
    });
    expect(trayBefore.getAttribute("data-suggestions")).toBe("hidden");

    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(trayBefore.getAttribute("data-suggestions")).toBe("visible");
  });

  it("renders standalone ColorSuggestionsTray and fires colour and stop callbacks", async () => {
    const onSelectColor = vi.fn();
    const onAddStop = vi.fn();

    await act(async () => {
      root.render(
        <ColorSuggestionsTray
          baseColor="#3b82f6"
          visible={true}
          onSelectColor={onSelectColor}
          onAddStop={onAddStop}
          position="inline"
        />,
      );
    });

    const addButtons = container.querySelectorAll('button[aria-label$="as gradient stop"]');
    expect(addButtons.length).toBeGreaterThan(0);

    await act(async () => {
      (addButtons[0] as HTMLButtonElement).click();
    });
    expect(onAddStop).toHaveBeenCalledTimes(1);
    expect(onSelectColor).not.toHaveBeenCalled();

    const swatchBtn = container.querySelector(
      '.pixerate-color-suggestions button[aria-label*="(#"]',
    ) as HTMLButtonElement;
    expect(swatchBtn).not.toBeNull();
    await act(async () => {
      swatchBtn.click();
    });
    expect(onSelectColor).toHaveBeenCalledTimes(1);
  });

  it("works standalone as a 1-stop solid strip that expands to 2+ gradient stops", async () => {
    const onChangeStops = vi.fn();
    await act(async () => {
      root.render(
        <GradientStopBar
          stops={[{ id: "s1", offset: 0, color: "#c800de" }]}
          selectedStopId="s1"
          onSelectStop={() => {}}
          onChangeStops={onChangeStops}
        />,
      );
    });

    const addGradientBtn = Array.from(container.querySelectorAll("button")).find((btn) =>
      btn.textContent?.includes("+ Gradient"),
    ) as HTMLButtonElement;
    expect(addGradientBtn).toBeDefined();

    await act(async () => {
      addGradientBtn.click();
    });
    expect(onChangeStops).toHaveBeenCalledTimes(1);
    const [nextStops] = onChangeStops.mock.calls[0];
    expect(nextStops).toHaveLength(2);
  });

  it("disables the space, reverse and remove controls when disabled", async () => {
    const onChangeStops = vi.fn();
    const onChangeInterpolation = vi.fn();
    await act(async () => {
      root.render(
        <GradientStopBar
          stops={[
            { id: "a", offset: 0, color: "#000000" },
            { id: "b", offset: 1, color: "#ffffff" },
          ]}
          onSelectStop={() => {}}
          onChangeStops={onChangeStops}
          onChangeInterpolation={onChangeInterpolation}
          disabled
        />,
      );
    });
    const buttons = Array.from(container.querySelectorAll("button")).filter(
      (b) => !b.getAttribute("aria-label")?.startsWith("Gradient stop"),
    );
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    await act(async () => {
      for (const b of buttons) {
        expect(b.disabled).toBe(true);
        b.click();
      }
    });
    expect(onChangeStops).not.toHaveBeenCalled();
    expect(onChangeInterpolation).not.toHaveBeenCalled();
  });

  it("composes LuminousFillEditor with optional gradient bar and opacity", async () => {
    const onChangeStops = vi.fn();
    await act(async () => {
      root.render(
        <LuminousFillEditor
          stops={[{ id: "s1", offset: 0, color: "#ff6600" }]}
          selectedStopId="s1"
          allowGradient={false}
          alpha={true}
          onChangeStops={onChangeStops}
        />,
      );
    });

    expect(container.querySelector(".pixerate-gradient-stop-bar")).toBeNull();
    expect(container.querySelector('[aria-label="Opacity"]')).not.toBeNull();

    await act(async () => {
      root.render(
        <LuminousFillEditor
          stops={[
            { id: "s1", offset: 0, color: "#ff6600" },
            { id: "s2", offset: 1, color: "#0066ff" },
          ]}
          selectedStopId="s1"
          allowGradient={true}
          onChangeStops={onChangeStops}
        />,
      );
    });

    expect(container.querySelector(".pixerate-gradient-stop-bar")).not.toBeNull();
    expect(container.querySelectorAll('[aria-label^="Gradient stop"]').length).toBe(2);
  });
});
