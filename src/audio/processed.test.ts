import { describe, expect, it } from 'vitest';
import { PinnedCache } from './processed';

describe('stretched buffers cache (issue #13)', () => {
  it('keeps every buffer the song plays, however many', () => {
    const c = new PinnedCache<number>((v) => v, 10);
    const keys = Array.from({ length: 71 }, (_, i) => `clip${i}`);
    c.pin(keys);
    for (const k of keys) c.set(k, 5);
    expect(keys.every((k) => c.has(k))).toBe(true);
  });
  it('drops the least recent unused ones past the budget', () => {
    const c = new PinnedCache<number>((v) => v, 10);
    c.pin(['a']);
    c.set('a', 100);
    c.set('b', 6);
    c.set('c', 6);
    expect([c.has('a'), c.has('b'), c.has('c')]).toEqual([true, false, true]);
    c.pin([]);
    expect(c.has('a')).toBe(false);
  });
});
