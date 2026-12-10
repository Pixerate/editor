/**
 * Word field helpers for captions (#570), shared by DOCX import and export.
 * Dependency-free: no TipTap or ProseMirror.
 *
 * A caption is written as Word writes Insert Caption: a `Caption` paragraph
 * whose label and number sit in a `_Ref` bookmark, the number being a
 * `SEQ <label>` field (with `STYLEREF` for chapter numbers). A cross-reference
 * to it is a `REF <bookmark> \h` field.
 */

/** Word bookmark name for a caption id (`cap-ab12cd01` → `_Ref_cap_ab12cd01`; at most 40 characters). */
export function captionBookmarkName(id: string): string {
  return `_Ref_${id.replace(/[^A-Za-z0-9]/g, "_")}`.slice(0, 40);
}

/** Caption id for a Word bookmark name (the inverse of `captionBookmarkName`; Word's own `_Ref123` names get `cap-ref123`). */
export function captionIdFromBookmark(name: string): string {
  if (name.startsWith("_Ref_cap_")) return name.slice(5).replace(/_/g, "-");
  return `cap-${name.replace(/[^A-Za-z0-9]/g, "").toLowerCase() || "ref"}`;
}

/** SEQ field identifier for a label ("Figure" → `Figure`, "Box story" → `Box_story`). */
export function seqIdentifier(label: string): string {
  return label.trim().replace(/[^\p{L}\p{N}_]+/gu, "_") || "Figure";
}

/** Parsed `SEQ` instruction: the label it numbers, or null. */
export function parseSeqInstruction(instr: string): string | null {
  const match = /^\s*SEQ\s+("?)([^"\s\\]+)\1/i.exec(instr);
  return match ? match[2].replace(/_/g, " ") : null;
}

/** Parsed `REF` instruction: the bookmark it points to, or null. */
export function parseRefInstruction(instr: string): string | null {
  const match = /^\s*REF\s+("?)([^"\s\\]+)\1/i.exec(instr);
  return match ? match[2] : null;
}
