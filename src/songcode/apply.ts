// Song code (v0.7.29): the plan written into the project. Each part has a track of its own (marked with the
// part's name); applying the code again rewrites those tracks' clips and leaves every other track alone.
import { BEATS_PER_BAR } from '../music';
import { PRESETS, findInstrument } from '../audio/instruments';
import type { Project, Region, Track, TrackKind } from '../types';
import { CodeError } from './parse';
import type { PlanPart, SongPlan } from './compile';

/** A sound named in the code: a preset's id, its name, or a word of it ("piano", "808", "sub"). */
export function resolveSound(sound: string, kind: 'instrument' | 'drums', line = 1): string {
  const exact = findInstrument(sound);
  if (exact && exact.kind === kind) return exact.id;
  const w = sound.toLowerCase().trim();
  const mine = PRESETS.filter((p) => p.kind === kind);
  const hit = mine.find((p) => p.id === w || p.name.toLowerCase() === w) ?? mine.find((p) => p.id.includes(w) || p.name.toLowerCase().includes(w));
  if (hit) return hit.id;
  throw new CodeError(`no ${kind === 'drums' ? 'drum kit' : 'sound'} called "${sound}": ${mine.map((p) => p.id).join(', ')}`, line, 1);
}

/** Which parts play at an intensity: those from it down. */
export const mutedAt = (part: Pick<PlanPart, 'from'>, intensity: number) => part.from > intensity + 1e-9;

/** The bars a part plays in, as runs of bars next to each other: [[1,4],[7,8]]. */
export function runsOf(bars: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const b of bars) {
    const last = out.at(-1);
    if (last && b === last[1] + 1) last[1] = b;
    else out.push([b, b]);
  }
  return out;
}

export interface ApplySummary {
  bars: number;
  parts: { name: string; track_id: string; kind: TrackKind; sound: string; notes: number; bars: string; muted: boolean; from: number }[];
  created: string[];
  removed: string[];
}

/**
 * Write the plan into `d` (a draft of the project): the parts' tracks made or updated, their clips replaced,
 * the tracks of parts no longer in the code removed, the song's title/tempo/key when the code gives them.
 */
export function applyPlan(d: Project, plan: SongPlan, o: { source: string; intensity: number; makeTrack: (p: Project, kind: TrackKind, instrument: string | undefined, name: string) => Track; idFor: (prefix: string) => string }): ApplySummary {
  // Sounds first: a wrong one stops everything before anything changes.
  const sounds = plan.parts.map((p) => (p.sound ? resolveSound(p.sound, p.kind, p.line) : null));
  const created: string[] = [];
  const removed: string[] = [];
  d.code = { source: o.source, intensity: o.intensity };
  if (plan.title) d.name = plan.title;
  if (plan.bpm) d.bpm = plan.bpm;
  if (plan.key) d.key = plan.key;
  const wanted = new Set(plan.parts.map((p) => p.name));
  for (const t of d.tracks.filter((x) => x.code && !wanted.has(x.code))) {
    removed.push(t.name);
    d.regions = d.regions.filter((r) => r.trackId !== t.id);
  }
  d.tracks = d.tracks.filter((x) => !x.code || wanted.has(x.code));
  const parts: ApplySummary['parts'] = [];
  plan.parts.forEach((part, i) => {
    let t = d.tracks.find((x) => x.code === part.name);
    if (t && t.kind !== part.kind) {
      // From notes to drums (or back): a new track in its place.
      const at = d.tracks.indexOf(t);
      d.regions = d.regions.filter((r) => r.trackId !== t!.id);
      d.tracks.splice(at, 1);
      t = undefined;
    }
    if (!t) {
      t = o.makeTrack(d, part.kind, sounds[i] ?? undefined, part.name);
      t.code = part.name;
      d.tracks.push(t);
      created.push(part.name);
    } else if (sounds[i] && t.instrument !== sounds[i]) t.instrument = sounds[i]!;
    if (part.volume !== null) t.volume = part.volume;
    if (part.pan !== null) t.pan = part.pan;
    if (part.reverb !== null) t.reverb = part.reverb;
    t.mute = mutedAt(part, o.intensity);
    const track = t;
    d.regions = d.regions.filter((r) => r.trackId !== track.id);
    for (const [a, b] of runsOf(part.bars)) {
      const start = (a - 1) * BEATS_PER_BAR;
      const end = b * BEATS_PER_BAR;
      const region: Region = {
        id: o.idFor('rgn'),
        trackId: track.id,
        name: part.name,
        start,
        length: end - start,
        notes: part.notes
          .filter((n) => n.start >= start - 1e-9 && n.start < end - 1e-9)
          .map((n) => ({ id: o.idFor('n'), pitch: n.pitch, start: +(n.start - start).toFixed(6), duration: Math.min(n.duration, +(end - n.start).toFixed(6)), velocity: n.velocity })),
      };
      d.regions.push(region);
    }
    parts.push({ name: part.name, track_id: track.id, kind: track.kind, sound: track.instrument, notes: part.notes.length, bars: runsOf(part.bars).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(' '), muted: track.mute, from: part.from });
  });
  return { bars: plan.bars, parts, created, removed };
}
