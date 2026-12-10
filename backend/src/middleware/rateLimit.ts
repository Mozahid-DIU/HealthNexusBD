import rateLimit from 'express-rate-limit'
import { env } from '../config/env.ts'
import { sendError } from '../utils/apiResponse.ts'

// The test suite fires many requests from one IP; limits are not under test there.
// Both flags are required, so a deploy misconfigured with NODE_ENV=test keeps its limits.
export const skipInTests = () => env.NODE_ENV === 'test' && process.env.VITEST === 'true'

/** Stricter limiter for sensitive auth/OTP endpoints. */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 requests per window per IP
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) =>
    sendError(res, 'Too many attempts. Please try again in a few minutes.', 429),
})

/**
 * Sign-in counts only FAILED attempts: guessing passwords is still capped at 20 per
 * 15 minutes per IP, but people who sign in correctly (a clinic, or a demo switching
 * between accounts on one network) are never locked out.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) =>
    sendError(res, 'Too many attempts. Please try again in a few minutes.', 429),
})

/**
 * Each request to these endpoints texts a code (money, and a message on someone's
 * phone), so they get a tighter per-IP budget on top of the per-number limits.
 */
export const smsCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many codes requested. Please try again in a few minutes.', 429),
})

/**
 * Token refresh gets its own, more generous budget. Every signed-in user refreshes about
 * once per access-token lifetime, and a whole clinic can share one public IP — counting
 * refreshes against the login/OTP limit would sign everyone out at once.
 */
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many requests. Please slow down.', 429),
})

/**
 * Patient look-ups (doctor and lab search) reveal who is registered, so they get a
 * tighter budget than the general API: enough for a busy counter, too little to
 * walk through UHIDs.
 */
export const searchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many searches. Please wait a few minutes.', 429),
})

/**
 * The prescription parser calls our model server and Gemini (both limited, Gemini metered):
 * plenty for a doctor writing prescriptions, too little to use it as a free parsing API.
 */
export const rxParseLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many requests. Please wait a few minutes.', 429),
})

/**
 * "Ask the chart" reads a whole record and calls Gemini twice per question: enough for a
 * doctor working through a chart, not for scripted scraping of one.
 */
export const chartAskLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  // Per doctor, not per IP: doctors behind one hospital network do not share the limit.
  keyGenerator: (req) => `chart-ask:${req.user?.id ?? 'anonymous'}`,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many questions. Please wait a few minutes.', 429),
})

/** Emergency face search: a few per hour per doctor, so faces cannot be used to look people up at will. */
export const faceSearchLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `face-search:${req.user?.id ?? 'anonymous'}`,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many face searches. Please wait before trying again.', 429),
})

/** General limiter for the rest of the API. */
export const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  handler: (_req, res) => sendError(res, 'Too many requests. Please slow down.', 429),
})
