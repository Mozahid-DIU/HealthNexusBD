import type { Request, Response } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/prisma.ts'
import { AppError } from '../../utils/AppError.ts'
import { sendSuccess } from '../../utils/apiResponse.ts'
import { asyncHandler } from '../../utils/asyncHandler.ts'
import { writeAudit } from '../../utils/audit.ts'
import { decrypt, encrypt } from '../../utils/crypto.ts'
import { getActiveDoctor } from '../doctor/doctor.service.ts'

/**
 * v2 emergency face ID: finding an unconscious or unaccompanied patient by their face.
 *
 * The browser turns a photo into a 128-number face descriptor (face-api.js); the photo
 * itself never leaves the device. The descriptor is stored encrypted (AES-256-GCM), only
 * for patients who turned this on, and can be removed at any time. Only a verified doctor
 * can search, a few times an hour, and every search is audited for the patient to see.
 */

export const FACE_DIMENSIONS = 128
/** Euclidean distance under which two descriptors are taken as the same person (face-api's 0.6, made stricter). */
export const MATCH_DISTANCE = 0.5
/** The best match must beat the runner-up by this much, or the result is too uncertain to show. */
export const MATCH_MARGIN = 0.06

export const faceSchema = z.object({
  descriptor: z.array(z.number().finite().min(-2).max(2)).length(FACE_DIMENSIONS, 'A face descriptor has 128 numbers'),
})
type FaceInput = z.infer<typeof faceSchema>

const distance = (a: readonly number[], b: readonly number[]) => Math.sqrt(a.reduce((sum, v, i) => sum + (v - b[i]) ** 2, 0))

function userId(req: Request): string {
  if (!req.user) throw AppError.unauthorized()
  return req.user.id
}

async function patientOf(user: string) {
  const patient = await prisma.patient.findUnique({ where: { userId: user }, select: { id: true } })
  if (!patient) throw AppError.forbidden('Patient profile not found')
  return patient
}

// ---------------------------------------------------------------- patient: turn on / off

export async function enrollFace(user: string, descriptor: number[], ip?: string | null) {
  const patient = await patientOf(user)
  const enrolledAt = new Date()
  await prisma.patient.update({
    where: { id: patient.id },
    data: { faceEncrypted: encrypt(JSON.stringify(descriptor)), faceEnrolledAt: enrolledAt },
  })
  await writeAudit({ actorUserId: user, action: 'update', patientId: patient.id, resource: 'face_enrolled', ipAddress: ip ?? null })
  return { faceEnrolled: true, faceEnrolledAt: enrolledAt }
}

export async function removeFace(user: string, ip?: string | null) {
  const patient = await patientOf(user)
  await prisma.patient.update({ where: { id: patient.id }, data: { faceEncrypted: null, faceEnrolledAt: null } })
  await writeAudit({ actorUserId: user, action: 'update', patientId: patient.id, resource: 'face_removed', ipAddress: ip ?? null })
  return { faceEnrolled: false }
}

// ---------------------------------------------------------------- doctor: emergency search

/** The UHID of the one patient this face clearly matches; 404 when none, or when it is not clear. */
export async function findByFace(user: string, descriptor: number[], ip?: string | null) {
  await getActiveDoctor(user)
  const enrolled = await prisma.patient.findMany({
    where: { faceEncrypted: { not: null } },
    select: { id: true, uhid: true, faceEncrypted: true },
  })

  let best: { id: string; uhid: string; d: number } | null = null
  let second = Number.POSITIVE_INFINITY
  for (const p of enrolled) {
    let stored: unknown
    try {
      stored = JSON.parse(decrypt(p.faceEncrypted!))
    } catch {
      continue // an unreadable entry is skipped, never matched
    }
    if (!Array.isArray(stored) || stored.length !== FACE_DIMENSIONS) continue
    const d = distance(descriptor, stored as number[])
    if (!best || d < best.d) {
      second = best ? best.d : second
      best = { id: p.id, uhid: p.uhid, d }
    } else if (d < second) {
      second = d
    }
  }

  const found = best !== null && best.d <= MATCH_DISTANCE && second - best.d >= MATCH_MARGIN
  await writeAudit({
    actorUserId: user,
    action: 'emergency',
    patientId: found ? best!.id : null,
    resource: found ? 'face_search:found' : 'face_search:none',
    ipAddress: ip ?? null,
  })
  if (!found) throw AppError.notFound('No patient clearly matches this face')
  return { uhid: best!.uhid }
}

// ---------------------------------------------------------------- controllers

export const enrollFaceController = asyncHandler(async (req: Request, res: Response) =>
  sendSuccess(res, await enrollFace(userId(req), (req.body as FaceInput).descriptor, req.ip)),
)
export const removeFaceController = asyncHandler(async (req: Request, res: Response) => sendSuccess(res, await removeFace(userId(req), req.ip)))
export const faceSearchController = asyncHandler(async (req: Request, res: Response) =>
  sendSuccess(res, await findByFace(userId(req), (req.body as FaceInput).descriptor, req.ip)),
)
