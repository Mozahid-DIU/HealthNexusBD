import { Router } from 'express'
import { authenticate } from '../../middleware/auth.ts'
import { requireRole } from '../../middleware/rbac.ts'
import { validate } from '../../middleware/validate.ts'
import { chartAskLimiter, rxParseLimiter, searchLimiter } from '../../middleware/rateLimit.ts'
import {
  askChartSchema,
  createRecordSchema,
  idParamSchema,
  listQuerySchema,
  parsePrescriptionSchema,
  patientReportParamsSchema,
  prescriptionSchema,
  searchQuerySchema,
} from './doctor.schema.ts'
import {
  addPrescriptionController,
  aiOverviewController,
  askChartController,
  aiSummaryController,
  createRecordController,
  myPatientsController,
  parsePrescriptionController,
  patientProfileController,
  patientLabReportFileController,
  patientLabReportsController,
  patientRecordsController,
  searchController,
} from './doctor.controller.ts'

export const doctorRouter = Router()

// Every route requires an authenticated doctor (verification is checked in the service).
doctorRouter.use(authenticate, requireRole('doctor'))

doctorRouter.get('/search', searchLimiter, validate(searchQuerySchema, 'query'), searchController)
doctorRouter.get('/patients', myPatientsController)
doctorRouter.get('/patients/:id', validate(idParamSchema, 'params'), patientProfileController)
// UC-06: AI briefing on the whole history (consent-gated, audited, cached while unchanged).
doctorRouter.get('/patients/:id/ai-overview', validate(idParamSchema, 'params'), aiOverviewController)
// v2 Phase 4: "Ask the chart", answered from this patient's record with sources (consent-gated, audited).
doctorRouter.post(
  '/patients/:id/ask',
  chartAskLimiter,
  validate(idParamSchema, 'params'),
  validate(askChartSchema),
  askChartController,
)
doctorRouter.get(
  '/patients/:id/records',
  validate(idParamSchema, 'params'),
  validate(listQuerySchema, 'query'),
  patientRecordsController,
)
// Lab reports of a consented patient (list + decrypted PDF), both audited.
doctorRouter.get(
  '/patients/:id/lab-reports',
  validate(idParamSchema, 'params'),
  validate(listQuerySchema, 'query'),
  patientLabReportsController,
)
doctorRouter.get(
  '/patients/:id/lab-reports/:reportId/file',
  validate(patientReportParamsSchema, 'params'),
  patientLabReportFileController,
)
doctorRouter.post('/records', validate(createRecordSchema), createRecordController)
doctorRouter.post(
  '/records/:id/prescription',
  validate(idParamSchema, 'params'),
  validate(prescriptionSchema),
  addPrescriptionController,
)
// v2 Phase 3: read typed prescription lines into fields for the doctor to check. Saves nothing.
doctorRouter.post('/prescriptions/parse', rxParseLimiter, validate(parsePrescriptionSchema), parsePrescriptionController)
doctorRouter.post(
  '/records/:id/ai-summary',
  validate(idParamSchema, 'params'),
  aiSummaryController,
)
