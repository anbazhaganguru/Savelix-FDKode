import { Router } from 'express';
import { getPool } from '../db/pool.js';
import { logger } from '../utils/logger.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  let dbStatus = 'disconnected';
  let isHealthy = false;

  try {
    const pool = getPool();
    const result = await pool.query('SELECT 1 as healthy');
    if (result.rows.length > 0 && result.rows[0].healthy === 1) {
      dbStatus = 'connected';
      isHealthy = true;
    }
  } catch (error) {
    logger.warn('Health check database probe failed', { error });
  }

  const responseBody = {
    status: isHealthy ? 'pass' : 'fail',
    version: '1.0.0',
    database: dbStatus,
    timestamp: new Date().toISOString()
  };

  res.status(isHealthy ? 200 : 503).json(responseBody);
});

