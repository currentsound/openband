// "Return to start position on stop" (issue #43, as in Cubase): when on, stopping puts the playhead back
// where play or record started. A preference of this browser, off until the user turns it on.
import { create } from 'zustand';

const KEY = 'openband.returnToStart';
const load = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export const useReturnToStart = create<{ on: boolean }>(() => ({ on: load() }));

export function setReturnToStart(on: boolean) {
  useReturnToStart.setState({ on });
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // not persisted
  }
}

let startedAt: number | null = null;

/** Play or record starts from `beat` (the playhead before any count-in or pre-roll). */
export function markStart(beat: number) {
  startedAt = beat;
}

/** The transport stopped: where the playhead goes (null: it stays where it stopped). */
export function stopTarget(): number | null {
  const at = startedAt;
  startedAt = null;
  return useReturnToStart.getState().on ? at : null;
}
