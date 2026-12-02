/**
 * The three kit (Pixerate/surreal-ui#38, the strings-only 3-D bundle of #795): the editor's 3-D
 * chart renderer, with three.js, and a mount for the `chart-3d` paradigm, for sandboxed pages that
 * load nothing from the network.
 *
 * This entry exports strings only and imports nothing (three.js is inside the string): inline
 * `THREE_KIT` in a page (it sets `window.pixerateThree`), or pass it to `chart-3d`'s
 * `page(data, { kits: { 'three-kit': THREE_KIT } })` from `uiParadigms()`. `THREE_KIT_GUIDE` tells a
 * model or a host what it holds.
 */
import { THREE_KIT, THREE_KIT_GUIDE, THREE_KIT_HASH, THREE_KIT_VERSION } from './bundle.generated.js';

export { THREE_KIT, THREE_KIT_GUIDE, THREE_KIT_HASH, THREE_KIT_VERSION };

/** The kit as files for a host or `assemblePage({ kits })`: `three-kit.js` (the script) and `three-kit.md` (the guide). */
export const THREE_KIT_FILES: Readonly<Record<'three-kit.js' | 'three-kit.md', string>> = Object.freeze({ 'three-kit.js': THREE_KIT, 'three-kit.md': THREE_KIT_GUIDE });
