import { render, screen } from '@testing-library/react'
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

describe('prescription card', () => {
  it('shows the generic and when to take a parsed medicine', () => {
    render(<PrescriptionCard prescription={rx([{ name: 'Napa', dose: '500 mg', frequency: '1+0+1 pc', duration: '5 days',
      generic: 'Paracetamol', schedule: [1, 0, 1], timing: 'after_food' }])} />)

    expect(screen.getByText('Paracetamol')).toBeInTheDocument()
    expect(screen.getByText(/Morning 1 · Night 1 · after food/)).toBeInTheDocument()
  })

  it('reads the schedule in Bangla, with halves and as-needed', async () => {
    await i18n.changeLanguage('bn')
    render(<PrescriptionCard prescription={rx([{ name: 'Napa', dose: '500 mg', frequency: '½+0+½ SOS', schedule: [0.5, 0, 0.5], asNeeded: true }])} />)

    expect(screen.getByText(/সকাল ½ · রাত ½ · শুধু প্রয়োজন হলে/)).toBeInTheDocument()
  })

  it('shows older prescriptions exactly as before', () => {
    render(<PrescriptionCard prescription={rx([{ name: 'Amoxicillin', dose: '500 mg', frequency: 'TDS' }])} />)

    expect(screen.getByText('TDS')).toBeInTheDocument()
    expect(screen.queryByText(/Morning|after food/)).not.toBeInTheDocument()
  })
})
