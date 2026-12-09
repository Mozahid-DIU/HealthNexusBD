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

/** The phone stops listening by itself after a pause; this caps a long or stuck session. */
export const NATIVE_LISTEN_MS = 12_000
const NATIVE_GRACE_MS = 4_000

/** The Android recogniser's error text → what we tell the person. */
export function nativeError(err: unknown): SpeechError {
  const message = err instanceof Error ? err.message : String(err)
  if (/permission/i.test(message)) return 'denied'
  if (/no match|no speech|speech timeout/i.test(message)) return 'no-speech'
  return 'failed'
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
    const rec = new Ctor()
    rec.lang = LOCALE[lang]
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    let text = ''
    rec.onresult = (e) => {
      text = Array.from(e.results, (r) => r[0]?.transcript ?? '').join(' ')
      setHeard(text)
    }
    rec.onerror = (e) => {
      setError(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'denied' : e.error === 'no-speech' ? 'no-speech' : 'failed')
      text = ''
    }
    rec.onend = () => finish(text)
    stopRef.current = () => rec.stop()
    rec.start()
  }, [finish, lang])

  const startNative = useCallback(async () => {
    const { SpeechRecognition } = await import('@capacitor-community/speech-recognition')
    const permission = await SpeechRecognition.requestPermissions()
    if (permission.speechRecognition !== 'granted') {
      setError('denied')
      setListening(false)
      return
    }
    // Without partial results, start() settles once with the whole sentence, or rejects on
    // an error. (With partial results the plugin resolves at once, reports "stopped" before
    // the final words and stays silent on errors, so the sentence was lost.)
    // stop() makes the recogniser finish early; its own promise never settles, so not awaited.
    stopRef.current = () => void SpeechRecognition.stop()
    const autoStop = window.setTimeout(() => void SpeechRecognition.stop(), NATIVE_LISTEN_MS)
    // Some recognisers never answer at all: give up rather than stay stuck "listening".
    const giveUp = new Promise<{ matches?: string[] }>((resolve) => window.setTimeout(() => resolve({}), NATIVE_LISTEN_MS + NATIVE_GRACE_MS))
    try {
      const result = await Promise.race([
        SpeechRecognition.start({ language: LOCALE[lang], maxResults: 1, partialResults: false, popup: false }),
        giveUp,
      ])
      const text = result.matches?.[0]?.trim() ?? ''
      if (!text) setError('no-speech')
      finish(text)
    } catch (err) {
      setError(nativeError(err))
      setListening(false)
    } finally {
      window.clearTimeout(autoStop)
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
