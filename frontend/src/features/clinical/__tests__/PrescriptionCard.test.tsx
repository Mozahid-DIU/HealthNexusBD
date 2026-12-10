import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n'
import { PrescriptionCard } from '../ClinicalViews'
import type { Prescription } from '@/features/patient/types'

const rx = (medications: Prescription['medications']): Prescription => ({
  id: 'rx1', medications, recommendedTests: [], notes: null, createdAt: '2026-12-05T10:00:00Z',
})

afterEach(async () => {
  await i18n.changeLanguage('en')
})

// Phones get a list of cards and wider screens a table; both are in the DOM (CSS picks one).
const table = () => within(screen.getByRole('table'))
const cards = () => within(screen.getByRole('list', { name: 'Prescription' }))

describe('prescription card', () => {
  it('shows the generic and when to take a parsed medicine', () => {
    render(<PrescriptionCard prescription={rx([{ name: 'Napa', dose: '500 mg', frequency: '1+0+1 pc', duration: '5 days',
      generic: 'Paracetamol', schedule: [1, 0, 1], timing: 'after_food' }])} />)

    expect(table().getByText('Paracetamol')).toBeInTheDocument()
    expect(table().getByText(/Morning 1 · Night 1 · after food/)).toBeInTheDocument()
    expect(table().getByText('1+0+1 pc')).toBeInTheDocument()
  })

  it('reads the schedule in Bangla, with halves and as-needed', async () => {
    await i18n.changeLanguage('bn')
    render(<PrescriptionCard prescription={rx([{ name: 'Napa', dose: '500 mg', frequency: '½+0+½ SOS', schedule: [0.5, 0, 0.5], asNeeded: true }])} />)

    expect(table().getByText(/সকাল ½ · রাত ½ · শুধু প্রয়োজন হলে/)).toBeInTheDocument()
  })

  it('reads shorthand in plain words, keeping the doctor’s code small underneath', async () => {
    render(<PrescriptionCard prescription={rx([{ name: 'Amoxicillin', dose: '500 mg', frequency: 'TDS', duration: '7 days' }])} />)

    expect(table().getByText('3 times a day')).toBeInTheDocument()
    expect(table().getByText('TDS')).toHaveClass('text-xs')
    expect(screen.queryByText(/Morning|after food/)).not.toBeInTheDocument()

    await i18n.changeLanguage('bn')
    expect(await table().findByText('দিনে ৩ বার')).toBeInTheDocument()
  })

  it('shows text it does not understand exactly as written', () => {
    render(<PrescriptionCard prescription={rx([{ name: 'Vitamin D', dose: '1 cap', frequency: 'every Friday' }])} />)

    expect(table().getByText('every Friday')).toBeInTheDocument()
    expect(cards().getByText('every Friday')).toBeInTheDocument()
  })

  it('gives phones one card per medicine with dose, how often and how long', () => {
    render(<PrescriptionCard prescription={rx([
      { name: 'Napa', dose: '500 mg', frequency: 'PRN', duration: '3 days' },
      { name: 'Seclo', dose: '20 mg', frequency: '1+0+1', duration: '14 days' },
    ])} />)

    const items = cards().getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('Napa')).toBeInTheDocument()
    expect(within(items[0]).getByText('500 mg')).toBeInTheDocument()
    expect(within(items[0]).getByText('when needed')).toBeInTheDocument()
    expect(within(items[0]).getByText('3 days')).toBeInTheDocument()
    expect(within(items[1]).getByText('morning and night')).toBeInTheDocument()
    expect(within(items[1]).getByText('1+0+1')).toBeInTheDocument()
  })
})
