import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../errors/AppError.js';
import { logger } from '../utils/logger.js';

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  const timestamp = new Date().toISOString();
  const requestId = (req.headers['x-request-id'] as string) || `req_${Date.now().toString(36)}`;

  // Handle known operational AppError
  if (err instanceof AppError) {
    logger.warn(`Operational error: ${err.message}`, {
      code: err.code,
      statusCode: err.statusCode,
      requestId,
      path: req.originalUrl
    });

    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
        timestamp,
        request_id: requestId
      }
    });
    return;
  }

  // Handle Zod Schema Validation Errors
  if (err instanceof ZodError) {
    const formattedDetails = err.issues.map(issue => ({
      field: issue.path.join('.'),
      message: issue.message
    }));

    logger.warn('Request validation failed', {
      details: formattedDetails,
      requestId,
      path: req.originalUrl
    });

    res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_FAILED',
        message: 'The request payload failed schema validation.',
        details: formattedDetails,
        timestamp,
        request_id: requestId
      }
    });
    return;
  }

  // Handle Body-Parser Payload Too Large & HTTP Syntax Errors
  if (err && typeof err === 'object' && ('status' in err || 'statusCode' in err)) {
    const httpError = err as { status?: number; statusCode?: number; message?: string; type?: string };
    const statusCode = httpError.status || httpError.statusCode || 400;
    const isPayloadTooLarge = statusCode === 413 || httpError.type === 'entity.too.large';

    logger.warn(`Parser error: ${httpError.message}`, {
      statusCode,
      requestId,
      path: req.originalUrl
    });

    res.status(statusCode).json({
      success: false,
      error: {
        code: isPayloadTooLarge ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
        message: isPayloadTooLarge
          ? 'Request payload exceeds maximum permitted size.'
          : (httpError.message || 'Invalid request syntax.'),
        timestamp,
        request_id: requestId
      }
    });
    return;
  }

  // Handle unexpected internal server errors (500)
  logger.error('Unhandled internal server error', err, {
    requestId,
    method: req.method,
    path: req.originalUrl
  });

  // Never leak internal database errors or stack traces to clients (SEC-LOG-01)
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred. Please contact clinic support with your request ID.',
      timestamp,
      request_id: requestId
    }
  });
}

