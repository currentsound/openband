// The studio's sample rate, set once its audio context exists (no imports: context.ts loads first).
let rate = 44100;
const listeners = new Set<(r: number) => void>();
export const studioRate = () => rate;
export function setStudioRate(r: number) {
  rate = r;
  listeners.forEach((fn) => fn(r));
}
export const onStudioRate = (fn: (r: number) => void) => void listeners.add(fn);
