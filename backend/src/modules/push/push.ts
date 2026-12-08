import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/prisma.ts'
import { AppError } from '../../utils/AppError.ts'
import { sendSuccess } from '../../utils/apiResponse.ts'
import { asyncHandler } from '../../utils/asyncHandler.ts'

/** v2: the Android app registers its push token after sign-in and removes it on sign-out. */
export const pushTokenSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  lang: z.enum(['bn', 'en']).default('bn'),
})
export const pushTokenRemoveSchema = z.object({ token: z.string().trim().min(20).max(4096) })

async function patientIdOf(req: Request): Promise<string> {
  if (!req.user) throw AppError.unauthorized()
  const patient = await prisma.patient.findUnique({ where: { userId: req.user.id }, select: { id: true } })
  if (!patient) throw AppError.forbidden('Patient profile not found')
  return patient.id
}

/**
 * One row per app install. A phone that signs in to another account moves to that
 * account, so a shared phone never shows the previous person's notifications.
 */
export const registerPushController = asyncHandler(async (req: Request, res: Response) => {
  const patientId = await patientIdOf(req)
  const { token, lang } = req.body as z.infer<typeof pushTokenSchema>
  await prisma.pushDevice.upsert({ where: { token }, create: { patientId, token, lang }, update: { patientId, lang } })
  sendSuccess(res, { registered: true })
})

/** Only this patient's own install can be removed. */
export const removePushController = asyncHandler(async (req: Request, res: Response) => {
  const patientId = await patientIdOf(req)
  const { token } = req.body as z.infer<typeof pushTokenRemoveSchema>
  await prisma.pushDevice.deleteMany({ where: { token, patientId } })
  sendSuccess(res, { registered: false })
})
