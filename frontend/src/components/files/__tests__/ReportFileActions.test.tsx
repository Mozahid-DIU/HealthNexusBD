import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReportFileActions } from '../ReportFileActions'

describe('ReportFileActions', () => {
  it('frees the decrypted file when the viewer closes', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL')
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:one')
    render(<ReportFileActions title="CBC" fetchFile={async () => new Blob(['%PDF'])} />)

    await userEvent.click(screen.getByRole('button', { name: 'View: CBC' }))
    expect(await screen.findByRole('dialog', { name: 'CBC' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')

    expect(revoke).toHaveBeenCalledWith('blob:one')
  })

  it('never keeps a file that arrives after the row is gone', async () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:late')
    let resolve!: (b: Blob) => void
    const { unmount } = render(
      <ReportFileActions title="CBC" fetchFile={() => new Promise<Blob>((r) => (resolve = r))} />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'View: CBC' }))
    unmount()
    await act(async () => resolve(new Blob(['%PDF'])))

    expect(create).not.toHaveBeenCalled()
  })
})

vi.mock('../PdfPages', () => ({ PdfPages: ({ url }: { url: string }) => <p>pages of {url}</p> }))

describe('ReportFileActions on a phone', () => {
  it('draws the pages itself instead of an iframe (Android shows a blank frame)', async () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({ ...original(query), matches: true })) as typeof window.matchMedia
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:phone')
    try {
      const { container } = render(<ReportFileActions title="CBC" fetchFile={async () => new Blob(['%PDF'])} />)
      await userEvent.click(screen.getByRole('button', { name: 'View: CBC' }))

      expect(await screen.findByText('pages of blob:phone')).toBeInTheDocument()
      expect(container.ownerDocument.querySelector('iframe')).toBeNull()
    } finally {
      window.matchMedia = original
    }
  })
})
