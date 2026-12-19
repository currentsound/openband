// Song code (v0.7.29): from the parsed lines to the parts of the song, their notes bar by bar. Pure.
import { BEATS_PER_BAR, findDrum, parseChord, parsePitch, clamp } from '../music';
import { CodeError, parseCode, type Call, type Statement, type Value } from './parse';
import { PatternError, parsePattern, queryCycle } from './mini';

export interface PlanNote {
  pitch: number;
  /** Beats from the start of the song. */
  start: number;
  duration: number;
  velocity: number;
}
export interface PlanPart {
  name: string;
  kind: 'instrument' | 'drums';
  /** The sound asked for (a preset id or name), as written; null for the default. */
  sound: string | null;
  /** Track volume 0..1.6 (0.8 = 0 dB) when .gain() is given. */
  volume: number | null;
  pan: number | null;
  reverb: number | null;
  /** Plays from this intensity up (0..1): 0 always. */
  from: number;
  /** The bars it plays in, from 1. */
  bars: number[];
  notes: PlanNote[];
  line: number;
}
export interface SongPlan {
  title: string | null;
  bpm: number | null;
  key: string | null;
  bars: number;
  /** The intensity the code starts at, if song() gives one. */
  intensity: number | null;
  parts: PlanPart[];
}

/** The short names a drum pattern may use besides the kit's own (bd, sd, hh, oh, rim, kick, snare…). */
const DRUM_SHORT: Record<string, string> = { cp: 'clap', cr: 'crash', rd: 'ride', lt: 'lowtom', mt: 'midtom', ht: 'hightom', rs: 'rim' };

export const SOURCES = ['note', 'drums', 'chord'] as const;
export const METHODS = ['sound', 'gain', 'velocity', 'fast', 'slow', 'transpose', 'octave', 'legato', 'bars', 'during', 'from', 'pan', 'reverb'] as const;

const num = (c: Call, k = 0, what = 'a number'): number => {
  const v = c.args[k];
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new CodeError(`${c.name}() needs ${what}`, c.line, 1);
  return v;
};
const str = (c: Call, k = 0, what = 'a "text" argument'): string => {
  const v = c.args[k];
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') throw new CodeError(`${c.name}() needs ${what}`, c.line, 1);
  return v;
};

/** "1-4 7 9-12" → [1,2,3,4,7,9,10,11,12]. */
export function parseBars(spec: string, line = 1): number[] {
  const out = new Set<number>();
  for (const part of spec.split(/[\s,]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new CodeError(`"${part}" is not a bar or a range of bars like 1-4`, line, 1);
    const a = Number(m[1]);
    const b = Number(m[2] ?? m[1]);
    if (a < 1 || b < a || b > 999) throw new CodeError(`bars ${part}: count from 1, the first before the last`, line, 1);
    for (let x = a; x <= b; x++) out.add(x);
  }
  return [...out].sort((x, y) => x - y);
}

/** A pattern's value as pitches: a note, a MIDI number, a drum or a chord, by the part's source. */
function pitchesOf(source: string, v: string, line: number): number[] {
  try {
    if (source === 'drums') {
      const d = findDrum(DRUM_SHORT[v.toLowerCase()] ?? v);
      if (!d) throw new Error(`"${v}" is not a drum: bd sd hh oh cp rim cr rd lt mt ht`);
      return [d.pitch];
    }
    if (source === 'chord') return parseChord(v, 3);
    // A note without its octave is in the 4th: "a" is A4.
    return [parsePitch(/^[a-gA-G][#b♯♭]?$/.test(v) ? `${v}4` : v)];
  } catch (e) {
    throw new CodeError((e as Error).message, line, 1);
  }
}

function compilePart(s: Statement): Omit<PlanPart, 'notes' | 'bars'> & { only: number[] | null; make: (bars: number) => { notes: PlanNote[]; bars: number[] } } {
  const [src, ...methods] = s.calls;
  if (!(SOURCES as readonly string[]).includes(src.name)) throw new CodeError(`a part starts with note(…), drums(…) or chord(…), not ${src.name}(…)`, src.line, 1);
  const patternText = str(src, 0, 'a pattern in quotes, like "c4 e4 g4"');
  let pattern;
  try {
    pattern = parsePattern(patternText);
  } catch (e) {
    const pe = e as PatternError;
    throw new CodeError(`in "${patternText}": ${pe.message}`, src.line, 1);
  }
  const part = { name: s.target!, kind: (src.name === 'drums' ? 'drums' : 'instrument') as 'drums' | 'instrument', sound: null as string | null, volume: null as number | null, pan: null as number | null, reverb: null as number | null, from: 0, line: s.line };
  let speed = 1;
  let transpose = 0;
  let velocity = src.name === 'drums' ? 0.9 : 0.8;
  let legato = src.name === 'drums' ? 0.5 : 0.9;
  let only: number[] | null = null;
  for (const m of methods) {
    switch (m.name) {
      case 'sound':
        part.sound = str(m, 0, 'a sound, like "felt-piano"');
        break;
      case 'gain':
        part.volume = clamp(0.8 * num(m), 0, 1.6);
        break;
      case 'velocity':
        velocity = clamp(num(m), 0.05, 1);
        break;
      case 'fast':
        speed *= num(m) > 0 ? num(m) : 1;
        break;
      case 'slow':
        speed /= num(m) > 0 ? num(m) : 1;
        break;
      case 'transpose':
        transpose += Math.round(num(m));
        break;
      case 'octave':
        transpose += 12 * Math.round(num(m));
        break;
      case 'legato':
        legato = clamp(num(m), 0.05, 4);
        break;
      case 'bars':
      case 'during':
        only = parseBars(str(m, 0, 'bars like "1-4 7-8"'), m.line);
        break;
      case 'from':
        part.from = clamp(num(m), 0, 1);
        break;
      case 'pan':
        part.pan = clamp(num(m), -1, 1);
        break;
      case 'reverb':
        part.reverb = clamp(num(m), 0, 1);
        break;
      default:
        throw new CodeError(`.${m.name}() is not known: ${METHODS.map((x) => `.${x}()`).join(' ')}`, m.line, 1);
    }
  }
  if (!(speed > 0 && speed <= 64)) throw new CodeError('.fast()/.slow() go too far', s.line, 1);
  const make = (bars: number) => {
    const playing = (only ?? Array.from({ length: bars }, (_, k) => k + 1)).filter((b) => b <= bars);
    // One cycle lasts a bar at speed 1: .slow(2) spreads it over two bars, .fast(2) plays it twice a bar.
    const beatsPerCycle = BEATS_PER_BAR / speed;
    const notes: PlanNote[] = [];
    for (const bar of playing) {
      const from = (bar - 1) * BEATS_PER_BAR;
      const to = from + BEATS_PER_BAR;
      for (let c = Math.floor(from / beatsPerCycle + 1e-9); c * beatsPerCycle < to - 1e-9; c++) {
        for (const ev of queryCycle(pattern, c)) {
          const start = (c + ev.start) * beatsPerCycle;
          if (start < from - 1e-9 || start >= to - 1e-9) continue;
          const duration = Math.max(1 / 64, Math.min(ev.dur * beatsPerCycle * legato, src.name === 'drums' ? 0.25 : 64));
          for (const p of pitchesOf(src.name, ev.value, src.line)) {
            const pitch = clamp(p + (src.name === 'drums' ? 0 : transpose), 0, 127);
            notes.push({ pitch, start: +start.toFixed(6), duration: +duration.toFixed(6), velocity });
          }
        }
      }
    }
    return { notes, bars: playing };
  };
  return { ...part, only, make };
}

/** Song code → the plan of the song (throws CodeError at the line that's wrong). */
export function compileSong(src: string): SongPlan {
  const statements = parseCode(src);
  let title: string | null = null;
  let bpm: number | null = null;
  let key: string | null = null;
  let bars: number | null = null;
  let intensity: number | null = null;
  const parts: ReturnType<typeof compilePart>[] = [];
  const names = new Set<string>();
  for (const s of statements) {
    if (s.target === null) {
      const c = s.calls[0];
      if (c.name !== 'song' || s.calls.length > 1) throw new CodeError(`give the part a name: name = ${c.name}(…)`, s.line, 1);
      const o = c.args[0];
      if (o === undefined) continue;
      if (typeof o !== 'object') throw new CodeError('song() takes { title, bpm, key, bars, intensity }', s.line, 1);
      const get = (k: string): Value | undefined => (o as Record<string, Value>)[k];
      if (get('title') !== undefined) title = String(get('title'));
      if (get('bpm') !== undefined) {
        bpm = Number(get('bpm'));
        if (!(bpm >= 20 && bpm <= 400)) throw new CodeError('bpm goes from 20 to 400', s.line, 1);
      }
      if (get('key') !== undefined) key = String(get('key'));
      if (get('bars') !== undefined) {
        bars = Math.round(Number(get('bars')));
        if (!(bars >= 1 && bars <= 512)) throw new CodeError('bars goes from 1 to 512', s.line, 1);
      }
      if (get('intensity') !== undefined) intensity = clamp(Number(get('intensity')) || 0, 0, 1);
      continue;
    }
    if (names.has(s.target)) throw new CodeError(`there are two parts called "${s.target}"`, s.line, 1);
    names.add(s.target);
    parts.push(compilePart(s));
  }
  if (!parts.length) throw new CodeError('no parts yet: write a line like  kick = drums("bd*4")', statements.at(-1)?.line ?? 1, 1);
  // Without bars in song(): as long as the last bar a part asks for, and at least 4.
  const length = bars ?? Math.max(4, ...parts.map((p) => Math.max(0, ...(p.only ?? []))));
  return {
    title,
    bpm,
    key,
    bars: length,
    intensity,
    parts: parts.map(({ make, only: _, ...p }) => ({ ...p, ...make(length) })),
  };
}
