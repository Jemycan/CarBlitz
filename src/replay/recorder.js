/**
 * Encodes frames to video, several samples per frame for real motion blur.
 */
import { muxMp4 } from './mp4.js';

// draw(i, sub) renders sub-sample `sub` of frame `i`; the canvas holds the finished frame after the last one
export async function recordVideo({ canvas, w, h, frames, fps, subs, draw, progress, stopped }) {
  if (!('VideoEncoder' in window)) {
    throw Error('This browser has no video encoder. Try Chrome, Edge or Safari.');
  }

  const ch = [];
  let avcC, err;
  const enc = new VideoEncoder({
    output: (c, m) => {
      const d = new Uint8Array(c.byteLength);
      c.copyTo(d);
      ch.push({ d, k: c.type === 'key' });
      if (m?.decoderConfig?.description) {
        const q = m.decoderConfig.description;
        avcC = new Uint8Array(
          q.buffer ? q.buffer.slice(q.byteOffset || 0, (q.byteOffset || 0) + q.byteLength) : q,
        );
      }
    },
    error: e => (err = e),
  });

  let cfg;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
    const c = {
      codec,
      width: w,
      height: h,
      bitrate: w * h * 20,
      framerate: fps,
      avc: { format: 'avc' },
      latencyMode: 'quality',
    };

    if ((await VideoEncoder.isConfigSupported(c).catch(() => ({}))).supported) {
      cfg = c;
      break;
    }
  }

  if (!cfg) throw Error('This browser cannot encode H.264 video.');
  enc.configure(cfg);
  for (let i = 0; i < frames; i++) {
    for (let s = 0; s < subs; s++) draw(i, s);
    const f = new VideoFrame(canvas, { timestamp: ((i * 1e6) / fps) | 0, duration: (1e6 / fps) | 0 });

    enc.encode(f, { keyFrame: i % fps === 0 });
    f.close();
    progress(i / frames);
    while (enc.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 4));
    await new Promise(r => setTimeout(r));
    if (err) throw err;
    if (stopped()) {
      enc.close();
      return null;
    }
  }

  await enc.flush();
  enc.close();
  if (!avcC || !ch.length) throw Error('The encoder returned no video.');
  return muxMp4(ch, avcC, w, h, fps);
}
