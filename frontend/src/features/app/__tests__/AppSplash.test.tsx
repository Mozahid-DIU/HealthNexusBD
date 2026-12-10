import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'

/** A router we can move from "loading the first page" to "ready" by hand. */
const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    state: { initialized: false, navigation: { state: 'loading' } },
    listeners,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
})
vi.mock('@/app/router', () => ({ router: fake }))

const { AppSplash } = await import('../AppSplash')

const splashShown = () => screen.queryByText('BD') !== null
/** Effects schedule the next timer after each step, so move time in small steps. */
function wait(ms: number) {
  for (let t = 0; t < ms; t += 50) act(() => vi.advanceTimersByTime(50))
}
function finishLoading() {
  fake.state = { initialized: true, navigation: { state: 'idle' } }
  act(() => fake.listeners.forEach((fn) => fn()))
}

beforeEach(() => {
  vi.useFakeTimers()
  fake.state = { initialized: false, navigation: { state: 'loading' } }
})
afterEach(() => vi.useRealTimers())

describe('AppSplash', () => {
  it('stays up while the first page is still loading, then fades out', () => {
    render(<AppSplash><p>home</p></AppSplash>)
    wait(3_000)
    expect(splashShown()).toBe(true)

    finishLoading()
    wait(150 + 350 + 100)
    expect(splashShown()).toBe(false)
    expect(screen.getByText('home')).toBeInTheDocument()
  })

  it('shows for at least a moment even when the page is ready at once', () => {
    fake.state = { initialized: true, navigation: { state: 'idle' } }
    render(<AppSplash><p>home</p></AppSplash>)
    wait(300)
    expect(splashShown()).toBe(true)
    wait(800)
    expect(splashShown()).toBe(false)
  })

  it('never blocks the app for more than a few seconds', () => {
    render(<AppSplash><p>home</p></AppSplash>)
    wait(8_000 + 450)
    expect(splashShown()).toBe(false)
  })
})
