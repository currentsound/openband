import { describe, expect, it } from 'vitest';
import { audibleSpans, reorderRegion, trimRegionStart } from './clipEdit';
import type { Region } from '../types';

const clip = (id: string, start: number, length: number, trackId = 't'): Region => ({ id, trackId, name: id, start, length, notes: [], audio: { sampleId: 's', offset: 0, gain: 1 } });

describe('overlapping audio clips (issue #11)', () => {
  it('the top clip silences the one under it where they overlap', () => {
    const spans = audibleSpans([clip('a', 0, 16), clip('b', 4, 4)]);
    expect(spans.get('a')).toEqual([{ from: 0, to: 4 }, { from: 8, to: 16 }]);
    expect(spans.get('b')).toEqual([{ from: 4, to: 8 }]);
  });
  it('issue #41: while a take is recorded from beat 8 on, the clip under it is silent from there, other tracks untouched', () => {
    const spans = audibleSpans([clip('a', 0, 16), clip('o', 0, 16, 'other')], [{ trackId: 't', from: 8, to: Infinity }]);
    expect(spans.get('a')).toEqual([{ from: 0, to: 8 }]);
    expect(spans.get('o')).toEqual([{ from: 0, to: 16 }]);
    // A punch from 4 to 8: the clip plays before and after.
    expect(audibleSpans([clip('a', 0, 16)], [{ trackId: 't', from: 4, to: 8 }]).get('a')).toEqual([{ from: 0, to: 4 }, { from: 8, to: 16 }]);
  });

  it('sending to the back swaps who is heard; other tracks are not affected', () => {
    const regions = reorderRegion([clip('a', 0, 16), clip('b', 4, 4), clip('c', 0, 16, 'u')], 'b', 'back');
    const spans = audibleSpans(regions);
    expect(spans.get('b')).toEqual([]);
    expect(spans.get('a')).toEqual([{ from: 0, to: 16 }]);
    expect(spans.get('c')).toEqual([{ from: 0, to: 16 }]);
  });
});

describe('trim start (issue #11)', () => {
  it('an audio clip starts later in its file, its end stays', () => {
    const r = clip('a', 4, 8);
    trimRegionStart(r, 6, 120);
    expect(r).toMatchObject({ start: 6, length: 6 });
    expect(r.audio!.offset).toBeCloseTo(1, 6); // 2 beats at 120 BPM
  });
  it('can be pulled back out, but not before the file starts', () => {
    const r = clip('a', 4, 8);
    r.audio!.offset = 1;
    trimRegionStart(r, 0, 120);
    expect(r).toMatchObject({ start: 2, length: 10 });
    expect(r.audio!.offset).toBe(0);
  });
  it('a stretched clip moves through its file at its own speed', () => {
    const r = clip('a', 0, 8);
    r.audio!.stretch = { mode: 'fixed', ratio: 2 };
    trimRegionStart(r, 2, 120);
    expect(r.audio!.offset).toBeCloseTo(0.5, 6); // 1 s played = 0.5 s of the file
  });
  it('notes keep their place on the timeline', () => {
    const r: Region = { id: 'm', trackId: 't', name: 'm', start: 0, length: 8, notes: [{ id: 'n', pitch: 60, start: 3, duration: 1, velocity: 1 }] };
    trimRegionStart(r, 2, 120);
    expect(r.notes[0].start).toBe(1);
    expect(r.start + r.notes[0].start).toBe(3);
  });
});

describe('sync recorded audio to the tempo (issue #19)', () => {
  it('a take recorded at 120 follows the song at 130: same 8 beats, the audio stretched to fill them', async () => {
    const { setFollowTempo, outOfSync, followsTempo } = await import('./clipEdit');
    const { stretchFactor } = await import('./stretch');
    const r = clip('a', 0, 8);
    r.audio!.stretch = { mode: 'off', originalBpm: 120 };
    const p = { bpm: 130, regions: [r, clip('b', 0, 4, 'other')] };
    expect(outOfSync(p, 't')).toBe(1);
    expect(setFollowTempo(p, 't', true)).toEqual({ changed: 1, unknown: 0 });
    expect(r.length).toBe(8);
    // 4 s of audio (8 beats at 120) now last 8 beats at 130.
    expect((4 * stretchFactor(r.audio!, 130) * 130) / 60).toBeCloseTo(8, 6);
    expect(followsTempo(p, 't')).toBe(true);
    expect(outOfSync(p, 't')).toBe(0);
    setFollowTempo(p, 't', false);
    expect(r.audio!.stretch!.mode).toBe('off');
  });
  it('leaves clips of unknown tempo alone, and says how many', async () => {
    const { setFollowTempo } = await import('./clipEdit');
    const p = { bpm: 100, regions: [clip('a', 0, 8)] };
    expect(setFollowTempo(p, 't', true)).toEqual({ changed: 0, unknown: 1 });
  });
});
