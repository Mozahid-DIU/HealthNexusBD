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
    let text = ''
    await SpeechRecognition.removeAllListeners()
    await SpeechRecognition.addListener('partialResults', (data) => {
      text = data.matches[0] ?? text
      setHeard(text)
    })
    await SpeechRecognition.addListener('listeningState', (data) => {
      if (data.status !== 'stopped') return
      void SpeechRecognition.removeAllListeners()
      if (!text) setError('no-speech')
      finish(text)
    })
    stopRef.current = () => void SpeechRecognition.stop()
    await SpeechRecognition.start({ language: LOCALE[lang], maxResults: 1, partialResults: true, popup: false })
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
