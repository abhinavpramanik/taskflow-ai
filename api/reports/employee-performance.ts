import type { IncomingMessage, ServerResponse } from 'http';
import { handleAnalyzeEmployeePerformance } from '../_lib/aiHandlers.mjs';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return handleAnalyzeEmployeePerformance(req, res);
}
