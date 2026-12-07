/**
 * Face descriptors for the emergency face ID, computed in the browser: the photo never leaves
 * the device, only 128 numbers do. The library and its models (about 7 MB) load on first
 * use, so no other page pays for them.
 */
type FaceApi = typeof import('@vladmandic/face-api')

const MODELS = '/models/face'
let loading: Promise<FaceApi> | null = null

function faceApi(): Promise<FaceApi> {
  loading ??= import('@vladmandic/face-api').then(async (faceapi) => {
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODELS)
    await faceapi.nets.faceLandmark68Net.loadFromUri(MODELS)
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODELS)
    return faceapi
  })
  loading.catch(() => {
    loading = null // let a later attempt retry after a network failure
  })
  return loading
}

/** Start loading early (e.g. when the camera opens), so the capture itself is quick. */
export function preloadFaceModels(): void {
  void faceApi().catch(() => undefined)
}

export type DescriptorResult = { descriptor: number[] } | { error: 'no-face' | 'many-faces' }

/** The descriptor of the one face in the picture, or why there is none. */
export async function describeFace(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement): Promise<DescriptorResult> {
  const faceapi = await faceApi()
  const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.5 })
  const detect = (input: typeof source) => faceapi.detectAllFaces(input, options).withFaceLandmarks().withFaceDescriptors()
  let faces = await detect(source)
  // A face that fills the whole picture (a close-up) is often missed: try again with a margin.
  if (faces.length === 0) faces = await detect(withMargin(source))
  if (faces.length === 0) return { error: 'no-face' }
  if (faces.length > 1) return { error: 'many-faces' }
  return { descriptor: Array.from(faces[0].descriptor, (v) => Math.round(v * 1e5) / 1e5) }
}

/** The picture centred on a larger neutral canvas, so a close-up face has room around it. */
function withMargin(source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement): HTMLCanvasElement {
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * 1.8)
  canvas.height = Math.round(h * 1.8)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  return canvas
}
