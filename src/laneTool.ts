// Issue #46: the arrow (select) tool and the comp tool, as on Cubase. Hovering the take lanes picks the comp
// tool by itself, and the toolbar shows it; a click on the arrow keeps the arrow until the comp is chosen again.
import { create } from 'zustand';

export type LaneTool = 'select' | 'comp';

export const useLaneTool = create<{ tool: LaneTool; locked: boolean }>(() => ({ tool: 'select', locked: false }));

/** The tool chosen by hand: the arrow stays; the comp goes back to following the pointer. */
export function pickLaneTool(tool: LaneTool) {
  useLaneTool.setState({ tool, locked: tool === 'select' });
}

/** The pointer over the lanes (or away): the comp tool there, the arrow elsewhere, unless the arrow is kept. */
export function hoverLanes(over: boolean) {
  const s = useLaneTool.getState();
  if (s.locked) return;
  const tool: LaneTool = over ? 'comp' : 'select';
  if (s.tool !== tool) useLaneTool.setState({ tool });
}
