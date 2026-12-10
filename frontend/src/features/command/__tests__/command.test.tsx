import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { renderRoutes } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { useToastStore } from '@/stores/toast'
import { CommandSheet } from '../CommandSheet'
import { CommandBar, CommandMicButton, useCommandLauncher } from '../CommandLauncher'
import { useHandedQuestion } from '../useHandedQuestion'

/** A page that shows what the command bar handed it. */
function Landing() {
  const { pathname } = useLocation()
  useHandedQuestion((q) => {
    document.title = `asked: ${q}`
  })
  return <p>landed on {pathname}</p>
}

function setup(role: 'patient' | 'doctor', start = '/') {
  const onClose = vi.fn()
  const view = renderRoutes(
    [
      { path: '/', element: <CommandSheet open onClose={onClose} role={role} listenOnOpen={false} /> },
      { path: '/doctor/patients/:id', element: <CommandSheet open onClose={onClose} role={role} listenOnOpen={false} /> },
      { path: '*', element: <Landing /> },
    ],
    start,
  )
  return { ...view, onClose }
}

describe('Command bar', () => {
  it('sends what was typed and goes where the server says, handing over the question', async () => {
    const { calls } = mockApi({
      'POST /command': { body: envelope({ kind: 'go', to: '/patient/assistant', reply: 'Asking the assistant.', question: 'What did my doctor give me?' }) },
    })
    const { onClose } = setup('patient')

    await userEvent.type(screen.getByLabelText('Or type it here…'), 'what did my doctor give me{Enter}')

    expect(await screen.findByText('landed on /patient/assistant')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/command')!.body).toMatchObject({ text: 'what did my doctor give me', lang: 'en', history: [] })
    expect(onClose).toHaveBeenCalled()
    await vi.waitFor(() => expect(document.title).toBe('asked: What did my doctor give me?'))
    // The new page is the answer: no message is laid over it.
    expect(useToastStore.getState().toasts.some((x) => x.message === 'Asking the assistant.')).toBe(false)
  })

  it('shows a clarifying question and sends the earlier turns with the answer', async () => {
    const { calls } = mockApi({ 'POST /command': { body: envelope({ kind: 'say', reply: 'Which patient?' }) } })
    setup('doctor')

    await userEvent.type(screen.getByLabelText('Or type it here…'), 'open the chart{Enter}')
    expect(await screen.findByText('Which patient?')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Or type it here…'), 'Karim{Enter}')

    await vi.waitFor(() => expect(calls.filter((c) => c.path === '/command')).toHaveLength(2))
    expect(calls.filter((c) => c.path === '/command')[1]!.body).toMatchObject({
      text: 'Karim',
      history: [
        { role: 'user', text: 'open the chart' },
        { role: 'model', text: 'Which patient?' },
      ],
    })
  })

  it('lets the doctor pick when several patients match, and sends the chart on screen', async () => {
    const { calls } = mockApi({
      'POST /command': {
        body: envelope({
          kind: 'choose',
          reply: 'A few patients match. Which one?',
          question: 'Any allergies?',
          options: [
            { label: 'Rahim Ahmed', detail: 'BD-2026-00001', to: '/doctor/patients/p1/ask' },
            { label: 'Rahim Khan', detail: 'BD-2026-00002', to: '/doctor/patients/p2/ask' },
          ],
        }),
      },
    })
    const patientId = '3f1c2b9a-1d2e-4f50-8a6b-7c8d9e0f1a2b'
    setup('doctor', `/doctor/patients/${patientId}`)

    await userEvent.type(screen.getByLabelText('Or type it here…'), 'does rahim have allergies{Enter}')
    await userEvent.click(await screen.findByRole('button', { name: /Rahim Khan/ }))

    expect(await screen.findByText('landed on /doctor/patients/p2/ask')).toBeInTheDocument()
    expect(calls.find((c) => c.path === '/command')!.body).toMatchObject({ patientId })
  })

  it('offers examples to tap, and typing when there is no microphone', async () => {
    mockApi({ 'POST /command': { body: envelope({ kind: 'say', reply: 'Opening.' }) } })
    setup('patient')
    expect(screen.getByText('Voice isn’t available here yet. Please type instead.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show my latest lab report' }))
    expect(await screen.findByText('Opening.')).toBeInTheDocument()
  })
})

/** A browser recogniser that only counts how often it is started. */
class CountingRecognition {
  static starts = 0
  lang = ''
  interimResults = false
  continuous = false
  onresult = null
  onerror = null
  onend = null
  start() {
    CountingRecognition.starts += 1
  }
  stop() {}
  abort() {}
}

function Header() {
  const launcher = useCommandLauncher('patient')
  return (
    <>
      <CommandBar launcher={launcher} />
      <CommandMicButton launcher={launcher} />
      {launcher.sheet}
    </>
  )
}

describe('Command bar launchers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    CountingRecognition.starts = 0
  })

  it('opens ready to type from the header bar and Ctrl+K, without turning on the microphone', async () => {
    vi.stubGlobal('SpeechRecognition', CountingRecognition)
    mockApi({})
    renderRoutes([{ path: '*', element: <Header /> }], '/patient')

    // The first is the bar; the phone's microphone (hidden on larger screens) shares its name.
    await userEvent.click(screen.getAllByRole('button', { name: 'Say or type what you need' })[0]!)
    expect(screen.getByRole('dialog', { name: 'What would you like to do?' })).toBeInTheDocument()
    await vi.waitFor(() => expect(screen.getByLabelText('Or type it here…')).toHaveFocus())
    expect(CountingRecognition.starts).toBe(0)

    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.keyboard('{Control>}k{/Control}')
    await vi.waitFor(() => expect(screen.getByLabelText('Or type it here…')).toHaveFocus())
    expect(CountingRecognition.starts).toBe(0)
  })

  it('starts listening only from a microphone button', async () => {
    vi.stubGlobal('SpeechRecognition', CountingRecognition)
    mockApi({})
    renderRoutes([{ path: '*', element: <Header /> }], '/patient')

    await userEvent.click(screen.getByRole('button', { name: 'Start speaking' }))
    expect(screen.getByRole('dialog', { name: 'What would you like to do?' })).toBeInTheDocument()
    await vi.waitFor(() => expect(CountingRecognition.starts).toBe(1))
  })
})
