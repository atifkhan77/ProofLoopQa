import { Router } from 'express';

/** Mounted at /api. Attach `authenticate` per route: router.use would guard every /api request. */
const router = Router();

export default router;
