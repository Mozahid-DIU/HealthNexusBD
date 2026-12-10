import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

const native = { on: false }
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on, isPluginAvailable: () => native.on },
}))

/** The phone's recogniser: each start() waits until the test answers it or stop() ends it. */
let pending: { resolve: (v: { matches?: string[] }) => void; reject: (e: Error) => void } | null = null
let stateListener: ((data: { status: 'started' | 'stopped' }) => void) | null = null
const plugin = {
  requestPermissions: vi.fn(async () => ({ speechRecognition: 'granted' })),
  start: vi.fn(
    () =>
      new Promise<{ matches?: string[] }>((resolve, reject) => {
        pending = { resolve, reject }
      }),
  ),
  // Stopping makes the real recogniser give up on silence with "No match".
  stop: vi.fn(() => {
    pending?.reject(new Error('No match'))
    return new Promise(() => undefined)
  }),
  addListener: vi.fn(async (_event: string, fn: (data: { status: 'started' | 'stopped' }) => void) => {
    stateListener = fn
    return { remove: vi.fn(async () => undefined) }
  }),
}
vi.mock('@capacitor-community/speech-recognition', () => ({ SpeechRecognition: plugin }))

const { useSpeech, nativeError, QUIET_MS } = await import('../useSpeech')

/** A browser recogniser we can drive by hand. */
class FakeRecognition {
  static last: FakeRecognition
  static count = 0
  lang = ''
  interimResults = false
  continuous = false
  maxAlternatives = 1
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  onspeechstart: (() => void) | null = null
  start = vi.fn()
  stop = vi.fn(() => this.onend?.())
  abort = vi.fn()
  constructor() {
    FakeRecognition.last = this
    FakeRecognition.count += 1
  }
  say(text: string) {
    this.onspeechstart?.()
    const result = Object.assign([{ transcript: text }], { isFinal: true })
    this.onresult?.({ resultIndex: 0, results: [result] })
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  FakeRecognition.count = 0
  pending = null
  stateListener = null
})

afterEach(() => {
  vi.useRealTimers()
  native.on = false
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('useSpeech: website', () => {
  it('hands over what the browser heard, in Bangla, once they stay quiet', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('bn', onFinal))
    expect(result.current.supported).toBe(true)

    act(() => result.current.start())
    expect(FakeRecognition.last.lang).toBe('bn-BD')
    act(() => FakeRecognition.last.say('আমার রিপোর্ট দেখাও'))
    expect(result.current.heard).toBe('আমার রিপোর্ট দেখাও')
    act(() => FakeRecognition.last.onend?.())

    // A pause is not the end: still listening, nothing sent yet.
    expect(onFinal).not.toHaveBeenCalled()
    expect(result.current.listening).toBe(true)

    act(() => vi.advanceTimersByTime(QUIET_MS))
    expect(onFinal).toHaveBeenCalledWith('আমার রিপোর্ট দেখাও')
    expect(result.current.listening).toBe(false)
  })

  it('keeps listening through a pause and joins the pieces into one sentence', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('bn', onFinal))

    act(() => result.current.start())
    act(() => FakeRecognition.last.say('অজ্ঞান রোগী আসছে'))
    act(() => FakeRecognition.last.onend?.())
    act(() => vi.advanceTimersByTime(QUIET_MS - 500))
    act(() => FakeRecognition.last.say('নাম রহিম'))
    act(() => vi.advanceTimersByTime(QUIET_MS))
    expect(onFinal).not.toHaveBeenCalled()
    act(() => FakeRecognition.last.onend?.())
    act(() => vi.advanceTimersByTime(QUIET_MS))

    expect(onFinal).toHaveBeenCalledTimes(1)
    expect(onFinal).toHaveBeenCalledWith('অজ্ঞান রোগী আসছে নাম রহিম')
  })

  it('sends at once when they tap the microphone to finish', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('en', onFinal))

    act(() => result.current.start())
    act(() => FakeRecognition.last.say('show my lab reports'))
    act(() => result.current.stop())

    expect(onFinal).toHaveBeenCalledWith('show my lab reports')
    expect(FakeRecognition.count).toBe(1)
  })

  it('says the microphone is blocked when the browser refuses it', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    const { result } = renderHook(() => useSpeech('en', vi.fn()))
    act(() => result.current.start())
    act(() => {
      FakeRecognition.last.onerror?.({ error: 'not-allowed' })
      FakeRecognition.last.onend?.()
    })
    expect(result.current.error).toBe('denied')
    expect(result.current.listening).toBe(false)
  })
})

describe('useSpeech: Android app', () => {
  it('waits for the whole sentence from the phone, then a quiet moment', async () => {
    native.on = true
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('bn', onFinal))

    await act(async () => result.current.start())
    await act(async () => pending?.resolve({ matches: ['করিমের ল্যাব রিপোর্ট'] }))
    expect(onFinal).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTimeAsync(QUIET_MS))

    expect(onFinal).toHaveBeenCalledWith('করিমের ল্যাব রিপোর্ট')
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'bn-BD', partialResults: false, popup: false }))
    expect(result.current.listening).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('joins what was said before and after a pause', async () => {
    native.on = true
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('bn', onFinal))

    await act(async () => result.current.start())
    await act(async () => pending?.resolve({ matches: ['অজ্ঞান রোগী'] }))
    await act(async () => vi.advanceTimersByTimeAsync(1_000))
    // They start talking again: the quiet timer must not cut them off.
    act(() => stateListener?.({ status: 'started' }))
    await act(async () => vi.advanceTimersByTimeAsync(QUIET_MS * 2))
    await act(async () => pending?.resolve({ matches: ['ফোন ০১৭১১'] }))
    await act(async () => vi.advanceTimersByTimeAsync(QUIET_MS))

    expect(onFinal).toHaveBeenCalledTimes(1)
    expect(onFinal).toHaveBeenCalledWith('অজ্ঞান রোগী ফোন ০১৭১১')
    expect(result.current.heard).toBe('অজ্ঞান রোগী ফোন ০১৭১১')
  })

  it('stops listening and explains when the phone heard nothing', async () => {
    native.on = true
    plugin.start.mockRejectedValueOnce(new Error('No match'))
    const { result } = renderHook(() => useSpeech('en', vi.fn()))
    await act(async () => result.current.start())
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(result.current.listening).toBe(false)
    expect(result.current.error).toBe('no-speech')
  })

  it('asks for the microphone and stops if refused', async () => {
    native.on = true
    plugin.requestPermissions.mockResolvedValueOnce({ speechRecognition: 'denied' })
    const { result } = renderHook(() => useSpeech('en', vi.fn()))
    await act(async () => result.current.start())
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(result.current.error).toBe('denied')
    expect(plugin.start).not.toHaveBeenCalled()
  })

  it('never stays stuck listening when the phone does not answer', async () => {
    native.on = true
    plugin.start.mockReturnValueOnce(new Promise(() => undefined))
    plugin.stop.mockReturnValueOnce(new Promise(() => undefined))
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('en', onFinal))
    await act(async () => result.current.start())
    expect(result.current.listening).toBe(true)

    await act(async () => vi.advanceTimersByTimeAsync(40_000))

    expect(plugin.stop).toHaveBeenCalled()
    expect(result.current.listening).toBe(false)
    expect(result.current.error).toBe('no-speech')
    expect(onFinal).not.toHaveBeenCalled()
  })

  it('maps the recogniser errors', () => {
    expect(nativeError(new Error('Insufficient permissions'))).toBe('denied')
    expect(nativeError(new Error('No speech input'))).toBe('no-speech')
    expect(nativeError(new Error('Network error'))).toBe('failed')
  })
})
