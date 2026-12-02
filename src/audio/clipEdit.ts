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
export function audibleSpans(regions: Region[]): Map<string, Span[]> {
  const out = new Map<string, Span[]>();
  const byTrack = new Map<string, Region[]>();
  for (const r of regions) if (r.audio) byTrack.set(r.trackId, [...(byTrack.get(r.trackId) ?? []), r]);
  for (const list of byTrack.values()) {
    list.forEach((r, i) => {
      let spans: Span[] = [{ from: r.start, to: r.start + r.length }];
      for (const top of list.slice(i + 1)) spans = subtract(spans, { from: top.start, to: top.start + top.length });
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
