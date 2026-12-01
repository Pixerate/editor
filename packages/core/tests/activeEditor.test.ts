import { describe, it, expect, beforeAll, vi } from "vitest";
import { JSDOM } from "jsdom";
import { isEditorElementActive } from "../src";

beforeAll(() => {
  const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>");
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("window", dom.window);
});

describe("isEditorElementActive", () => {
  it("returns false for null, body, documentElement, and non-editable elements", () => {
    expect(isEditorElementActive(null)).toBe(false);
    expect(isEditorElementActive(document.body)).toBe(false);
    expect(isEditorElementActive(document.documentElement)).toBe(false);

    const div = document.createElement("div");
    document.body.appendChild(div);
    expect(isEditorElementActive(div)).toBe(false);
    div.remove();
  });

  it("detects ProseMirror / TipTap containers and descendants (including text nodes)", () => {
    const pm = document.createElement("div");
    pm.className = "ProseMirror";
    const p = document.createElement("p");
    p.textContent = "Hello";
    pm.appendChild(p);
    document.body.appendChild(pm);

    expect(isEditorElementActive(pm)).toBe(true);
    expect(isEditorElementActive(p)).toBe(true);
    expect(isEditorElementActive(p.firstChild)).toBe(true);

    pm.remove();
  });

  it("treats a read-only ProseMirror editor as inactive, like a read-only textarea", () => {
    const pm = document.createElement("div");
    pm.className = "ProseMirror";
    pm.setAttribute("contenteditable", "false");
    const p = document.createElement("p");
    p.textContent = "Read only";
    pm.appendChild(p);
    document.body.appendChild(pm);
    expect(isEditorElementActive(pm)).toBe(false);
    expect(isEditorElementActive(p.firstChild)).toBe(false);

    pm.setAttribute("contenteditable", "true");
    expect(isEditorElementActive(p.firstChild)).toBe(true);
    pm.remove();
  });

  it("detects contenteditable and role=textbox", () => {
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    document.body.appendChild(editable);
    expect(isEditorElementActive(editable)).toBe(true);
    editable.remove();

    const nonEditable = document.createElement("div");
    nonEditable.setAttribute("contenteditable", "false");
    document.body.appendChild(nonEditable);
    expect(isEditorElementActive(nonEditable)).toBe(false);
    nonEditable.remove();

    const textbox = document.createElement("div");
    textbox.setAttribute("role", "textbox");
    document.body.appendChild(textbox);
    expect(isEditorElementActive(textbox)).toBe(true);
    textbox.setAttribute("aria-readonly", "true");
    expect(isEditorElementActive(textbox)).toBe(false);
    textbox.remove();
  });

  it("detects editable textarea and text-like inputs while ignoring non-text and disabled/readonly inputs", () => {
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    expect(isEditorElementActive(textarea)).toBe(true);
    textarea.readOnly = true;
    expect(isEditorElementActive(textarea)).toBe(false);
    textarea.remove();

    const textInput = document.createElement("input");
    textInput.type = "text";
    document.body.appendChild(textInput);
    expect(isEditorElementActive(textInput)).toBe(true);
    textInput.disabled = true;
    expect(isEditorElementActive(textInput)).toBe(false);
    textInput.remove();

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    document.body.appendChild(checkbox);
    expect(isEditorElementActive(checkbox)).toBe(false);
    checkbox.remove();
  });

  it("falls back to document.activeElement when target is omitted", () => {
    const input = document.createElement("input");
    input.type = "search";
    document.body.appendChild(input);
    input.focus();
    expect(isEditorElementActive()).toBe(true);
    input.blur();
    expect(isEditorElementActive()).toBe(false);
    input.remove();
  });
});
