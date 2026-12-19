// Camera frames for a clip (issues #39, #40). Pure.

/** The centre of a frame with the clip's aspect (width/height). */
export function centreCrop(w: number, h: number, aspect: number) {
  const sw = Math.min(w, Math.round(h * aspect));
  const sh = Math.min(h, Math.round(sw / aspect));
  return { sx: Math.floor((w - sw) / 2), sy: Math.floor((h - sh) / 2), sw, sh };
}

/**
 * Which clip frames a camera frame shown at `rel` seconds (from the clip's start) stands for, given the next
 * clip frame still to send: every frame whose time has come. A slower camera repeats its frames, a faster one
 * drops some — the clip keeps its own frame rate.
 */
export function framesDue(next: number, rel: number, fps: number, total: number): number[] {
  const out: number[] = [];
  for (let f = next; f < total && f / fps <= rel + 0.5 / fps; f++) out.push(f);
  return out;
}

/** The song time (s) of a film's first frame (issue #47): the song heard now, less how long the camera has filmed. */
export const filmStart = (songNowS: number, wallNowMs: number, recStartedMs: number) => songNowS - (wallNowMs - recStartedMs) / 1000;
