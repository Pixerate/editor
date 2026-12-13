import type { PanelId } from '@pixerate/editor/panel-layout';

/** A panel the host offers: its id and the title its header shows. */
export interface PanelDescriptor {
	id: PanelId;
	title: string;
}
