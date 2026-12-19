import { describe, expect, it } from 'vitest';
import { projectSampleIdsOf } from './samplesOf';
// @ts-expect-error plain JS module shared with the server
import { projectSampleIds as serverIds } from '../../server/store/canonical.mjs';
import type { Project } from '../types';

describe('projectSampleIdsOf (#51)', () => {
  const p = {
    tracks: [],
    regions: [
      {
        id: 'r', trackId: 't', start: 0, length: 4, notes: [],
        audio: { sampleId: 'comp', offset: 0, gain: 1 },
        takes: [
          { id: 'a', name: 'Take 1', notes: [], audio: { sampleId: 's1', offset: 0, gain: 1 } },
          { id: 'b', name: 'Take 2', notes: [], audio: { sampleId: 's2', offset: 0, gain: 1 } },
          { id: 'm', name: 'Take 3', notes: [] },
        ],
      },
    ],
  } as unknown as Project;
  it('keeps the audio of every take, not only the one playing', () => {
    expect(new Set(projectSampleIdsOf(p))).toEqual(new Set(['comp', 's1', 's2']));
  });
  it('the server keeps the same samples when it cleans up', () => {
    expect(new Set(serverIds(p))).toEqual(new Set(projectSampleIdsOf(p)));
  });
});
