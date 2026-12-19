import type { Request, Response } from 'express';
import { createApp } from '../server.ts';

// Reuse one initialized Express app for warm invocations. Durable reminder
// scheduling is intentionally not started inside a serverless function.
const appPromise = createApp({
  startScheduler: false,
  serveFrontend: false,
});

export default async function handler(req: Request, res: Response): Promise<void> {
  const app = await appPromise;
  app(req, res);
}
