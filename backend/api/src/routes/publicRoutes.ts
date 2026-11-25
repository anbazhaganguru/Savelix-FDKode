import { Router } from 'express';
import { PublicLeadController } from '../controllers/PublicLeadController.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';
import { healthRouter } from './healthRoutes.js';
import { getConfig, getPublicLeadRateLimitMax } from '../config/env.js';

export const publicRouter = Router();

// Health check endpoint at /api/v1/public/health
publicRouter.use(healthRouter);

// Strict sliding-window IP rate limiter with environment awareness and failed-request forgiveness
export const publicLeadLimiter = createRateLimiter({
  windowMs: () => getConfig().RATE_LIMIT_WINDOW_MS,
  max: () => getPublicLeadRateLimitMax(getConfig()),
  skipFailedRequests: true,
  message: 'Too many consultation inquiries submitted from this IP address. Please try again in an hour.'
});

// Public lead submission endpoint at /api/v1/public/leads
publicRouter.post('/leads', publicLeadLimiter, PublicLeadController.submitLead);

