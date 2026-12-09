import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'

const native = { on: false }
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => native.on, isPluginAvailable: () => native.on },
}))
const plugin = {
  requestPermissions: vi.fn(async () => ({ speechRecognition: 'granted' })),
  start: vi.fn(),
  stop: vi.fn(() => new Promise(() => undefined)),
}
vi.mock('@capacitor-community/speech-recognition', () => ({ SpeechRecognition: plugin }))

const { useSpeech, nativeError } = await import('../useSpeech')

/** A browser recogniser we can drive by hand. */
class FakeRecognition {
  static last: FakeRecognition
  lang = ''
  interimResults = false
  continuous = false
  maxAlternatives = 1
  onresult: ((e: unknown) => void) | null = null
  onerror: ((e: { error: string }) => void) | null = null
  onend: (() => void) | null = null
  start = vi.fn()
  stop = vi.fn(() => this.onend?.())
  abort = vi.fn()
  constructor() {
    FakeRecognition.last = this
  }
  say(text: string) {
    const result = Object.assign([{ transcript: text }], { isFinal: true })
    this.onresult?.({ resultIndex: 0, results: [result] })
  }
}

afterEach(() => {
  native.on = false
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('useSpeech: website', () => {
  it('hands over what the browser heard, in Bangla', () => {
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('bn', onFinal))
    expect(result.current.supported).toBe(true)

    act(() => result.current.start())
    expect(FakeRecognition.last.lang).toBe('bn-BD')
    act(() => FakeRecognition.last.say('আমার রিপোর্ট দেখাও'))
    expect(result.current.heard).toBe('আমার রিপোর্ট দেখাও')
    act(() => FakeRecognition.last.onend?.())

    expect(onFinal).toHaveBeenCalledWith('আমার রিপোর্ট দেখাও')
    expect(result.current.listening).toBe(false)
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
  it('waits for the whole sentence from the phone', async () => {
    native.on = true
    plugin.start.mockResolvedValueOnce({ matches: ['করিমের ল্যাব রিপোর্ট'] })
    const onFinal = vi.fn()
    const { result } = renderHook(() => useSpeech('bn', onFinal))

    await act(async () => result.current.start())

    await vi.waitFor(() => expect(onFinal).toHaveBeenCalledWith('করিমের ল্যাব রিপোর্ট'))
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'bn-BD', partialResults: false, popup: false }))
    expect(result.current.listening).toBe(false)
    expect(result.current.error).toBeNull()
  })

  it('stops listening and explains when the phone heard nothing', async () => {
    native.on = true
    plugin.start.mockRejectedValueOnce(new Error('No match'))
    const { result } = renderHook(() => useSpeech('en', vi.fn()))
    await act(async () => result.current.start())
    await vi.waitFor(() => expect(result.current.listening).toBe(false))
    expect(result.current.error).toBe('no-speech')
  })

  it('asks for the microphone and stops if refused', async () => {
    native.on = true
    plugin.requestPermissions.mockResolvedValueOnce({ speechRecognition: 'denied' })
    const { result } = renderHook(() => useSpeech('en', vi.fn()))
    await act(async () => result.current.start())
    await vi.waitFor(() => expect(result.current.error).toBe('denied'))
    expect(plugin.start).not.toHaveBeenCalled()
  })

  it('never stays stuck listening when the phone does not answer', async () => {
    vi.useFakeTimers()
    try {
      native.on = true
      plugin.start.mockReturnValueOnce(new Promise(() => undefined))
      const onFinal = vi.fn()
      const { result } = renderHook(() => useSpeech('en', onFinal))
      await act(async () => result.current.start())
      expect(result.current.listening).toBe(true)

      await act(async () => vi.advanceTimersByTimeAsync(20_000))

      expect(plugin.stop).toHaveBeenCalled()
      expect(result.current.listening).toBe(false)
      expect(result.current.error).toBe('no-speech')
      expect(onFinal).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('maps the recogniser errors', () => {
    expect(nativeError(new Error('Insufficient permissions'))).toBe('denied')
    expect(nativeError(new Error('No speech input'))).toBe('no-speech')
    expect(nativeError(new Error('Network error'))).toBe('failed')
  })
})
