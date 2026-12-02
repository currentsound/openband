// Tone.js defaults to a wrapped ("standardized") AudioContext, but Web Audio Modules are native
// AudioWorkletNodes that can only connect to native nodes. Run Tone on a native context instead.
// Imported first by main.tsx, before any Tone node exists.
import * as Tone from 'tone';
import { withListenerParams } from './webAudioCompat';
import { setStudioRate } from './rate';

/** How low a latency to ask the system for (Audio & MIDI): the smallest buffer, or safer ones. */
export const LATENCY_MODES = ['lowest', 'low', 'balanced', 'safe'] as const;
export type LatencyMode = (typeof LATENCY_MODES)[number];
export const LATENCY_KEY = 'openband.latency';
export function latencyMode(): LatencyMode {
  try {
    const m = localStorage.getItem(LATENCY_KEY);
    return (LATENCY_MODES as readonly string[]).includes(m ?? '') ? (m as LatencyMode) : 'low';
  } catch {
    return 'low';
  }
}
// 'lowest' asks for the smallest buffer the device allows (a number: the browser rounds it up).
const HINT: Record<LatencyMode, AudioContextLatencyCategory | number> = { lowest: 0.001, low: 'interactive', balanced: 'balanced', safe: 'playback' };

/**
 * The studio's sample rate (issue #15): 'auto' takes the output device's own rate; a number asks the
 * browser for it, to match an audio interface that another program (a DAW) holds at a given rate.
 */
export const SAMPLE_RATES = ['auto', 44100, 48000, 88200, 96000] as const;
export type SampleRatePref = (typeof SAMPLE_RATES)[number];
export const SAMPLE_RATE_KEY = 'openband.sampleRate';
export function sampleRatePref(): SampleRatePref {
  try {
    const v = Number(localStorage.getItem(SAMPLE_RATE_KEY));
    return (SAMPLE_RATES as readonly unknown[]).includes(v) ? (v as SampleRatePref) : 'auto';
  } catch {
    return 'auto';
  }
}

function makeContext(): AudioContext {
  const rate = sampleRatePref();
  if (rate !== 'auto') {
    try {
      return new AudioContext({ latencyHint: HINT[latencyMode()], sampleRate: rate });
    } catch {
      // a rate the browser refuses: the device's own
    }
  }
  return new AudioContext({ latencyHint: HINT[latencyMode()] });
}

const raw = makeContext();
Tone.setContext(new Tone.Context(withListenerParams(raw)));
// Imported audio is decoded at the studio's rate, so it isn't resampled twice.
setStudioRate(raw.sampleRate);
