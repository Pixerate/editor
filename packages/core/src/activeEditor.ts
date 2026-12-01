const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/**
 * Returns true when `target` (or `document.activeElement`) is an active text/rich-text
 * editor or editable form field, so host lifecycle utilities (such as non-disruptive
 * version-update deferral) do not need to hardcode `.ProseMirror` DOM selectors.
 */
export function isEditorElementActive(target?: EventTarget | null): boolean {
  const raw =
    target ??
    (typeof document !== "undefined" ? document.activeElement : null);
  if (!raw || typeof raw !== "object") return false;

  const asNode = raw as Node & Partial<HTMLElement>;
  const element =
    asNode.nodeType === 3
      ? (asNode.parentElement as HTMLElement | null)
      : (raw as HTMLElement);
  if (!element || typeof element !== "object") return false;

  if (
    typeof document !== "undefined" &&
    (element === document.body || element === document.documentElement)
  ) {
    return false;
  }

  // A read-only ProseMirror / TipTap editor sets contenteditable="false" on its root
  const proseMirrorRoot = element.closest?.(".ProseMirror");
  if (proseMirrorRoot) {
    return proseMirrorRoot.getAttribute?.("contenteditable") !== "false";
  }
  if (element.closest?.(".cm-editor, .monaco-editor")) {
    return true;
  }

  const contentEditableAttr = element.getAttribute?.("contenteditable");
  if (contentEditableAttr === "true" || contentEditableAttr === "") {
    return true;
  }
  if (contentEditableAttr !== "false" && element.isContentEditable) {
    return true;
  }
  const closestEditable = element.closest?.("[contenteditable]");
  if (closestEditable) {
    const attr = closestEditable.getAttribute?.("contenteditable");
    if (attr === "true" || attr === "") return true;
  }

  const textboxEl =
    element.getAttribute?.("role") === "textbox"
      ? element
      : element.closest?.('[role="textbox"]');
  if (
    textboxEl &&
    textboxEl.getAttribute?.("aria-readonly") !== "true" &&
    textboxEl.getAttribute?.("aria-disabled") !== "true"
  ) {
    return true;
  }

  if (element.tagName === "TEXTAREA") {
    const textarea = element as HTMLTextAreaElement;
    return !textarea.disabled && !textarea.readOnly;
  }

  if (element.tagName === "INPUT") {
    const input = element as HTMLInputElement;
    if (input.disabled || input.readOnly) return false;
    const inputType = (
      element.getAttribute?.("type") ||
      input.type ||
      "text"
    ).toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }

  return false;
}
