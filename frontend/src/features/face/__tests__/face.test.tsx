import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderPage } from '@/test/render'
import { envelope, mockApi } from '@/test/mockApi'
import { FaceIdCard } from '../FaceIdCard'
import { FaceSearch } from '../FaceSearch'

// The camera and the face model are browser-only: the capture step hands back a descriptor.
const DESCRIPTOR = Array.from({ length: 128 }, (_, i) => i / 1000)
vi.mock('../FaceCapture', () => ({
  FaceCapture: ({ actionLabel, onDescriptor }: { actionLabel: string; onDescriptor: (d: number[]) => void }) => (
    <button type="button" onClick={() => onDescriptor(DESCRIPTOR)}>
      {actionLabel}
    </button>
  ),
}))

describe('Emergency face ID (patient)', () => {
  it('is off until the patient agrees, then saves only the descriptor', async () => {
    const { calls } = mockApi({ 'PUT /patient/face': { body: envelope({ faceEnrolled: true }) } })
    renderPage(<FaceIdCard enrolled={false} />)

    const turnOn = screen.getByRole('button', { name: 'Turn on face ID' })
    expect(turnOn).toBeDisabled()
    expect(screen.getByText(/Your photo never leaves this device/)).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/I want doctors to be able to find me/))
    await userEvent.click(turnOn)
    await userEvent.click(screen.getByRole('button', { name: 'Save my face' }))

    await vi.waitFor(() => expect(calls.find((c) => c.method === 'PUT' && c.path === '/patient/face')!.body).toEqual({ descriptor: DESCRIPTOR }))
    // Back to the card once saved (the profile then reloads as "on").
    expect(await screen.findByRole('button', { name: 'Turn on face ID' })).toBeInTheDocument()
  })

  it('turns off and deletes when on, only after the patient confirms', async () => {
    const { calls } = mockApi({ 'DELETE /patient/face': { body: envelope({ faceEnrolled: false }) } })
    renderPage(<FaceIdCard enrolled />)
    const deletes = () => calls.filter((c) => c.method === 'DELETE' && c.path === '/patient/face')

    await userEvent.click(screen.getByRole('button', { name: 'Turn off and delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'Turn off face ID?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(deletes()).toHaveLength(0)

    await userEvent.click(screen.getByRole('button', { name: 'Turn off and delete' }))
    const again = await screen.findByRole('dialog', { name: 'Turn off face ID?' })
    await userEvent.click(within(again).getByRole('button', { name: 'Turn off and delete' }))
    await vi.waitFor(() => expect(deletes()).toHaveLength(1))
  })
})

describe('Emergency face search (doctor)', () => {
  it('opens the matched patient by UHID', async () => {
    mockApi({ 'POST /consent/emergency/face-search': { body: envelope({ uhid: 'BD-2026-01235' }) } })
    const onFound = vi.fn()
    renderPage(<FaceSearch onFound={onFound} />)
    await userEvent.click(screen.getByRole('button', { name: /Patient cannot tell you who they are/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Find patient' }))
    await vi.waitFor(() => expect(onFound).toHaveBeenCalledWith('BD-2026-01235'))
  })

  it('says so when no one clearly matches', async () => {
    mockApi({ 'POST /consent/emergency/face-search': { status: 404, body: { success: false, data: null, error: 'No patient clearly matches this face' } } })
    renderPage(<FaceSearch onFound={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /Patient cannot tell you who they are/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Find patient' }))
    expect(await screen.findByText(/No patient clearly matches this face/)).toBeInTheDocument()
  })
})
