import { Router } from 'express'
import { enrollFaceController, faceSchema, removeFaceController } from '../face/face.ts'
import { pushTokenRemoveSchema, pushTokenSchema, registerPushController, removePushController } from '../push/push.ts'
import { authenticate } from '../../middleware/auth.ts'
import { requireRole } from '../../middleware/rbac.ts'
import { validate } from '../../middleware/validate.ts'
import { authLimiter, smsCodeLimiter } from '../../middleware/rateLimit.ts'
import {
  addNidSchema,
  addNomineeSchema,
  idParamSchema,
  listQuerySchema,
  nomineeCodeSchema,
  updateProfileSchema,
} from './patient.schema.ts'
import {
  addNidController,
  addNomineeController,
  flagEmergencyController,
  listNomineesController,
  removeNomineeController,
  resendNomineeCodeController,
  verifyNomineeController,
  getAuditController,
  getLabReportFileController,
  getNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController,
  getLabReportsController,
  getProfileController,
  getRecordByIdController,
  getRecordsController,
  updateProfileController,
} from './patient.controller.ts'

export const patientRouter = Router()

// Every route requires an authenticated patient acting on their own data.
patientRouter.use(authenticate, requireRole('patient'))

patientRouter.get('/profile', getProfileController)
patientRouter.patch('/profile', validate(updateProfileSchema), updateProfileController)
// An account made without an NID can add it once (it is stored encrypted).
// Rate-limited: a "taken" answer tells whether an NID is registered.
patientRouter.post('/profile/nid', authLimiter, validate(addNidSchema), addNidController)
// v2 emergency face ID: the patient turns it on (a descriptor, never a photo) or off.
patientRouter.put('/face', authLimiter, validate(faceSchema), enrollFaceController)
patientRouter.delete('/face', removeFaceController)
patientRouter.put('/push-token', validate(pushTokenSchema), registerPushController)
patientRouter.delete('/push-token', validate(pushTokenRemoveSchema), removePushController)

// Emergency nominees (v2): each one confirms their phone with an SMS code.
patientRouter.get('/nominees', listNomineesController)
patientRouter.post('/nominees', authLimiter, smsCodeLimiter, validate(addNomineeSchema), addNomineeController)
patientRouter.post(
  '/nominees/:id/code',
  authLimiter,
  smsCodeLimiter,
  validate(idParamSchema, 'params'),
  resendNomineeCodeController,
)
patientRouter.post(
  '/nominees/:id/verify',
  authLimiter,
  validate(idParamSchema, 'params'),
  validate(nomineeCodeSchema),
  verifyNomineeController,
)
patientRouter.delete('/nominees/:id', validate(idParamSchema, 'params'), removeNomineeController)

// "This was not right": the patient flags an emergency access for the admin's review.
patientRouter.post('/emergency/:id/flag', validate(idParamSchema, 'params'), flagEmergencyController)

patientRouter.get('/records', validate(listQuerySchema, 'query'), getRecordsController)
patientRouter.get('/records/:id', validate(idParamSchema, 'params'), getRecordByIdController)

patientRouter.get('/lab-reports', validate(listQuerySchema, 'query'), getLabReportsController)
patientRouter.get(
  '/lab-reports/:id/file',
  validate(idParamSchema, 'params'),
  getLabReportFileController,
  getNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController,
)
patientRouter.get('/audit', validate(listQuerySchema, 'query'), getAuditController)

// FR-21 inbox: new lab reports and follow-up reminders.
patientRouter.get('/notifications', validate(listQuerySchema, 'query'), getNotificationsController)
patientRouter.post('/notifications/read-all', markAllNotificationsReadController)
patientRouter.post(
  '/notifications/:id/read',
  validate(idParamSchema, 'params'),
  markNotificationReadController,
)
