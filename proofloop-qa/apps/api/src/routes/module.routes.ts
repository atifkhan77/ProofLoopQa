import { Router } from 'express';
import { getModuleById, patchModule, removeModule } from '../controllers/module.controller';
import { createRequirement, getRequirements } from '../controllers/requirement.controller';
import { authenticate, requireRole } from '../middlewares/auth.middleware';

const router = Router();

router.use(authenticate);

const writers = requireRole(['ADMIN', 'QA_LEAD', 'QA_ENGINEER']);

// Mounted at /api/modules
router.get('/:moduleId', getModuleById);
router.patch('/:moduleId', writers, patchModule);
router.delete('/:moduleId', requireRole(['ADMIN', 'QA_LEAD']), removeModule);

router.get('/:moduleId/requirements', getRequirements);
router.post('/:moduleId/requirements', writers, createRequirement);

export default router;
