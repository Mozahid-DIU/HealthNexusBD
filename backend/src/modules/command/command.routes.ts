import { Router, type Request, type Response } from 'express'
import rateLimit from 'express-rate-limit'
import { authenticate } from '../../middleware/auth.ts'
import { requireRole } from '../../middleware/rbac.ts'
import { validate } from '../../middleware/validate.ts'
import { skipInTests } from '../../middleware/rateLimit.ts'
import { AppError } from '../../utils/AppError.ts'
import { sendError, sendSuccess } from '../../utils/apiResponse.ts'
import { asyncHandler } from '../../utils/asyncHandler.ts'
import { commandSchema, type CommandInput } from './command.catalog.ts'
import { runCommand } from './command.service.ts'

/** A personal budget on the shared AI quota, keyed by account. */
export const commandLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  keyGenerator: (req) => `command:${req.user?.id ?? 'anonymous'}`,
  handler: (_req, res) => sendError(res, 'You have used the command bar a lot. Please wait a few minutes, or use the menu.', 429),
})

const commandController = asyncHandler(async (req: Request, res: Response) => {
  const user = req.user
  if (!user || (user.role !== 'patient' && user.role !== 'doctor')) throw AppError.forbidden()
  sendSuccess(res, await runCommand(user.id, user.role, req.body as CommandInput))
})

/** The natural-language command bar for patients and doctors. */
export const commandRouter = Router()

commandRouter.post('/', authenticate, requireRole('patient', 'doctor'), commandLimiter, validate(commandSchema), commandController)
