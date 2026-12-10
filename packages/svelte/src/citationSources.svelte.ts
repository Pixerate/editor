import type { Editor } from "@tiptap/core";
import { createCitationSourcesStore, type CitationSourcesSnapshot } from "@pixerate/editor";

export type { CitationSourceEntry, CitationSourcesSnapshot } from "@pixerate/editor";

/**
 * Reactive citation sources for Svelte 5 (the counterpart of React's
 * `useCitationSources`). `current` holds each source with its bibliography
 * entry and citation count, the style, and whether the document can be
 * changed; it is replaced only when those change. Call `destroy()` when done
 * (or create it inside a component). Needs the citations extension.
 */
export function createCitationSources(editor: Editor | null | undefined) {
  const store = createCitationSourcesStore(editor);
  let current = $state.raw<CitationSourcesSnapshot>(store.getSnapshot());
  const unsubscribe = store.subscribe(() => {
    current = store.getSnapshot();
  });
  return {
    get current() {
      return current;
    },
    destroy() {
      unsubscribe();
      store.destroy();
    },
  };
}
