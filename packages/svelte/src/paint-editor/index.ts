import type { ComponentProps } from 'svelte';
import type PaintEditorComponent from './PaintEditor.svelte';
import type PaintCanvasComponent from './PaintCanvas.svelte';
import type PaintToolbarComponent from './PaintToolbar.svelte';
import type BrushPanelComponent from './BrushPanel.svelte';
import type BrushEditorComponent from '../brushes/BrushEditor.svelte';
import type BrushLibraryBrowserComponent from '../brushes/BrushLibraryBrowser.svelte';
import type PaperPanelComponent from './PaperPanel.svelte';
import type SurfacePanelComponent from './SurfacePanel.svelte';
import type FerroPanelComponent from './FerroPanel.svelte';
import type PortalsPanelComponent from './PortalsPanel.svelte';
import type EchoesPanelComponent from './EchoesPanel.svelte';
import type GravityPanelComponent from './GravityPanel.svelte';
import type UndeadPanelComponent from './UndeadPanel.svelte';
import type InfectionPanelComponent from './InfectionPanel.svelte';
import type ElasticPanelComponent from './ElasticPanel.svelte';
import type ColourshiftPanelComponent from './ColourshiftPanel.svelte';
import type ShyPanelComponent from './ShyPanel.svelte';
import type SpecialtyPanelComponent from './SpecialtyPanel.svelte';
import type SpecialtyGuideCardComponent from './SpecialtyGuideCard.svelte';
import type TimeMachinePanelComponent from './TimeMachinePanel.svelte';
import type CulturePanelComponent from './CulturePanel.svelte';
import type ColorPanelComponent from './ColorPanel.svelte';
import type PaintLayersPanelComponent from './PaintLayersPanel.svelte';
import type WetPanelComponent from './WetPanel.svelte';
import type StickerPanelComponent from './StickerPanel.svelte';
import type StickerPickerComponent from './StickerPicker.svelte';
import type StrokePanelComponent from './StrokePanel.svelte';
import type PathStrokePanelComponent from './PathStrokePanel.svelte';
import type EvolutionPanelComponent from './EvolutionPanel.svelte';
import type PaintEffectsPanelComponent from './PaintEffectsPanel.svelte';
import type PaintGradientEditorComponent from './PaintGradientEditor.svelte';

export { default as PaintEditor } from './PaintEditor.svelte';
export { default as PaintCanvas } from './PaintCanvas.svelte';
export { default as PaintToolbar } from './PaintToolbar.svelte';
export { default as BrushPanel } from './BrushPanel.svelte';
// The brush editor moved to `@pixerate/editor-svelte/brushes`; it is exported here too.
export { default as BrushEditor } from '../brushes/BrushEditor.svelte';
// The library browser moved to `@pixerate/editor-svelte/brushes`; it is exported here too.
export { default as BrushLibraryBrowser } from '../brushes/BrushLibraryBrowser.svelte';
export { default as PaperPanel } from './PaperPanel.svelte';
export { default as SurfacePanel } from './SurfacePanel.svelte';
export { default as FerroPanel } from './FerroPanel.svelte';
export { default as PortalsPanel } from './PortalsPanel.svelte';
export { default as SpecialtyPanel } from './SpecialtyPanel.svelte';
export { default as SpecialtyGuideCard } from './SpecialtyGuideCard.svelte';
export { default as TimeMachinePanel } from './TimeMachinePanel.svelte';
export { default as CulturePanel } from './CulturePanel.svelte';
export { default as ColorPanel } from './ColorPanel.svelte';
export { default as PaintLayersPanel } from './PaintLayersPanel.svelte';
export { default as WetPanel } from './WetPanel.svelte';
export { default as StickerPanel } from './StickerPanel.svelte';
export { default as StickerPicker } from './StickerPicker.svelte';
export { default as StrokePanel } from './StrokePanel.svelte';
export { default as PathStrokePanel } from './PathStrokePanel.svelte';
export { default as EvolutionPanel } from './EvolutionPanel.svelte';
export { default as PaintEffectsPanel } from './PaintEffectsPanel.svelte';
export { default as PaintGradientEditor } from './PaintGradientEditor.svelte';
export { default as PaintSlider } from './PaintSlider.svelte';
export { default as PaintPresenceLayer } from './PaintPresenceLayer.svelte';
export { default as PaintProposalGhosts } from './PaintProposalGhosts.svelte';
export {
  createMutationRequests,
  createPaintChangeWatcher,
  createPaintProposalState,
  type PaintChangeWatcherRune,
  type PaintMutationRequestsRune,
  type PaintProposalStateRune,
} from './paintProposalRune.svelte.js';
export { createPaintDirector, createReactivePaintEditor, paintEditorState, paintEffectsProvider, usePaintEffectsTools } from './paintEditorRune.svelte.js';

export type PaintEditorProps = ComponentProps<typeof PaintEditorComponent>;
export type PaintCanvasProps = ComponentProps<typeof PaintCanvasComponent>;
export type PaintToolbarProps = ComponentProps<typeof PaintToolbarComponent>;
export type BrushPanelProps = ComponentProps<typeof BrushPanelComponent>;
export type BrushEditorProps = ComponentProps<typeof BrushEditorComponent>;
export type BrushLibraryBrowserProps = ComponentProps<typeof BrushLibraryBrowserComponent>;
export type PaperPanelProps = ComponentProps<typeof PaperPanelComponent>;
export type SurfacePanelProps = ComponentProps<typeof SurfacePanelComponent>;
export type FerroPanelProps = ComponentProps<typeof FerroPanelComponent>;
export type PortalsPanelProps = ComponentProps<typeof PortalsPanelComponent>;
export { default as EchoesPanel } from './EchoesPanel.svelte';
export type EchoesPanelProps = ComponentProps<typeof EchoesPanelComponent>;
export { default as GravityPanel } from './GravityPanel.svelte';
export type GravityPanelProps = ComponentProps<typeof GravityPanelComponent>;
export { default as UndeadPanel } from './UndeadPanel.svelte';
export type UndeadPanelProps = ComponentProps<typeof UndeadPanelComponent>;
export { default as InfectionPanel } from './InfectionPanel.svelte';
export type InfectionPanelProps = ComponentProps<typeof InfectionPanelComponent>;
export { default as ElasticPanel } from './ElasticPanel.svelte';
export type ElasticPanelProps = ComponentProps<typeof ElasticPanelComponent>;
export { default as ColourshiftPanel } from './ColourshiftPanel.svelte';
export type ColourshiftPanelProps = ComponentProps<typeof ColourshiftPanelComponent>;
export { default as ShyPanel } from './ShyPanel.svelte';
export type ShyPanelProps = ComponentProps<typeof ShyPanelComponent>;
export type SpecialtyPanelProps = ComponentProps<typeof SpecialtyPanelComponent>;
export type SpecialtyGuideCardProps = ComponentProps<typeof SpecialtyGuideCardComponent>;
export type TimeMachinePanelProps = ComponentProps<typeof TimeMachinePanelComponent>;
export type CulturePanelProps = ComponentProps<typeof CulturePanelComponent>;
export type ColorPanelProps = ComponentProps<typeof ColorPanelComponent>;
export type PaintLayersPanelProps = ComponentProps<typeof PaintLayersPanelComponent>;
export type WetPanelProps = ComponentProps<typeof WetPanelComponent>;
export type StickerPanelProps = ComponentProps<typeof StickerPanelComponent>;
export type StickerPickerProps = ComponentProps<typeof StickerPickerComponent>;
export type StrokePanelProps = ComponentProps<typeof StrokePanelComponent>;
export type PathStrokePanelProps = ComponentProps<typeof PathStrokePanelComponent>;
export type EvolutionPanelProps = ComponentProps<typeof EvolutionPanelComponent>;
export type PaintEffectsPanelProps = ComponentProps<typeof PaintEffectsPanelComponent>;

export type PaintGradientEditorProps = ComponentProps<typeof PaintGradientEditorComponent>;
