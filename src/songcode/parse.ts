// Song code (v0.7.29): a song written as a few lines of code, one per part, in the spirit of live-coding
// tools. Only this small language is read: names, calls, strings, numbers and { } options. Nothing is run as
// JavaScript, so code from anyone (a chat, a file) can be applied safely. Pure.
//
//   song({ title: "Night drive", bpm: 96, key: "Am", bars: 8 })
//   kick = drums("bd*4")
//   bass = note("a1 ~ a1 [c2 e2]").sound("sub-bass").from(0.3)
//
// A line is `name = source(…).method(…)…` or a bare call such as song(…). A chain may go on over the next
// lines when they start with ".". Comments: // and #.

export type Value = string | number | boolean | { [k: string]: Value };
export interface Call {
  name: string;
  args: Value[];
  line: number;
}
export interface Statement {
  /** The part's name (`kick = …`), or null for a bare call (`song(…)`). */
  target: string | null;
  calls: Call[];
  line: number;
}

export class CodeError extends Error {
  constructor(message: string, readonly line: number, readonly col: number) {
    super(`Line ${line}: ${message}`);
  }
}

type Tok = { k: 'id' | 'str' | 'num' | 'p'; v: string; line: number; col: number; nl: boolean };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let line = 1;
  let col = 1;
  let nl = true;
  let i = 0;
  const adv = (n: number) => {
    for (let k = 0; k < n; k++) {
      if (src[i] === '\n') {
        line++;
        col = 1;
      } else col++;
      i++;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      nl = true;
      adv(1);
      continue;
    }
    if (/\s/.test(c) || c === ';') {
      if (c === ';') nl = true;
      adv(1);
      continue;
    }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) {
      while (i < src.length && src[i] !== '\n') adv(1);
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) throw new CodeError('a /* comment is not closed', line, col);
      adv(end + 2 - i);
      continue;
    }
    const at = { line, col, nl };
    nl = false;
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let v = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\' && j + 1 < src.length) j++;
        else if (src[j] === '\n' && c !== '`') throw new CodeError('a string is not closed on its line', at.line, at.col);
        v += src[j];
        j++;
      }
      if (j >= src.length) throw new CodeError('a string is not closed', at.line, at.col);
      out.push({ k: 'str', v, ...at });
      adv(j + 1 - i);
      continue;
    }
    const num = /^-?(\d+\.?\d*|\.\d+)/.exec(src.slice(i));
    if (num && (c !== '-' || /[\d.]/.test(src[i + 1] ?? ''))) {
      out.push({ k: 'num', v: num[0], ...at });
      adv(num[0].length);
      continue;
    }
    const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
    if (id) {
      out.push({ k: 'id', v: id[0], ...at });
      adv(id[0].length);
      continue;
    }
    if ('(){}.,=:[]'.includes(c)) {
      out.push({ k: 'p', v: c, ...at });
      adv(1);
      continue;
    }
    throw new CodeError(`"${c}" is not part of song code`, line, col);
  }
  return out;
}

/** Read song code into its statements (throws CodeError with the line and column). */
export function parseCode(src: string): Statement[] {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const end = () => i >= toks.length;
  const last = () => toks[Math.min(i, toks.length - 1)] ?? { line: 1, col: 1 };
  const fail = (msg: string, t = peek() ?? last()): never => {
    throw new CodeError(msg, t.line, t.col);
  };
  const want = (v: string) => {
    const t = peek();
    if (!t || t.k !== 'p' || t.v !== v) fail(`"${v}" was expected${t ? ` before "${t.v}"` : ' at the end'}`);
    i++;
  };
  const value = (): Value => {
    const t = peek();
    if (!t) return fail('a value was expected at the end');
    if (t.k === 'str') return (i++, t.v);
    if (t.k === 'num') return (i++, Number(t.v));
    if (t.k === 'id' && (t.v === 'true' || t.v === 'false')) return (i++, t.v === 'true');
    if (t.k === 'p' && t.v === '{') {
      i++;
      const o: { [k: string]: Value } = {};
      while (!(peek()?.k === 'p' && peek().v === '}')) {
        const key = peek();
        if (!key || (key.k !== 'id' && key.k !== 'str' && key.k !== 'num')) fail('a name was expected in { }');
        i++;
        want(':');
        o[key!.v] = value();
        if (peek()?.k === 'p' && peek().v === ',') i++;
        else break;
      }
      want('}');
      return o;
    }
    if (t.k === 'p' && t.v === '[') {
      // A list is read as the pattern it stands for: ["c4", "e4"] is "c4 e4".
      i++;
      const items: string[] = [];
      while (!(peek()?.k === 'p' && peek().v === ']')) {
        const v = value();
        items.push(String(v));
        if (peek()?.k === 'p' && peek().v === ',') i++;
        else break;
      }
      want(']');
      return items.join(' ');
    }
    return fail(`"${t.v}" is not a value: use "text", numbers or { }`);
  };
  const call = (): Call => {
    const t = peek();
    if (!t || t.k !== 'id') return fail(`a name such as note(…) was expected${t ? ` instead of "${t.v}"` : ''}`);
    i++;
    want('(');
    const args: Value[] = [];
    while (!(peek()?.k === 'p' && peek().v === ')')) {
      args.push(value());
      if (peek()?.k === 'p' && peek().v === ',') i++;
      else break;
    }
    want(')');
    return { name: t.v, args, line: t.line };
  };
  const out: Statement[] = [];
  while (!end()) {
    const first = peek();
    if (!first.nl && out.length) fail('one part per line: start a new line');
    let target: string | null = null;
    if (first.k === 'id' && (first.v === 'const' || first.v === 'let' || first.v === 'var')) i++;
    const name = peek();
    if (name?.k === 'id' && toks[i + 1]?.k === 'p' && toks[i + 1].v === '=') {
      target = name.v;
      i += 2;
    }
    const calls = [call()];
    while (peek()?.k === 'p' && peek().v === '.') {
      i++;
      calls.push(call());
    }
    out.push({ target, calls, line: first.line });
  }
  return out;
}
