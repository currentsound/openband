// Region editing from the timeline (issue #11): cut, copy, paste, split at the playhead, front/back, and
// the snap switch. Everything goes through the shared commands where one exists, so undo works the same.
import { create } from 'zustand';
import type { Region } from '../types';
import { getRegion, getTrack, useStore } from '../store';
import { commands } from '../commands';
import { engine } from '../audio/engine';
import { BEATS_PER_BAR, uid } from '../music';

const st = () => useStore.getState();

// ---------- snap ----------

const SNAP_KEY = 'openband.snap';
const readSnap = () => {
  try {
    return localStorage.getItem(SNAP_KEY) !== '0';
  } catch {
    return true;
  }
};
/** Snap to the grid (beats or bars, by zoom) when moving and resizing regions; off: free, to 1/64 beat. */
export const useSnap = create<{ on: boolean }>(() => ({ on: typeof localStorage === 'undefined' ? true : readSnap() }));
export function toggleSnap() {
  const on = !useSnap.getState().on;
  useSnap.setState({ on });
  try {
    localStorage.setItem(SNAP_KEY, on ? '1' : '0');
  } catch {
    /* this session only */
  }
}
/** The grid in beats at this zoom: a beat when zoomed in, a bar when out; 1/64 beat with snap off. */
export const snapFor = (zoom: number) => (useSnap.getState().on ? (zoom >= 22 ? 1 : BEATS_PER_BAR) : 1 / 64);

// ---------- clipboard ----------

let clip: Region | null = null;
export const hasClipboard = () => !!clip;

export function copyRegion(id = st().selectedRegionId) {
  const r = getRegion(st().project, id);
  if (!r) return false;
  clip = structuredClone(r);
  st().notify(`⧉ ${r.name}`);
  return true;
}

export function cutRegion(id = st().selectedRegionId) {
  if (!copyRegion(id)) return false;
  commands.delete_region({ region_id: id });
  return true;
}

/**
 * Paste at the playhead, on the selected track if it is of the clip's kind (audio on audio, notes on an
 * instrument or drum track of the same kind), else on the track it came from; on top of what it overlaps.
 */
export function pasteRegion(at = engine.position) {
  if (!clip) return null;
  const p = st().project;
  const from = getTrack(p, clip.trackId);
  const sel = getTrack(p, st().selectedTrackId);
  const kindOf = (r: Region) => (r.audio ? 'audio' : from?.kind ?? 'instrument');
  const track = sel && (sel.kind === kindOf(clip) || (!clip.audio && sel.kind !== 'audio' && sel.kind === from?.kind)) ? sel : from;
  if (!track) {
    st().notify('The copied region\'s track is gone: select a track of the same kind');
    return null;
  }
  const copy: Region = { ...structuredClone(clip), id: uid('rgn'), trackId: track.id, start: Math.max(0, +at.toFixed(4)), notes: clip.notes.map((n) => ({ ...n, id: uid('n') })) };
  delete copy.contribution;
  st().commit((d) => void d.regions.push(copy));
  st().selectRegion(copy);
  return copy.id;
}

// ---------- split, order ----------

/** Split the selected region (or every region of the selected track under the playhead) at the playhead. */
export function splitAtPlayhead() {
  const s = st();
  const at = engine.position;
  const inside = (r: Region) => at > r.start + 1e-4 && at < r.start + r.length - 1e-4;
  const sel = getRegion(s.project, s.selectedRegionId);
  const targets = sel && inside(sel) ? [sel] : s.project.regions.filter((r) => r.trackId === s.selectedTrackId && inside(r));
  if (!targets.length) return s.notify('Put the playhead inside a region to split it');
  const tx = s.beginTransaction('Split', 'ui');
  try {
    for (const r of targets) commands.split_region({ region_id: r.id, at_beat: at });
  } finally {
    s.endTransaction(tx);
  }
}

export const bringTo = (to: 'front' | 'back', id = st().selectedRegionId) => id && commands.update_region({ region_id: id, order: to });
