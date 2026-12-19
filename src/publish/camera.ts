// The camera look (C3.c): the webcam recorded with the take, and its frames for the clip.
// Issues #39 and #40: the camera is chosen in the Clips panel (with a live preview), filmed at its own
// resolution at 30 fps, and its frames reach the encoder one by one, at the clip's frame rate, cropped to 9:16
// in the centre — never all in memory, never seeked frame by frame.
import { create } from 'zustand';
import { engine } from '../audio/engine';
import { tx } from '../storage/idb';
import { useStore } from '../store';
import { uid } from '../music';
import { centreCrop, filmStart, framesDue } from './frames';

export { centreCrop, framesDue };

export interface CameraTake {
  id: string;
  projectId: string;
  /** Where on the song (seconds) its first frame was filmed: below 0 when the camera began before the song. */
  startS: number;
  type: string;
  blob: Blob;
  createdAt: number;
  /** What the camera gave (for the record): width, height, frame rate. */
  width?: number;
  height?: number;
  fps?: number;
}

export interface CameraDevice {
  id: string;
  label: string;
}

const CAMERA_KEY = 'openband.cameraId';
const savedCamera = () => {
  try {
    return localStorage.getItem(CAMERA_KEY);
  } catch {
    return null;
  }
};

/** The cameras, the one chosen (null: the browser's default) and the live preview stream. */
export const useCamera = create<{ devices: CameraDevice[]; deviceId: string | null; preview: MediaStream | null; filming: boolean }>(() => ({ devices: [], deviceId: savedCamera(), preview: null, filming: false }));

/** The cameras by name; their names come once the camera is allowed, so it asks when it must. */
export async function listCameras(ask = false): Promise<CameraDevice[]> {
  const md = navigator.mediaDevices;
  const read = async () => ((await md?.enumerateDevices?.().catch(() => [])) ?? []).filter((d) => d.kind === 'videoinput');
  let cams = await read();
  if (ask && !cams.some((d) => d.label) && md?.getUserMedia) {
    const s = await md.getUserMedia({ video: true }).catch(() => null);
    s?.getTracks().forEach((t) => t.stop());
    cams = await read();
  }
  const devices = cams.filter((d) => d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
  useCamera.setState({ devices });
  return devices;
}

/**
 * What to ask the camera for: its own landscape HD at 30 fps (most webcams have no portrait mode, and asking
 * for one made the browser fall back to a small one); the clip crops the 9:16 it needs from the centre.
 */
export const cameraConstraints = (deviceId: string | null): MediaTrackConstraints => ({
  ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
  width: { ideal: 1920 },
  height: { ideal: 1080 },
  frameRate: { ideal: 30 },
});

async function openCamera(deviceId: string | null) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: cameraConstraints(deviceId), audio: false });
  void listCameras();
  return stream;
}

/** Choose the camera (issue #39); with the preview on, it switches at once. */
export async function chooseCamera(deviceId: string | null) {
  useCamera.setState({ deviceId });
  try {
    if (deviceId) localStorage.setItem(CAMERA_KEY, deviceId);
    else localStorage.removeItem(CAMERA_KEY);
  } catch {
    // not persisted
  }
  if (useCamera.getState().preview && !useCamera.getState().filming) {
    await setCameraPreview(false);
    await setCameraPreview(true);
  }
}

/** The live preview: what the camera sees, to frame yourself before filming (and while). */
export async function setCameraPreview(on: boolean) {
  const cur = useCamera.getState().preview;
  if (!on) {
    if (!useCamera.getState().filming) cur?.getTracks().forEach((t) => t.stop());
    useCamera.setState({ preview: null });
    return;
  }
  if (cur) return;
  useCamera.setState({ preview: await openCamera(useCamera.getState().deviceId) });
}

let active: { stop: () => Promise<CameraTake> } | null = null;

/** Start the song with the camera on. Stop ends both. */
export async function startCameraTake() {
  if (active) throw new Error('The camera is already recording');
  const shown = useCamera.getState().preview;
  const stream = shown ?? (await openCamera(useCamera.getState().deviceId));
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))!;
  const settings = stream.getVideoTracks()[0]?.getSettings() ?? {};
  // Enough bits for HD at 30 fps without blocks (it is cropped and scaled up later).
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
  const parts: Blob[] = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  // #47: the song time of the first frame is measured, not guessed from the playhead before play(): the
  // recorder starts first and the transport some time later (a lookAhead, a sleeping audio context).
  const recStarted = new Promise<number>((r) => (rec.onstart = () => r(performance.now())));
  rec.start(1000);
  useCamera.setState({ filming: true });
  await engine.play();
  useStore.getState().set({ isPlaying: true });
  const recAt = await recStarted;
  await new Promise((r) => setTimeout(r, 300)); // past the lookAhead and the output latency: the song is heard
  const startS = filmStart((engine.shownPosition * 60) / useStore.getState().project.bpm, performance.now(), recAt);
  active = {
    stop: () =>
      new Promise((resolve) => {
        rec.onstop = async () => {
          // The preview keeps its stream; a stream opened only to film is closed.
          if (!useCamera.getState().preview) stream.getTracks().forEach((t) => t.stop());
          useCamera.setState({ filming: false });
          engine.stop();
          useStore.getState().set({ isPlaying: false });
          const take: CameraTake = {
            id: uid('cam'),
            projectId: useStore.getState().project.meta?.projectId ?? 'local',
            startS,
            type,
            blob: new Blob(parts, { type }),
            createdAt: Date.now(),
            ...(settings.width ? { width: settings.width, height: settings.height, fps: settings.frameRate } : {}),
          };
          await tx('media', 'readwrite', (s) => s.put(take));
          active = null;
          resolve(take);
        };
        rec.stop();
      }),
  };
}

export const stopCameraTake = () => {
  if (!active) throw new Error('The camera is not recording');
  return active.stop();
};

export async function latestCameraTake(projectId: string) {
  const all = (await tx<CameraTake[]>('media', 'readonly', (s) => s.getAll())) ?? [];
  return all.filter((t) => t.projectId === projectId).sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

/** Frames held for the encoder at most (each a few MB): the video pauses when it is ahead by this much. */
const AHEAD = 24;

/**
 * Send the camera take's frames from `fromS` (song seconds) to the encoder through `port`, `fps` per second
 * for `seconds`, each cropped to `aspect` in the centre. The video plays (no seeking frame by frame, which
 * froze on recordings without an index) and pauses while the encoder is behind. Resolves when all are sent.
 */
export async function streamCameraFrames(take: CameraTake, fromS: number, seconds: number, fps: number, aspect: number, port: MessagePort) {
  const total = Math.max(1, Math.ceil(seconds * fps));
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  // Decoding needs the element in the page in some browsers; out of sight.
  Object.assign(video.style, { position: 'fixed', left: '-10000px', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
  document.body.appendChild(video);
  const url = URL.createObjectURL(take.blob);
  video.src = url;
  let consumed = -1;
  let next = 0;
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    port.postMessage({ type: 'end' });
    video.pause();
    video.remove();
    URL.revokeObjectURL(url);
  };
  try {
    await new Promise((r, f) => ((video.onloadeddata = r), (video.onerror = () => f(new Error('The camera take does not open')))));
    // Seconds into the film where the clip starts: below 0 when the clip starts before the camera did (#47),
    // and its first frame stands in for the time before it.
    const offset = fromS - take.startS;
    // One seek to where the clip starts; if the recording can't be seeked, it plays from its start instead.
    if (offset > 0) {
      video.currentTime = offset;
      const ok = await Promise.race([new Promise((r) => (video.onseeked = () => r(true))), new Promise((r) => setTimeout(() => r(false), 8000))]);
      if (!ok) video.currentTime = 0;
    }
    const crop = centreCrop(video.videoWidth, video.videoHeight, aspect);
    const send = async (f: number) => {
      const bmp = await createImageBitmap(video, crop.sx, crop.sy, crop.sw, crop.sh);
      port.postMessage({ type: 'frame', i: f, bitmap: bmp }, [bmp]);
    };
    let room: (() => void) | null = null;
    let busy = false; // sending the frames of the one on screen: it must stay on screen
    /** Wait while the encoder holds AHEAD frames not yet used (the video paused meanwhile). */
    const roomFor = () => (next - consumed <= AHEAD ? Promise.resolve() : new Promise<void>((r) => (room = r)));
    await new Promise<void>((resolve, reject) => {
      port.onmessage = (ev) => {
        if (ev.data?.type !== 'used') return;
        consumed = ev.data.i;
        if (room && next - consumed <= AHEAD) {
          const r = room;
          room = null;
          r();
        }
        if (video.paused && !finished && !busy && next - consumed < AHEAD / 2) void video.play().catch(reject);
      };
      const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, m: { mediaTime: number }) => void) => number }).requestVideoFrameCallback?.bind(video);
      if (rvfc) {
        // Every decoded frame as it is shown: the clip frames whose time has come get it.
        const onFrame = async (_: number, m: { mediaTime: number }) => {
          try {
            busy = true;
            for (const f of framesDue(next, m.mediaTime - offset, fps, total)) {
              if (next - consumed > AHEAD) {
                // Many frames from one (the time before the camera began): hold on to it until there is room.
                video.pause();
                await roomFor();
              }
              await send(f);
              next = f + 1;
            }
            busy = false;
            if (next >= total) return resolve();
            if (next - consumed > AHEAD) video.pause();
            else if (video.paused) void video.play().catch(reject);
            rvfc(onFrame);
          } catch (e) {
            reject(e);
          }
        };
        rvfc(onFrame);
        video.onended = () => resolve();
        void video.play().catch(reject);
      } else {
        // Without frame callbacks: seek forward one clip frame at a time.
        void (async () => {
          for (; next < total; next++) {
            const at = Math.max(0, offset + next / fps);
            if (Number.isFinite(video.duration) && at > video.duration) break;
            video.currentTime = at;
            await new Promise((r) => (video.onseeked = r));
            await send(next);
            while (next - consumed > AHEAD) await new Promise((r) => setTimeout(r, 20));
          }
          resolve();
        })().catch(reject);
      }
    });
  } finally {
    done();
  }
}
