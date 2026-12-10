import { Router } from 'express'
import { validate } from '../../middleware/validate.ts'
import { authenticate } from '../../middleware/auth.ts'
import { authLimiter, loginLimiter, refreshLimiter, smsCodeLimiter } from '../../middleware/rateLimit.ts'
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerPhoneSchema,
  registerSchema,
  resetPasswordSchema,
  verifyAccountPhoneSchema,
  verifyRegisterPhoneSchema,
} from './auth.schema.ts'
import {
  forgotPasswordController,
  loginController,
  logoutController,
  meController,
  refreshController,
  registerController,
  registerPhoneController,
  resetPasswordController,
  sendAccountCodeController,
  verifyAccountPhoneController,
  verifyRegisterPhoneController,
} from './auth.controller.ts'

export const authRouter = Router()

// Patient registration: 1) a code to the phone, 2) the code back for a token, 3) register.
authRouter.post('/register/phone', authLimiter, smsCodeLimiter, validate(registerPhoneSchema), registerPhoneController)
authRouter.post('/register/phone/verify', authLimiter, validate(verifyRegisterPhoneSchema), verifyRegisterPhoneController)
authRouter.post('/register', authLimiter, validate(registerSchema), registerController)
authRouter.post('/login', loginLimiter, validate(loginSchema), loginController)
authRouter.post('/refresh', refreshLimiter, validate(refreshSchema), refreshController)
authRouter.post('/logout', authenticate, logoutController)
authRouter.get('/me', authenticate, meController)

authRouter.post(
  '/forgot-password',
  authLimiter,
  validate(forgotPasswordSchema),
  forgotPasswordController,
)
authRouter.post(
  '/reset-password',
  authLimiter,
  validate(resetPasswordSchema),
  resetPasswordController,
)

// An account made before phone verification existed confirms its number.
authRouter.post('/phone/code', authenticate, authLimiter, smsCodeLimiter, sendAccountCodeController)
authRouter.post('/phone/verify', authenticate, authLimiter, validate(verifyAccountPhoneSchema), verifyAccountPhoneController)
