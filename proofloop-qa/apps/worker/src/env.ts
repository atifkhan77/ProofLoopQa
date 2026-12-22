import path from 'node:path';
import dotenv from 'dotenv';

// Imported first by index.ts: the Prisma client and the sandbox settings read process.env on load.
// src/ and dist/ are both three levels below the repo root.
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
