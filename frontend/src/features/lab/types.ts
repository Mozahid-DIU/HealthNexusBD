/** GET /lab/search: only what a lab needs, never the patient's clinical history. */
export interface PrescribedTest {
  name: string
  /** `uploaded` once a report arrived after the latest prescription of this test. */
  status: 'pending' | 'uploaded'
  prescribedAt: string
}

export interface LabSearchResult {
  patientId: string
  uhid: string
  fullName: string
  gender: string | null
  /** A DB DATE (midnight UTC); shown as an age so the counter can confirm who is there. */
  /** Age in years (never the date of birth). */
  age?: number | null
  phone: string // masked, e.g. ********007
  prescribedTests: PrescribedTest[]
}

/** GET /lab/uploads */
export interface LabUpload {
  id: string
  testName: string
  patient: { uhid: string; fullName: string }
  fileUrl: string
  isVerified: boolean
  uploadedAt: string
}

/** POST /lab/reports */
export interface UploadedReport {
  id: string
  testName: string
  uploadedAt: string
}
