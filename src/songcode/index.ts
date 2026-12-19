// Song code (v0.7.29) in the studio: apply it (at the next bar while the song plays, so it changes in time),
// keep the last code that worked playing when the new one has a mistake, and turn the intensity.
import { create } from 'zustand';
import { engine } from '../audio/engine';
import { BEATS_PER_BAR, clamp, uid } from '../music';
import { makeTrack, useStore } from '../store';
import { compileSong, METHODS, SOURCES } from './compile';
import { applyPlan, mutedAt, type ApplySummary } from './apply';
import { CodeError } from './parse';

export { CodeError } from './parse';

export const EXAMPLE = `// A song as code: one part per line. Apply with Ctrl+Enter; with Live on, it changes at the next bar.
song({ title: "Night drive", bpm: 96, key: "Am", bars: 8 })

kick  = drums("bd ~ ~ bd ~ ~ bd ~").sound("808")
snare = drums("~ sd ~ sd")
hats  = drums("hh(5,8)").gain(0.6).from(0.3)
bass  = note("<[a1 a1 a2 a1] [f1 f1 f2 f1] [c2 c2 c3 c2] [g1 g1 g2 g1]>").sound("sub-bass")
keys  = chord("<Am7 Fmaj7 C G>").sound("velvet-keys").gain(0.7)
lead  = note("<[e5 ~ c5 a4] [d5 ~ c5 ~] [e5 g5 e5 c5] [b4 ~ ~ ~]>").sound("neon-lead").bars("5-8").from(0.6)
`;

/** The language in a few lines: for the panel's reference and the AI. */
export const REFERENCE = {
  sources: { note: 'note("c4 e4 g4"): notes (a1…c8, or MIDI numbers)', drums: 'drums("bd sd hh oh cp rim cr rd lt mt ht")', chord: 'chord("<Am7 F C G>"): chords' },
  patterns: '"a b c d" steps · "~" rest · "[a b]" group · "<a b>" one per cycle · "a*4" repeat · "a(3,8)" Euclid · "a@3" longer · "[a, c]" together',
  methods: {
    sound: '.sound("felt-piano") the instrument or kit (id, name or a word of it)',
    gain: '.gain(0.7) the track volume (1 = 0 dB)',
    velocity: '.velocity(0.6) how hard the notes are played',
    fast: '.fast(2) twice a bar', slow: '.slow(2) over two bars',
    transpose: '.transpose(-2) semitones', octave: '.octave(1) octaves',
    legato: '.legato(0.5) shorter or longer notes',
    bars: '.bars("1-4 7-8") only in those bars (also .during)', during: '.during("5-8") as .bars',
    from: '.from(0.6) a layer: plays from that intensity up',
    pan: '.pan(-0.3) left/right', reverb: '.reverb(0.3) the reverb send',
  },
  song: 'song({ title, bpm, key, bars, intensity }) once, anywhere',
} as const;
// The reference covers every method the compiler knows.
void (METHODS satisfies readonly (keyof typeof REFERENCE.methods)[]);
void (SOURCES satisfies readonly (keyof typeof REFERENCE.sources)[]);

/** The panel: the text being written, whether it is applied as you type, what happened last. */
export const useSongCode = create<{ draft: string | null; live: boolean; error: { line: number; message: string } | null; status: string | null; pending: boolean }>(() => ({
  draft: null,
  live: false,
  error: null,
  status: null,
  pending: false,
}));

const st = () => useStore.getState();

/** Milliseconds until a little before the next bar, while the song plays (0 when stopped): a change made then is in place when the bar starts. */
export function untilNextBar(margin = 0.25) {
  if (!engine.playing) return 0;
  const bpm = st().project.bpm;
  const pos = engine.position;
  let next = Math.ceil(pos / BEATS_PER_BAR + 1e-6) * BEATS_PER_BAR;
  let s = ((next - pos) * 60) / bpm - margin;
  if (s < 0) {
    next += BEATS_PER_BAR;
    s += (BEATS_PER_BAR * 60) / bpm;
  }
  return Math.max(0, s * 1000);
}

let generation = 0;

export interface SetResult extends Partial<ApplySummary> {
  applied: boolean;
  /** The bar it took effect at (while playing), from 1. */
  at_bar?: number;
  superseded?: boolean;
  checked?: boolean;
}

/**
 * Apply song code. A mistake throws a CodeError (with its line) and changes nothing: what played goes on.
 * atNextBar: while the song plays, wait for the next bar. apply false: only check it.
 */
export async function setSongCode(code: string, o: { apply?: boolean; atNextBar?: boolean; source?: 'ui' | 'ai' } = {}): Promise<SetResult> {
  const plan = compileSong(code);
  if (o.apply === false) return { applied: false, checked: true, bars: plan.bars, parts: plan.parts.map((p) => ({ name: p.name, track_id: '', kind: p.kind, sound: p.sound ?? '', notes: p.notes.length, bars: p.bars.join(' '), muted: false, from: p.from })), created: [], removed: [] };
  const mine = ++generation;
  const wait = o.atNextBar === false ? 0 : untilNextBar();
  if (wait) {
    useSongCode.setState({ pending: true });
    await new Promise((r) => setTimeout(r, wait));
    if (mine !== generation) return { applied: false, superseded: true };
  }
  const intensity = plan.intensity ?? st().project.code?.intensity ?? 1;
  let summary: ApplySummary | null = null;
  st().commit((d) => void (summary = applyPlan(d, plan, { source: code, intensity, makeTrack: (p, kind, instrument, name) => makeTrack(p, kind, instrument, name), idFor: uid })), { label: 'Song code' });
  useSongCode.setState({ pending: false, error: null });
  const at = engine.playing ? Math.floor((engine.position + 0.5) / BEATS_PER_BAR) + 1 : undefined;
  return { applied: true, ...(at ? { at_bar: at } : {}), ...summary! };
}

/** The code last applied, its parts and the intensity, with the language's reference. */
export function getSongCode() {
  const code = st().project.code;
  let parts: { name: string; kind: string; from: number; bars: string; notes: number }[] = [];
  let error: string | null = null;
  if (code) {
    try {
      parts = compileSong(code.source).parts.map((p) => ({ name: p.name, kind: p.kind, from: p.from, bars: p.bars.join(' '), notes: p.notes.length }));
    } catch (e) {
      error = (e as Error).message;
    }
  }
  return { code: code?.source ?? null, intensity: code?.intensity ?? 1, parts, ...(error ? { error } : {}), example: code ? undefined : EXAMPLE, reference: REFERENCE };
}

/** Turn the intensity (0..1): the layers above it go quiet, those below it play. */
export function setIntensity(value: unknown, o: { history?: boolean } = {}) {
  const v = clamp(Number(value), 0, 1);
  if (!Number.isFinite(v)) throw new Error('Give an intensity from 0 to 1');
  const code = st().project.code;
  if (!code) throw new Error('There is no song code yet: set_song_code first');
  const plan = compileSong(code.source);
  const from = new Map(plan.parts.map((p) => [p.name, p]));
  st().commit((d) => {
    d.code = { source: code.source, intensity: +v.toFixed(3) };
    for (const t of d.tracks) {
      const p = t.code ? from.get(t.code) : undefined;
      if (p) t.mute = mutedAt(p, v);
    }
  }, { history: o.history ?? true, label: 'Intensity' });
  return { intensity: +v.toFixed(3), playing: plan.parts.filter((p) => !mutedAt(p, v)).map((p) => p.name), quiet: plan.parts.filter((p) => mutedAt(p, v)).map((p) => p.name) };
}

/** A CodeError as the panel shows it. */
export const errorOf = (e: unknown) => (e instanceof CodeError ? { line: e.line, message: e.message } : { line: 0, message: (e as Error).message });
