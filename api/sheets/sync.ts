import type { IncomingMessage, ServerResponse } from 'http';
import { handleSheetsSync } from '../_lib/sheetsHandlers.mjs';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return handleSheetsSync(req, res);
}
