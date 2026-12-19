// Song code (v0.7.29): the pattern strings inside note("…"), drums("…") and chord("…"). Pure.
//
// One pattern is one cycle (a bar, unless .slow/.fast say otherwise), shared out evenly between its steps:
//   "a b c d"      four steps          "~"           a rest
//   "a [b c]"      b and c share the second half   "<a b c>"   one of them per cycle, in turn
//   "a*4"          a four times in its step        "a(3,8)"    a on 3 of 8 even steps (Euclid), "(3,8,2)" turned by 2
//   "a@3 b"        a three times as long as b      "[a, c]"    a and c at once (also "a, c" at the top)
// Nothing random, nothing evaluated: the same string always gives the same notes.

export interface PatEvent {
  /** Where it starts and how long it lasts, in cycles. */
  start: number;
  dur: number;
  value: string;
}

type Node =
  | { t: 'atom'; v: string }
  | { t: 'rest' }
  | { t: 'seq'; layers: Step[][] }
  | { t: 'alt'; steps: Step[] }
  | { t: 'fast'; n: number; node: Node }
  | { t: 'euclid'; k: number; n: number; rot: number; node: Node };
interface Step {
  node: Node;
  weight: number;
}

export class PatternError extends Error {
  constructor(message: string, readonly at: number) {
    super(message);
  }
}

/** Parse a pattern string (throws PatternError with the character where it went wrong). */
export function parsePattern(src: string): Node {
  let i = 0;
  const ws = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const num = (): number => {
    ws();
    const m = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (!m) throw new PatternError(`a number was expected at "${src.slice(i, i + 6) || 'the end'}"`, i);
    i += m[0].length;
    return Number(m[0]);
  };
  const expect = (c: string) => {
    ws();
    if (src[i] !== c) throw new PatternError(`"${c}" was expected${src[i] ? ` instead of "${src[i]}"` : ' before the end'}`, i);
    i++;
  };
  const seq = (close: string): Node => {
    const layers: Step[][] = [[]];
    for (;;) {
      ws();
      if (i >= src.length) {
        if (close) throw new PatternError(`"${close}" is missing`, i);
        break;
      }
      if (src[i] === close) break;
      if (src[i] === ',') {
        i++;
        layers.push([]);
        continue;
      }
      layers[layers.length - 1].push(step());
    }
    if (layers.some((l) => !l.length)) throw new PatternError('an empty step', i);
    return { t: 'seq', layers };
  };
  const step = (): Step => {
    let node = atom();
    let weight = 1;
    for (;;) {
      if (src[i] === '*') {
        i++;
        const n = num();
        if (!(n >= 1 && n <= 64 && Number.isInteger(n))) throw new PatternError('*n needs a whole number from 1 to 64', i);
        node = { t: 'fast', n, node };
      } else if (src[i] === '(') {
        i++;
        const k = num();
        expect(',');
        const n = num();
        let rot = 0;
        ws();
        if (src[i] === ',') {
          i++;
          rot = num();
        }
        expect(')');
        if (!(Number.isInteger(k) && Number.isInteger(n) && n >= 1 && n <= 64 && k >= 0 && k <= n)) throw new PatternError('(k,n) needs whole numbers with 0 ≤ k ≤ n ≤ 64', i);
        node = { t: 'euclid', k, n, rot: Math.round(rot), node };
      } else if (src[i] === '@') {
        i++;
        weight = num();
        if (!(weight > 0 && weight <= 64)) throw new PatternError('@ needs a length above 0', i);
      } else break;
    }
    return { node, weight };
  };
  const atom = (): Node => {
    ws();
    const c = src[i];
    if (c === '[') {
      i++;
      const n = seq(']');
      i++;
      return n;
    }
    if (c === '<') {
      i++;
      const n = seq('>');
      i++;
      if (n.t !== 'seq' || n.layers.length !== 1) throw new PatternError('<…> takes one list, without commas', i);
      return { t: 'alt', steps: n.layers[0] };
    }
    if (c === '~' || c === '-' && /[\s\]>,]|$/.test(src[i + 1] ?? '')) {
      i++;
      return { t: 'rest' };
    }
    const m = /^[A-Za-z0-9#♯♭.'_+°ø][A-Za-z0-9#♯♭.'_+°ø-]*(\/[A-Za-z0-9#b]+)?/.exec(src.slice(i));
    if (!m) throw new PatternError(`"${c}" is not understood here`, i);
    i += m[0].length;
    return { t: 'atom', v: m[0] };
  };
  const root = seq('');
  ws();
  if (i < src.length) throw new PatternError(`"${src[i]}" is not understood here`, i);
  return root;
}

/** Which of n even steps get a hit, k of them spread as evenly as can be (the Euclidean rhythms), turned by rot. */
export function euclid(k: number, n: number, rot = 0): boolean[] {
  const base = Array.from({ length: n }, (_, i) => (i * k) % n < k && k > 0);
  const r = ((rot % n) + n) % n;
  return base.map((_, i) => base[(i + r) % n]);
}

/** The events of one cycle (`cycle` counts from 0), in cycles from the start of that cycle. */
export function queryCycle(node: Node, cycle: number): PatEvent[] {
  const out: PatEvent[] = [];
  const walk = (n: Node, c: number, start: number, dur: number) => {
    switch (n.t) {
      case 'atom':
        out.push({ start, dur, value: n.v });
        return;
      case 'rest':
        return;
      case 'seq':
        for (const layer of n.layers) {
          const total = layer.reduce((a, s) => a + s.weight, 0);
          let at = start;
          for (const s of layer) {
            const d = (dur * s.weight) / total;
            walk(s.node, c, at, d);
            at += d;
          }
        }
        return;
      case 'alt': {
        const s = n.steps[((c % n.steps.length) + n.steps.length) % n.steps.length];
        // The one chosen counts its own turns: a <…> inside a <…> moves on when its turn comes round.
        walk(s.node, Math.floor(c / n.steps.length), start, dur);
        return;
      }
      case 'fast':
        for (let k = 0; k < n.n; k++) walk(n.node, c * n.n + k, start + (k * dur) / n.n, dur / n.n);
        return;
      case 'euclid': {
        const hits = euclid(n.k, n.n, n.rot);
        hits.forEach((h, k) => h && walk(n.node, c, start + (k * dur) / n.n, dur / n.n));
        return;
      }
    }
  };
  walk(node, cycle, 0, 1);
  return out.sort((a, b) => a.start - b.start);
}
