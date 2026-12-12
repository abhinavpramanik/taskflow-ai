import type { IncomingMessage, ServerResponse } from 'http';
import { handleSheetsStatus } from '../_lib/sheetsHandlers.mjs';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return handleSheetsStatus(req, res);
}
