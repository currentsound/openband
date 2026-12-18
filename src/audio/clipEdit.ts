// Editing audio (and note) regions on the timeline (issue #11): what part of each clip is heard when clips
// overlap, trimming a region's start, and its place in the stack. Pure: used by the engine, the export and
// the commands alike.
import type { Region } from '../types';
import { stretchFactor } from './stretch';

const EPS = 1e-6;
export interface Span {
  from: number;
  to: number;
}

/**
 * Where each audio region of a track is heard, in beats on the timeline. Regions later in the project's
 * list sit on top: where two audio clips of the same track overlap, the top one plays and the one under
 * it is silent, as in any DAW. Note regions are not affected (they can layer).
 */
/** Where a take is being recorded on a track (beats; `to` may be Infinity until the user stops). */
export interface RecordingCover extends Span {
  trackId: string;
}

export function audibleSpans(regions: Region[], covers: RecordingCover[] = []): Map<string, Span[]> {
  const out = new Map<string, Span[]>();
  const byTrack = new Map<string, Region[]>();
  for (const r of regions) if (r.audio) byTrack.set(r.trackId, [...(byTrack.get(r.trackId) ?? []), r]);
  for (const list of byTrack.values()) {
    list.forEach((r, i) => {
      let spans: Span[] = [{ from: r.start, to: r.start + r.length }];
      for (const top of list.slice(i + 1)) spans = subtract(spans, { from: top.start, to: top.start + top.length });
      // Issue #41: a take being recorded is on top of everything on its track, as it will be once stored.
      for (const c of covers) if (c.trackId === r.trackId) spans = subtract(spans, c);
      out.set(r.id, spans.filter((s) => s.to - s.from > EPS));
    });
  }
  return out;
}

function subtract(spans: Span[], cut: Span): Span[] {
  const res: Span[] = [];
  for (const s of spans) {
    if (cut.to <= s.from + EPS || cut.from >= s.to - EPS) {
      res.push(s);
      continue;
    }
    if (cut.from > s.from + EPS) res.push({ from: s.from, to: cut.from });
    if (cut.to < s.to - EPS) res.push({ from: cut.to, to: s.to });
  }
  return res;
}

/**
 * Move a region's start to `newStart`, keeping its end where it is: the content stays where it was on the
 * timeline (an audio clip starts further into its file; notes shift). An audio clip can't start before the
 * beginning of its file.
 */
export function trimRegionStart(r: Region, newStart: number, bpm: number, minLength = 0.0625) {
  const end = r.start + r.length;
  let start = Math.min(newStart, end - minLength);
  if (r.audio) {
    const spb = 60 / bpm;
    const factor = stretchFactor(r.audio, bpm);
    // The file's start is where the region could begin at the earliest.
    const earliest = r.start - (r.audio.offset * factor) / spb;
    start = Math.max(start, earliest, 0);
    r.audio.offset = Math.max(0, +(r.audio.offset + ((start - r.start) * spb) / factor).toFixed(6));
  } else {
    start = Math.max(0, start);
    const d = start - r.start;
    for (const n of r.notes) n.start = +(n.start - d).toFixed(6);
  }
  r.length = +(end - start).toFixed(6);
  r.start = +start.toFixed(6);
}

/** Put a region on top of the others (front) or under them (back): its place in the project's list. */
export function reorderRegion(regions: Region[], id: string, to: 'front' | 'back'): Region[] {
  const r = regions.find((x) => x.id === id);
  if (!r) return regions;
  const rest = regions.filter((x) => x.id !== id);
  return to === 'front' ? [...rest, r] : [r, ...rest];
}

/**
 * Sync (issue #19): the audio clips of a track follow the song's tempo from the tempo they were recorded
 * or made at (on), or play at their own speed again (off), as a DJ's sync button. Regions keep their place
 * and length in beats (a tempo change doesn't move them): following, the audio fills them as it did at the
 * tempo it was recorded at. Takes follow along. Clips whose tempo isn't known are left alone and counted.
 */
export function setFollowTempo(p: { bpm: number; regions: Region[] }, trackId: string, on: boolean): { changed: number; unknown: number } {
  let changed = 0;
  let unknown = 0;
  for (const r of p.regions) {
    if (r.trackId !== trackId || !r.audio) continue;
    const orig = r.audio.stretch?.originalBpm;
    if (on && !orig) {
      unknown++;
      continue;
    }
    const mode = on ? 'follow_tempo' : 'off';
    if ((r.audio.stretch?.mode ?? 'off') === mode) continue;
    r.audio.stretch = { ...(r.audio.stretch ?? { mode: 'off' }), mode };
    for (const tk of r.takes ?? []) if (tk.audio) tk.audio.stretch = { ...(tk.audio.stretch ?? {}), originalBpm: tk.audio.stretch?.originalBpm ?? orig, mode };
    changed++;
  }
  return { changed, unknown };
}

/** Audio clips of a track made at another tempo than the song's that don't follow it: what Sync would fix. */
export const outOfSync = (p: { bpm: number; regions: Region[] }, trackId: string) =>
  p.regions.filter((r) => r.trackId === trackId && r.audio?.stretch?.originalBpm && (r.audio.stretch.mode ?? 'off') === 'off' && Math.abs(r.audio.stretch.originalBpm - p.bpm) > 0.01).length;
export const followsTempo = (p: { regions: Region[] }, trackId: string) => {
  const clips = p.regions.filter((r) => r.trackId === trackId && r.audio);
  return clips.length > 0 && clips.every((r) => r.audio!.stretch?.mode === 'follow_tempo');
};
