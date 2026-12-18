// Take lanes and the comp tool (issue #35, as on Cubase): under an audio track, one lane per take of its
// clips. Click a take inside a segment of the comp to hear that take there; drag across a lane to give that
// stretch to the take; Alt-click cuts the comp without changing what plays. The comp is rebuilt as you go.
import { useState, type CSSProperties } from 'react';
import type { Region, Take, Track } from '../types';
import { useStore } from '../store';
import { runCommand } from '../commands';
import { cutSegment, paintSegment, pickSegment, type CompSegment } from '../takes';
import { useSnap } from '../ui/regionEdit';
import { Waveform } from './Audio';
import { useT } from '../i18n';
import * as I from './Icons';

export const LANE_H = 46;

/** The takes a clip's lanes show: all but its comp. */
export const laneTakes = (r: Region): Take[] => (r.takes ?? []).filter((t) => t.id !== r.comp?.takeId && t.audio);

/** What plays where now: the comp's segments while the comp is active, else the active take everywhere. */
export function currentSegments(r: Region): CompSegment[] {
  if (r.comp && r.activeTakeId === r.comp.takeId) return r.comp.segments.map((s) => ({ ...s }));
  const active = laneTakes(r).find((t) => t.id === r.activeTakeId) ?? laneTakes(r).at(-1);
  return active ? [{ from_beat: 0, to_beat: r.length, take_id: active.id }] : [];
}

const notify = (e: unknown) => useStore.getState().notify((e as Error).message);
const apply = (r: Region, segments: CompSegment[]) => {
  // One whole take: just that take, no comp to build.
  if (segments.length === 1 && segments[0].from_beat <= 1e-6 && segments[0].to_beat >= r.length - 1e-6 && !(r.comp && r.activeTakeId === r.comp.takeId)) return runCommand('set_active_take', { region_id: r.id, take_id: segments[0].take_id }, 'ui').catch(notify);
  return runCommand('comp_takes', { region_id: r.id, segments }, 'ui').catch(notify);
};

/** The lanes button on an audio track's header. */
export function LanesButton({ track }: { track: Track }) {
  const t = useT();
  const open = useStore((s) => !!s.takeLanes[track.id]);
  const n = useStore((s) => Math.max(0, ...s.project.regions.filter((r) => r.trackId === track.id && r.audio).map((r) => laneTakes(r).length)));
  return (
    <button
      className={`ms lanes ${open ? 'on' : ''} ${n > 1 ? 'has' : ''}`}
      onClick={() => useStore.getState().set({ takeLanes: { ...useStore.getState().takeLanes, [track.id]: !open } })}
      title={n > 1 ? t('lanes.toggleN', { n }) : t('lanes.toggle')}
      aria-pressed={open}
    >
      L
    </button>
  );
}

export function TakeLanes({ track }: { track: Track }) {
  const t = useT();
  const open = useStore((s) => !!s.takeLanes[track.id]);
  const regions = useStore((s) => s.project.regions);
  const zoom = useStore((s) => s.zoom);
  const bpm = useStore((s) => s.project.bpm);
  const snapOn = useSnap((s) => s.on);
  const [drag, setDrag] = useState<{ regionId: string; lane: number; from: number; to: number } | null>(null);
  if (!open || track.kind !== 'audio') return null;
  const clips = regions.filter((r) => r.trackId === track.id && r.audio && laneTakes(r).length);
  const lanes = Math.max(0, ...clips.map((r) => laneTakes(r).length));
  const close = () => useStore.getState().set({ takeLanes: { ...useStore.getState().takeLanes, [track.id]: false } });
  const snap = snapOn ? (zoom >= 22 ? 0.25 : 1) : 1 / 64;
  const style = { height: Math.max(1, lanes) * LANE_H, '--track': track.color } as CSSProperties;

  const down = (e: React.PointerEvent<HTMLDivElement>, r: Region, lane: number, take: Take) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const box = e.currentTarget.getBoundingClientRect();
    const beatAt = (x: number) => Math.max(0, Math.min(r.length, Math.round(((x - box.left) / zoom) / snap) * snap));
    const exact = (x: number) => Math.max(0, Math.min(r.length, (x - box.left) / zoom));
    const x0 = e.clientX;
    const from = beatAt(e.clientX);
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 4) return;
      moved = true;
      setDrag({ regionId: r.id, lane, from, to: beatAt(ev.clientX) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setDrag(null);
      const segs = currentSegments(r);
      if (e.altKey && !moved) return void apply(r, cutSegment(segs, beatAt(ev.clientX)));
      const to = beatAt(ev.clientX);
      void apply(r, moved && to !== from ? paintSegment(segs, from, to, take.id) : pickSegment(segs, exact(ev.clientX), take.id));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="lanes-row" style={style}>
      <div className="lanes-head">
        {Array.from({ length: Math.max(1, lanes) }, (_, k) => (
          <div key={k} className="lanes-name" style={{ height: LANE_H }}>
            {k === 0 && (
              <button className="icon-btn lanes-close" onClick={close} title={t('lanes.close')}>
                <I.Close width={12} height={12} />
              </button>
            )}
            <span>{lanes ? t('lanes.lane', { n: k + 1 }) : t('lanes.none')}</span>
          </div>
        ))}
      </div>
      <div className="lanes-body" title={t('lanes.hint')}>
        {clips.flatMap((r) => {
          const segs = currentSegments(r);
          return laneTakes(r).map((take, k) => {
            const used = segs.filter((s) => s.take_id === take.id);
            const seconds = (r.length * 60) / bpm;
            const preview = drag && drag.regionId === r.id && drag.lane === k ? drag : null;
            return (
              <div
                key={`${r.id}:${take.id}`}
                className={`lane-take ${used.length ? 'used' : ''}`}
                style={{ left: r.start * zoom, width: Math.max(6, r.length * zoom - 1), top: k * LANE_H, height: LANE_H - 4 }}
                onPointerDown={(e) => down(e, r, k, take)}
                data-take={take.name}
              >
                <Waveform sampleId={take.audio!.sampleId} offset={take.audio!.offset} seconds={seconds} gain={take.audio!.gain} className="lane-wave" />
                <span className="lane-take-name">{take.name}</span>
                {used.map((s, i) => (
                  <div key={i} className="lane-use" style={{ left: s.from_beat * zoom, width: (s.to_beat - s.from_beat) * zoom }} />
                ))}
                {segs.slice(1).map((s, i) => (
                  <div key={`c${i}`} className="lane-cut" style={{ left: s.from_beat * zoom }} />
                ))}
                {preview && <div className="lane-paint" style={{ left: Math.min(preview.from, preview.to) * zoom, width: Math.abs(preview.to - preview.from) * zoom }} />}
              </div>
            );
          });
        })}
      </div>
    </div>
  );
}
