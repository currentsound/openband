// Clip gain as in Cubase (issues #44, #45): the handle at the top of an audio clip or take, dragged up to raise
// its level, down to lower it (0.25 dB per pixel; Shift for fine steps); double-click for 0 dB.
import { useState } from 'react';
import { useT } from '../i18n';

export const GAIN_MIN_DB = -48;
export const GAIN_MAX_DB = 20 * Math.log10(2);
export const gainDb = (g: number) => (g > 0 ? Math.max(GAIN_MIN_DB, 20 * Math.log10(g)) : GAIN_MIN_DB);
export const fmtDb = (db: number) => (db <= GAIN_MIN_DB + 1e-9 ? '−∞ dB' : `${db > 0.05 ? '+' : db < -0.05 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`);
const fromDb = (db: number) => (db <= GAIN_MIN_DB + 1e-9 ? 0 : Math.min(2, +(10 ** (db / 20)).toFixed(4)));

/**
 * `onChange` is called while dragging (live) and `onEnd` once at the end with the final gain; `onStart` when
 * the drag begins. A double-click resets to 0 dB through onStart + onEnd.
 */
export function GainHandle({ gain, onStart, onChange, onEnd, className = '' }: { gain: number; onStart?: () => void; onChange?: (g: number) => void; onEnd?: (g: number) => void; className?: string }) {
  const t = useT();
  const [live, setLive] = useState<number | null>(null);
  const shown = live ?? gain;
  const db = gainDb(shown);
  const onDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onStart?.();
    const y0 = e.clientY;
    const db0 = gainDb(gain);
    let g = gain;
    setLive(gain);
    const move = (ev: PointerEvent) => {
      g = fromDb(Math.min(GAIN_MAX_DB, Math.max(GAIN_MIN_DB, db0 + (y0 - ev.clientY) * (ev.shiftKey ? 0.05 : 0.25))));
      setLive(g);
      onChange?.(g);
    };
    const up = () => {
      setLive(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (g !== gain) onEnd?.(g);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const changed = Math.abs(db) > 0.05;
  return (
    <div
      className={`clip-gain ${live !== null ? 'dragging' : ''} ${changed ? 'changed' : ''} ${className}`}
      onPointerDown={onDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStart?.();
        onChange?.(1);
        onEnd?.(1);
      }}
      title={t('arr.clipGain', { db: fmtDb(db) })}
      aria-label={t('arr.clipGain', { db: fmtDb(db) })}
      data-gain-db={db.toFixed(2)}
    >
      <span className="clip-gain-knob" />
      {(live !== null || changed) && <span className="clip-gain-label">{fmtDb(db)}</span>}
    </div>
  );
}
