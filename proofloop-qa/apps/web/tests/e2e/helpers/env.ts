/** Ports of the stack under test. scripts/e2e.mjs assigns them; the defaults match `npm run dev`. */
export const API_PORT = Number(process.env.E2E_API_PORT) || 4000;
export const WEB_PORT = Number(process.env.E2E_WEB_PORT) || 5173;
export const TARGET_PORT = Number(process.env.E2E_TARGET_PORT) || 4999;

export const API_ORIGIN = `http://localhost:${API_PORT}`;
export const WEB_ORIGIN = `http://localhost:${WEB_PORT}`;
