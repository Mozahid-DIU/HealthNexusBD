import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import type { Language } from '@/i18n'

export type SpeechError = 'denied' | 'no-speech' | 'failed'

interface WebRecognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onspeechstart: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type WebRecognitionCtor = new () => WebRecognition

function webRecognition(): WebRecognitionCtor | null {
  const w = globalThis as { SpeechRecognition?: WebRecognitionCtor; webkitSpeechRecognition?: WebRecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** The Android app's own recogniser: only in an APK built with the speech plugin. */
const hasNativeSpeech = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SpeechRecognition')

const LOCALE: Record<Language, string> = { bn: 'bn-BD', en: 'en-US' }

/**
 * Recognisers stop at the first short pause, which cut people off mid-sentence. So after
 * each piece we listen again, and only finish once they stay quiet this long (or tap the
 * mic). The pieces are joined into one sentence. Four seconds, because people stop to
 * think mid-sentence, and the phone needs about a second of that to start listening again.
 */
export const QUIET_MS = 4_000
/** A whole turn never listens longer than this. */
export const NATIVE_LISTEN_MS = 30_000
const NATIVE_GRACE_MS = 4_000

/** The Android recogniser's error text → what we tell the person. */
export function nativeError(err: unknown): SpeechError {
  const message = err instanceof Error ? err.message : String(err)
  if (/permission/i.test(message)) return 'denied'
  if (/no match|no speech|speech timeout/i.test(message)) return 'no-speech'
  return 'failed'
}

function webError(code: string): SpeechError {
  if (code === 'not-allowed' || code === 'service-not-allowed') return 'denied'
  return code === 'no-speech' ? 'no-speech' : 'failed'
}

/**
 * Speech to text, in Bangla or English: the phone's recogniser in the Android app, the
 * browser's on the website (Chrome, Edge, Safari). Where neither exists, `supported` is
 * false and the command bar is typed. `onFinal` gets the whole sentence once they stop.
 */
export function useSpeech(lang: Language, onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const [heard, setHeard] = useState('')
  const [error, setError] = useState<SpeechError | null>(null)
  const supported = hasNativeSpeech() || webRecognition() !== null
  const stopRef = useRef<() => void>(() => undefined)
  const finalRef = useRef(onFinal)
  finalRef.current = onFinal

  const finish = useCallback((text: string) => {
    setListening(false)
    const clean = text.trim()
    if (clean) finalRef.current(clean)
  }, [])

  const startWeb = useCallback(() => {
    const Ctor = webRecognition()
    if (!Ctor) return
    const parts: string[] = []
    const deadline = Date.now() + NATIVE_LISTEN_MS
    let done = false
    let current: WebRecognition | null = null
    let quiet: number | undefined

    const end = () => {
      done = true
      window.clearTimeout(quiet)
      current?.stop()
    }
    const listen = () => {
      const rec = new Ctor()
      rec.lang = LOCALE[lang]
      rec.interimResults = true
      rec.continuous = false
      rec.maxAlternatives = 1
      let piece = ''
      rec.onspeechstart = () => window.clearTimeout(quiet)
      rec.onresult = (e) => {
        window.clearTimeout(quiet)
        piece = Array.from(e.results, (r) => r[0]?.transcript ?? '').join(' ').trim()
        setHeard([...parts, piece].join(' '))
      }
      // Once something was heard, a later "no speech" just means they finished.
      rec.onerror = (e) => {
        if (!parts.length && !piece) setError(webError(e.error))
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') done = true
      }
      rec.onend = () => {
        if (piece) parts.push(piece)
        if (done || !piece || Date.now() >= deadline) return finish(parts.join(' '))
        listen() // they may only be pausing: keep listening for a moment
        quiet = window.setTimeout(end, QUIET_MS)
      }
      current = rec
      rec.start()
    }
    stopRef.current = end
    listen()
  }, [finish, lang])

  const startNative = useCallback(async () => {
    const { SpeechRecognition } = await import('@capacitor-community/speech-recognition')
    const permission = await SpeechRecognition.requestPermissions()
    if (permission.speechRecognition !== 'granted') {
      setError('denied')
      setListening(false)
      return
    }
    const parts: string[] = []
    const deadline = Date.now() + NATIVE_LISTEN_MS
    let done = false
    let quiet: number | undefined
    // stop() makes the recogniser finish early; its own promise never settles, so not awaited.
    const end = () => {
      done = true
      window.clearTimeout(quiet)
      void SpeechRecognition.stop()
    }
    stopRef.current = end
    const speaking = await SpeechRecognition.addListener('listeningState', ({ status }) => {
      if (status === 'started') window.clearTimeout(quiet)
    })
    try {
      while (!done) {
        // After a piece, wait a moment for more words before calling it finished.
        if (parts.length) quiet = window.setTimeout(end, QUIET_MS)
        const piece = await nativePiece(SpeechRecognition, lang, deadline, parts.length > 0, end)
        window.clearTimeout(quiet)
        if (piece) {
          parts.push(piece)
          setHeard(parts.join(' '))
        }
        if (!piece || Date.now() >= deadline) break
      }
      const text = parts.join(' ')
      if (!text) setError('no-speech')
      finish(text)
    } catch (err) {
      setError(nativeError(err))
      setListening(false)
    } finally {
      window.clearTimeout(quiet)
      void speaking.remove()
    }
  }, [finish, lang])

  const start = useCallback(() => {
    setError(null)
    setHeard('')
    setListening(true)
    try {
      if (hasNativeSpeech()) {
        startNative().catch(() => {
          setError('failed')
          setListening(false)
        })
      } else startWeb()
    } catch {
      setError('failed')
      setListening(false)
    }
  }, [startNative, startWeb])

  const stop = useCallback(() => stopRef.current(), [])

  // Leaving the screen stops the microphone.
  useEffect(() => () => stopRef.current(), [])

  return { supported, listening, heard, error, start, stop }
}

type NativeSpeech = (typeof import('@capacitor-community/speech-recognition'))['SpeechRecognition']

/**
 * One stretch of speech from the phone, up to its own pause. Without partial results,
 * start() settles once with the words, or rejects on an error. (With partial results the
 * plugin resolves at once, reports "stopped" before the final words and stays silent on
 * errors.) A recogniser that never answers is given up on rather than left "listening".
 * When earlier pieces exist, an error here only means they stopped talking: return ''.
 */
async function nativePiece(
  speech: NativeSpeech,
  lang: Language,
  deadline: number,
  hasEarlier: boolean,
  end: () => void,
): Promise<string> {
  const left = Math.max(deadline - Date.now(), 0)
  const autoStop = window.setTimeout(end, left)
  const giveUp = new Promise<{ matches?: string[] }>((resolve) => window.setTimeout(() => resolve({}), left + NATIVE_GRACE_MS))
  try {
    const result = await Promise.race([
      speech.start({ language: LOCALE[lang], maxResults: 1, partialResults: false, popup: false }),
      giveUp,
    ])
    return result.matches?.[0]?.trim() ?? ''
  } catch (err) {
    if (hasEarlier) return ''
    throw err
  } finally {
    window.clearTimeout(autoStop)
  }
}
