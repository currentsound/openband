// The dock (bottom panel) height: dragged by its top edge, remembered in this browser (issue #14).
import { create } from 'zustand';

const KEY = 'openband.dockHeight';
export const DOCK_MIN = 220;
/** 330 px on a laptop, more on a tall screen (about 410 at 1080p). */
export const DOCK_DEFAULT = typeof window === 'undefined' ? 330 : Math.round(Math.min(460, Math.max(330, window.innerHeight * 0.38)));

const read = () => {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v >= DOCK_MIN ? v : DOCK_DEFAULT;
  } catch {
    return DOCK_DEFAULT;
  }
};

export const useDockSize = create<{ height: number }>(() => ({ height: typeof localStorage === 'undefined' ? DOCK_DEFAULT : read() }));

/** Clamped between DOCK_MIN and most of the window, so the arrangement keeps a strip. */
export function setDockHeight(h: number, max = typeof window === 'undefined' ? 900 : window.innerHeight - 200) {
  const height = Math.round(Math.max(DOCK_MIN, Math.min(Math.max(DOCK_MIN, max), h)));
  useDockSize.setState({ height });
  try {
    localStorage.setItem(KEY, String(height));
  } catch {
    /* private mode */
  }
  return height;
}
