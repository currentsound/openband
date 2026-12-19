import { describe, expect, it } from 'vitest';
import { euclid, parsePattern, queryCycle } from './mini';
import { CodeError, parseCode } from './parse';
import { compileSong, parseBars } from './compile';
import { applyPlan, resolveSound, runsOf } from './apply';
import type { Project } from '../types';

const ev = (p: string, c = 0) => queryCycle(parsePattern(p), c).map((e) => `${e.value}@${+e.start.toFixed(4)}/${+e.dur.toFixed(4)}`).join(' ');

describe('patterns', () => {
  it('share a cycle evenly between their steps, with rests and groups', () => {
    expect(ev('a b ~ d')).toBe('a@0/0.25 b@0.25/0.25 d@0.75/0.25');
    expect(ev('a [b c]')).toBe('a@0/0.5 b@0.5/0.25 c@0.75/0.25');
  });
  it('repeat, alternate per cycle, and stretch', () => {
    expect(ev('a*4')).toBe('a@0/0.25 a@0.25/0.25 a@0.5/0.25 a@0.75/0.25');
    expect([0, 1, 2, 3].map((c) => ev('<a b c>', c))).toEqual(['a@0/1', 'b@0/1', 'c@0/1', 'a@0/1']);
    expect(ev('a@3 b')).toBe('a@0/0.75 b@0.75/0.25');
  });
  it('play layers at once', () => {
    expect(ev('[a, c] e')).toBe('a@0/0.5 c@0/0.5 e@0.5/0.5');
  });
  it('spread k hits over n steps (Euclid)', () => {
    expect(euclid(3, 8).map((h) => (h ? 'x' : '.')).join('')).toBe('x..x..x.');
    expect(ev('a(3,8)')).toBe('a@0/0.125 a@0.375/0.125 a@0.75/0.125');
    expect(euclid(3, 8, 1).filter(Boolean)).toHaveLength(3);
  });
  it('a <…> inside a *n moves on with each repeat', () => {
    expect(ev('<a b>*2')).toBe('a@0/0.5 b@0.5/0.5');
  });
  it('says where a pattern is wrong', () => {
    expect(() => parsePattern('a [b c')).toThrow(/"\]" is missing/);
    expect(() => parsePattern('a*0')).toThrow(/whole number/);
  });
});

describe('song code', () => {
  it('reads names, chains over lines, options and comments', () => {
    const st = parseCode(`song({ title: "T", bpm: 90 })  // the song
kick = drums("bd*4")
  .gain(0.9)
# a comment
const bass = note("a1 ~").sound('sub-bass')`);
    expect(st.map((s) => [s.target, s.calls.map((c) => c.name).join('.')])).toEqual([[null, 'song'], ['kick', 'drums.gain'], ['bass', 'note.sound']]);
    expect(st[0].calls[0].args[0]).toEqual({ title: 'T', bpm: 90 });
  });
  it('runs nothing: anything outside the language is an error with its line', () => {
    expect(() => parseCode('x = note("c4")\nfetch("http://x")')).not.toThrow(); // only read: compile refuses it
    expect(() => compileSong('x = note("c4")\ny = fetch("http://x")')).toThrow(/Line 2: a part starts with note/);
    expect(() => parseCode('x = note("c4") + 1')).toThrow(CodeError);
    expect(() => parseCode('x = note("c4"\n')).toThrow(/Line/);
    expect(() => compileSong('x = note("c4").explode()')).toThrow(/\.explode\(\) is not known/);
  });
  it('makes the parts bar by bar: notes, drums and chords, with their sounds', () => {
    const plan = compileSong(`song({ bpm: 100, key: "Am", bars: 2 })
kick = drums("bd*4")
bass = note("a1 ~ c2 ~").sound("sub-bass").gain(0.5)
keys = chord("<Am C>").slow(1)`);
    expect(plan.bars).toBe(2);
    expect(plan.bpm).toBe(100);
    const [kick, bass, keys] = plan.parts;
    expect(kick.kind).toBe('drums');
    expect(kick.notes.map((n) => `${n.pitch}@${n.start}`).join(' ')).toBe('36@0 36@1 36@2 36@3 36@4 36@5 36@6 36@7');
    expect(bass.notes.map((n) => `${n.pitch}@${n.start}`).join(' ')).toBe('33@0 36@2 33@4 36@6');
    expect(bass.volume).toBeCloseTo(0.4);
    expect(bass.sound).toBe('sub-bass');
    // A minor in bar 1, C major in bar 2, a whole bar each.
    expect(keys.notes.filter((n) => n.start === 0).map((n) => n.pitch)).toEqual([57, 60, 64]);
    expect(keys.notes.filter((n) => n.start === 4).map((n) => n.pitch)).toEqual([48, 52, 55]);
  });
  it('plays only in the bars asked for, and from an intensity up', () => {
    const plan = compileSong(`a = note("c4").bars("2 4-5")
b = note("e4").from(0.6)`);
    expect(plan.bars).toBe(5);
    expect(plan.parts[0].bars).toEqual([2, 4, 5]);
    expect(plan.parts[0].notes.map((n) => n.start)).toEqual([4, 12, 16]);
    expect(plan.parts[1].from).toBe(0.6);
    expect(plan.parts[1].bars).toEqual([1, 2, 3, 4, 5]);
  });
  it('.slow spreads a pattern over bars, .fast repeats it, .transpose and .octave move it', () => {
    const slow = compileSong('a = note("c4 e4").slow(2)').parts[0].notes.map((n) => n.start);
    expect(slow).toEqual([0, 4, 8, 12]);
    const fast = compileSong('a = note("c4").fast(2).transpose(2).octave(-1)').parts[0].notes;
    expect(fast.slice(0, 2).map((n) => [n.start, n.pitch])).toEqual([[0, 50], [2, 50]]);
  });
  it('reads bar ranges', () => {
    expect(parseBars('1-3 7')).toEqual([1, 2, 3, 7]);
    expect(() => parseBars('3-1')).toThrow();
  });
});

describe('applying song code to a project', () => {
  let n = 0;
  const idFor = (p: string) => `${p}${++n}`;
  const makeTrack = (_p: unknown, kind: 'instrument' | 'drums', instrument: string | undefined, name: string) => ({ id: idFor('t'), name, kind, instrument: instrument ?? (kind === 'drums' ? 'kit-studio' : 'felt-piano'), color: '#fff', volume: 0.8, pan: 0, mute: false, solo: false, reverb: 0, delay: 0, cutoff: 1 });
  const empty = () => ({ version: 3, name: 'x', bpm: 120, key: 'C', tracks: [{ id: 'mine', name: 'My vocal', kind: 'audio' }], regions: [{ id: 'r0', trackId: 'mine', start: 0, length: 4, notes: [] }], loop: { enabled: false, start: 0, end: 16 }, masterVolume: 0.8 }) as unknown as Project;
  const run = (d: Project, src: string, intensity = 1) => applyPlan(d, compileSong(src), { source: src, intensity, makeTrack: makeTrack as never, idFor });

  it('makes a track per part with clips over its bars, and keeps the other tracks', () => {
    const d = empty();
    const s = run(d, `song({ title: "Loop", bpm: 96, bars: 8 })\nkick = drums("bd*4")\nlead = note("c5 e5").sound("neon").bars("5-8")`);
    expect(d.name).toBe('Loop');
    expect(d.bpm).toBe(96);
    expect(d.tracks.map((t) => [t.name, t.code ?? null])).toEqual([['My vocal', null], ['kick', 'kick'], ['lead', 'lead']]);
    expect(d.tracks[2].instrument).toBe('neon-lead');
    const lead = d.regions.filter((r) => r.trackId === d.tracks[2].id);
    expect(lead.map((r) => [r.start, r.length, r.notes.length])).toEqual([[16, 16, 8]]);
    expect(s.created).toEqual(['kick', 'lead']);
    expect(d.regions.some((r) => r.id === 'r0')).toBe(true);
  });
  it('applied again, rewrites its own tracks in place and removes the parts taken out', () => {
    const d = empty();
    run(d, `kick = drums("bd*4")\nhats = drums("hh*8")`);
    const kickId = d.tracks.find((t) => t.code === 'kick')!.id;
    const s = run(d, `kick = drums("bd(3,8)")`);
    expect(d.tracks.find((t) => t.code === 'kick')!.id).toBe(kickId);
    expect(d.tracks.some((t) => t.code === 'hats')).toBe(false);
    expect(s.removed).toEqual(['hats']);
    expect(d.regions.filter((r) => r.trackId === kickId).flatMap((r) => r.notes)).toHaveLength(12);
  });
  it('the intensity mutes the layers above it', () => {
    const d = empty();
    run(d, `a = note("c4")\nb = note("e4").from(0.5)`, 0.3);
    expect(d.tracks.filter((t) => t.code).map((t) => t.mute)).toEqual([false, true]);
    expect(d.code).toEqual({ source: `a = note("c4")\nb = note("e4").from(0.5)`, intensity: 0.3 });
  });
  it('a sound that is not there stops it all, before anything changes', () => {
    const d = empty();
    expect(() => run(d, `a = note("c4").sound("tuba")`)).toThrow(/no sound called "tuba"/);
    expect(d.tracks).toHaveLength(1);
    expect(resolveSound('808', 'drums')).toBe('kit-808');
    expect(resolveSound('piano', 'instrument')).toBe('felt-piano');
  });
  it('joins the bars next to each other into one clip', () => {
    expect(runsOf([1, 2, 3, 5, 7, 8])).toEqual([[1, 3], [5, 5], [7, 8]]);
  });
});
