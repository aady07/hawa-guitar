// Finds hands in a separate thread so drawing and sound never stutter. Adapted from profdayat (MIT).
import { FilesetResolver, HandLandmarker } from '../vendor/vision_bundle.js';
let lm, last = 0;

async function make(delegate) {
  const files = await FilesetResolver.forVisionTasks(new URL('../vendor/wasm', import.meta.url).href, true);
  const h = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('../models/hand_landmarker.task', import.meta.url).href, delegate },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4,
  });
  h.detectForVideo(new ImageData(640, 360), ++last); // warm up
  return h;
}

onmessage = async ({ data }) => {
  if (data.type === 'init') {
    try { lm = await make('GPU').catch(() => make('CPU')); postMessage({ type: 'ready' }); }
    catch (e) { postMessage({ type: 'error', message: String(e?.message ?? e) }); }
    return;
  }
  let hands = [];
  try {
    last = Math.max(last + 1, data.t);
    hands = lm.detectForVideo(data.frame, last).landmarks;
  } catch (e) { console.error('hand tracking failed', e); }
  data.frame.close();
  postMessage({ type: 'hands', hands, t: data.t });
};
