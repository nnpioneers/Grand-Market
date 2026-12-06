import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { authenticate, requireRole } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/app-error';
import { asyncHandler } from '../../utils/async-handler';

export function createPosRouter(): Router {
  const router = Router();

  router.use(authenticate(), requireRole(UserRole.BILLING_STAFF, UserRole.ADMIN));

  router.get(
    '/session',
    asyncHandler(async (req, res) => {
      const staff = await prisma.user.findUnique({
        where: { id: req.user!.id },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          employeeProfile: {
            select: {
              employeeCode: true,
              designation: true,
              assignedCounter: true,
            },
          },
        },
      });

      if (!staff) {
        throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff record not found');
      }

      res.status(200).json({
        success: true,
        data: { staff },
      });
    }),
  );

  return router;
}
