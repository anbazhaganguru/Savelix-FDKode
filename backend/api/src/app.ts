import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { getConfig } from './config/env.js';
import { parseAllowedOrigins, buildCorsOptions } from './config/cors.js';
import { errorHandler } from './middleware/errorHandler.js';
import { NotFoundError } from './errors/AppError.js';
import { publicRouter } from './routes/publicRoutes.js';
import { authRouter } from './routes/authRoutes.js';
import { crmRouter } from './routes/crmRoutes.js';
import { monitoringRouter } from './routes/monitoringRoutes.js';

export function createApp(): Express {
  const app = express();
  const config = getConfig();

  // Reverse Proxy & IP Resolution (Prevents header spoofing while extracting trusted proxy IPs)
  if (config.TRUST_PROXY === 'false' || config.TRUST_PROXY === false) {
    app.set('trust proxy', false);
  } else if (!isNaN(Number(config.TRUST_PROXY)) && Number(config.TRUST_PROXY) >= 0) {
    app.set('trust proxy', Number(config.TRUST_PROXY));
  } else if (config.TRUST_PROXY === 'true' || config.TRUST_PROXY === true) {
    // Avoid blindly setting trust proxy to boolean true (which trusts all upstream hops and enables client IP spoofing).
    // Safely configure 1 hop matching the documented single Nginx reverse-proxy deployment topology.
    app.set('trust proxy', 1);
  } else if (typeof config.TRUST_PROXY === 'string' && config.TRUST_PROXY.trim()) {
    app.set('trust proxy', config.TRUST_PROXY.trim());
  } else {
    // Default safe fallback: trust loopback proxies (Nginx on localhost or in-memory test runners)
    app.set('trust proxy', 'loopback');
  }

  // Parse & Validate CORS Origins (Fail fast on startup if wildcard '*' is detected)
  const allowedOrigins = parseAllowedOrigins(config.CORS_ALLOWED_ORIGINS);
  if (config.NODE_ENV === 'production' && allowedOrigins.length === 0) {
    throw new Error('FATAL SECURITY VIOLATION: CORS_ALLOWED_ORIGINS cannot be empty in production.');
  }

  // CSRF Defense-in-Depth (Fail fast in production if CSRF_SECRET is missing or insecure)
  if (config.NODE_ENV === 'production') {
    if (!config.CSRF_SECRET || config.CSRF_SECRET.trim().length < 32 || config.CSRF_SECRET.includes('development')) {
      throw new Error('FATAL SECURITY VIOLATION: Production requires a secure, high-entropy CSRF_SECRET of at least 32 characters.');
    }
  }

  // Security Headers
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'", ...allowedOrigins],
          frameAncestors: ["'none'"]
        }
      },
      crossOriginEmbedderPolicy: false
    })
  );

  // CORS Configuration (Strict explicit allowlist, credentials enabled, preflight maxAge 24h)
  app.use(cors(buildCorsOptions(allowedOrigins)));

  // Cookie Parser & Body Parsers
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  // Routes
  app.use('/api/v1/public', publicRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/crm', crmRouter);
  app.use('/api/v1/monitoring', monitoringRouter);

  // 404 Handler
  app.use((req, _res, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  });

  // Centralized Error Handling
  app.use(errorHandler);

  return app;
}

