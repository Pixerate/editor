import type { ImageLayer as Layer } from '@pixerate/editor/image-editor';

/** What `BlendModePicker`'s `actions` snippet gets: the layer, and a way to close the picker. */
export interface BlendModePickerActionsContext {
  layer: Layer;
  close: () => void;
}
