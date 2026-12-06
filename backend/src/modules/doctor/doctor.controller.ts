import type { Request, Response } from 'express'
import { asyncHandler } from '../../utils/asyncHandler.ts'
import { sendPdf, sendSuccess } from '../../utils/apiResponse.ts'
import { AppError } from '../../utils/AppError.ts'
import * as doctorService from './doctor.service.ts'
import type { AskChartInput, ListQuery, ParsePrescriptionInput, SearchQuery } from './doctor.schema.ts'
import { askChart } from './chart/ask.ts'
import { getAiOverview } from './doctor.overview.ts'
import { parsePrescription } from '../../services/rx/rxParser.ts'

function userId(req: Request): string {
  if (!req.user) throw AppError.unauthorized()
  return req.user.id
}

/** req.query is already validated/coerced by `validate(schema, 'query')`. */
function query<T>(req: Request): T {
  return req.query as unknown as T
}

export const searchController = asyncHandler(async (req: Request, res: Response) => {
  const result = await doctorService.searchPatient(userId(req), query<SearchQuery>(req), req.ip)
  return sendSuccess(res, result)
})

export const myPatientsController = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, await doctorService.listMyPatients(userId(req)))
})

export const patientRecordsController = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await doctorService.getPatientRecords(
    userId(req),
    req.params.id,
    query<ListQuery>(req),
    req.ip,
  )
  return sendSuccess(res, data, 200, meta)
})

export const createRecordController = asyncHandler(async (req: Request, res: Response) => {
  const result = await doctorService.createRecord(userId(req), req.body, req.ip)
  return sendSuccess(res, result, 201)
})

export const addPrescriptionController = asyncHandler(async (req: Request, res: Response) => {
  const result = await doctorService.addPrescription(userId(req), req.params.id, req.body, req.ip)
  return sendSuccess(res, result, 201)
})

export const aiSummaryController = asyncHandler(async (req: Request, res: Response) => {
  const result = await doctorService.addAiSummary(userId(req), req.params.id, req.ip)
  return sendSuccess(res, result, 201)
})

export const patientLabReportsController = asyncHandler(async (req: Request, res: Response) => {
  const { data, meta } = await doctorService.getPatientLabReports(
    userId(req),
    req.params.id,
    query<ListQuery>(req),
    req.ip,
  )
  return sendSuccess(res, data, 200, meta)
})

export const patientLabReportFileController = asyncHandler(async (req: Request, res: Response) => {
  const { pdf, filename } = await doctorService.getPatientLabReportFile(
    userId(req),
    req.params.id,
    req.params.reportId,
    req.ip,
  )
  return sendPdf(res, pdf, filename)
})

export const aiOverviewController = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, await getAiOverview(userId(req), req.params.id, req.ip))
})

export const patientProfileController = asyncHandler(async (req: Request, res: Response) => {
  return sendSuccess(res, await doctorService.getPatientProfile(userId(req), req.params.id, req.ip))
})

/** v2 Phase 4: a question answered from this patient's record only, with sources. */
export const askChartController = asyncHandler(async (req: Request, res: Response) => {
  const { question } = req.body as AskChartInput
  return sendSuccess(res, await askChart(userId(req), req.params.id, question, req.ip))
})

/** Only an active (verified) doctor may use the parser; it reads no patient data. */
export const parsePrescriptionController = asyncHandler(async (req: Request, res: Response) => {
  await doctorService.getActiveDoctor(userId(req))
  const lines = await parsePrescription((req.body as ParsePrescriptionInput).text)
  return sendSuccess(res, { lines })
})
