// Song code (v0.7.29): write the song as a few lines, one part per line, and hear it. Apply with Ctrl+Enter;
// with Live on, every pause in the typing applies it at the next bar while the song plays. A mistake keeps the
// last code that worked playing and marks its line. The intensity brings the layers (.from) in and out.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { engine } from '../audio/engine';
import { compileSong } from '../songcode/compile';
import { EXAMPLE, REFERENCE, errorOf, setIntensity, setSongCode, useSongCode } from '../songcode';
import { useT } from '../i18n';

const LIVE_PAUSE = 700;

export function SongCodePanel() {
  const t = useT();
  const saved = useStore((s) => s.project.code);
  const { draft, live, error, status, pending } = useSongCode();
  const text = draft ?? saved?.source ?? EXAMPLE;
  const [intensity, setLocal] = useState<number | null>(null);
  const shown = intensity ?? saved?.intensity ?? 1;
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const apply = async (src = text) => {
    try {
      compileSong(src);
    } catch (e) {
      useSongCode.setState({ error: errorOf(e), status: null });
      return;
    }
    useSongCode.setState({ error: null, status: engine.playing ? t('sc.waiting') : null });
    try {
      const r = await setSongCode(src, { source: 'ui' });
      if (r.superseded) return;
      useSongCode.setState({ status: r.at_bar ? t('sc.appliedAt', { bar: r.at_bar, n: r.parts?.length ?? 0 }) : t('sc.applied', { n: r.parts?.length ?? 0 }) });
    } catch (e) {
      useSongCode.setState({ error: errorOf(e), status: null, pending: false });
    }
  };

  const edit = (src: string) => {
    useSongCode.setState({ draft: src });
    clearTimeout(timer.current);
    if (!live) {
      // Not live: only say where it's wrong, after a pause.
      timer.current = setTimeout(() => {
        try {
          compileSong(src);
          useSongCode.setState({ error: null });
        } catch (e) {
          useSongCode.setState({ error: errorOf(e) });
        }
      }, LIVE_PAUSE);
      return;
    }
    timer.current = setTimeout(() => void apply(src), LIVE_PAUSE);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation(); // the studio's shortcuts (space, keys as notes) stay out of the editor
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void apply();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const a = el.selectionStart;
      const next = `${text.slice(0, a)}  ${text.slice(el.selectionEnd)}`;
      edit(next);
      requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2));
    }
  };

  const lines = text.split('\n').length;
  return (
    <div className="sc-panel">
      <div className={`sc-editor ${error ? 'has-error' : ''}`}>
        <div className="sc-gutter" ref={gutter} aria-hidden>
          {Array.from({ length: lines }, (_, k) => (
            <div key={k} className={error?.line === k + 1 ? 'err' : ''}>
              {k + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={area}
          className="sc-text"
          value={text}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label={t('sc.editor')}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={onKey}
          onKeyUp={(e) => e.stopPropagation()}
          onScroll={(e) => gutter.current && (gutter.current.scrollTop = e.currentTarget.scrollTop)}
        />
      </div>
      <aside className="sc-side">
        <div className="sc-actions">
          <button className="btn primary sc-apply" onClick={() => void apply()} title={t('sc.applyHint')}>
            {t('sc.apply')}
          </button>
          <label className={`sc-live ${live ? 'on' : ''}`} title={t('sc.liveHint')}>
            <input type="checkbox" checked={live} onChange={(e) => useSongCode.setState({ live: e.target.checked })} /> {t('sc.live')}
          </label>
          <button className="btn" onClick={() => edit(EXAMPLE)}>
            {t('sc.example')}
          </button>
        </div>
        <label className="sc-intensity" title={t('sc.intensityHint')}>
          <span>{t('sc.intensity')}</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={shown}
            disabled={!saved}
            onPointerDown={() => useStore.getState().checkpoint('Intensity')}
            onChange={(e) => {
              const v = Number(e.target.value);
              setLocal(v);
              try {
                setIntensity(v, { history: false });
              } catch (err) {
                useSongCode.setState({ error: errorOf(err) });
              }
            }}
            onPointerUp={() => setLocal(null)}
          />
          <b>{Math.round(shown * 100)}%</b>
        </label>
        <div className={`sc-status ${error ? 'err' : ''}`} role="status">
          {error ? (error.line ? error.message : `${t('sc.error')}: ${error.message}`) : pending ? t('sc.waiting') : status ?? (saved ? t('sc.ready') : t('sc.start'))}
          {error && saved && <small>{t('sc.keepsPlaying')}</small>}
        </div>
        <details className="sc-ref">
          <summary>{t('sc.reference')}</summary>
          <p>
            <code>{REFERENCE.song}</code>
          </p>
          {Object.entries(REFERENCE.sources).map(([k, v]) => (
            <p key={k}>
              <code>{v}</code>
            </p>
          ))}
          <p>{REFERENCE.patterns}</p>
          <ul>
            {Object.entries(REFERENCE.methods).map(([k, v]) => (
              <li key={k}>
                <code>{v}</code>
              </li>
            ))}
          </ul>
        </details>
      </aside>
    </div>
  );
}
