import { Prisma } from '@prisma/client';
import type { AddressDto, AppLocale } from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertValidUuid(id: string, label = 'Resource ID'): void {
  if (!UUID_REGEX.test(id)) {
    throw new AppError(400, 'INVALID_ID', `${label} must be a valid UUID`);
  }
}

function toAddressDto(addr: {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postalCode: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}): AddressDto {
  return {
    id: addr.id,
    label: addr.label,
    recipientName: addr.recipientName,
    phone: addr.phone,
    line1: addr.line1,
    line2: addr.line2,
    landmark: addr.landmark,
    city: addr.city,
    state: addr.state,
    postalCode: addr.postalCode,
    isDefault: addr.isDefault,
    createdAt: addr.createdAt.toISOString(),
    updatedAt: addr.updatedAt.toISOString(),
  };
}

export class CustomerService {
  public async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
        customerProfile: {
          select: {
            preferredLocale: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Customer profile not found');
    }

    return {
      id: user.id,
      email: user.email,
      phone: user.phone,
      fullName: user.fullName,
      role: user.role,
      isActive: user.isActive,
      preferredLocale: user.customerProfile?.preferredLocale ?? 'en',
      createdAt: user.createdAt.toISOString(),
    };
  }

  public async updateProfile(
    userId: string,
    input: {
      fullName?: string;
      email?: string;
      phone?: string;
      preferredLocale?: AppLocale;
    },
  ) {
    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true },
    });

    if (!existing) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Customer not found');
    }

    if (input.email && input.email !== existing.email) {
      const dupEmail = await prisma.user.findFirst({
        where: { email: input.email, id: { not: userId } },
        select: { id: true },
      });
      if (dupEmail) {
        throw new AppError(409, 'EMAIL_IN_USE', 'This email address is already registered');
      }
    }

    if (input.phone && input.phone !== existing.phone) {
      const dupPhone = await prisma.user.findFirst({
        where: { phone: input.phone, id: { not: userId } },
        select: { id: true },
      });
      if (dupPhone) {
        throw new AppError(409, 'PHONE_IN_USE', 'This mobile number is already registered');
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.preferredLocale !== undefined
          ? {
              customerProfile: {
                upsert: {
                  create: { preferredLocale: input.preferredLocale },
                  update: { preferredLocale: input.preferredLocale },
                },
              },
            }
          : {}),
      },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
        customerProfile: {
          select: {
            preferredLocale: true,
          },
        },
      },
    });

    return {
      id: updated.id,
      email: updated.email,
      phone: updated.phone,
      fullName: updated.fullName,
      role: updated.role,
      isActive: updated.isActive,
      preferredLocale: updated.customerProfile?.preferredLocale ?? 'en',
      createdAt: updated.createdAt.toISOString(),
    };
  }

  public async listAddresses(userId: string): Promise<AddressDto[]> {
    const rows = await prisma.address.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return rows.map(toAddressDto);
  }

  public async createAddress(
    userId: string,
    input: {
      label: string;
      recipientName: string;
      phone: string;
      line1: string;
      line2?: string;
      landmark?: string;
      city: string;
      state: string;
      postalCode: string;
      isDefault: boolean;
    },
  ): Promise<AddressDto> {
    const created = await prisma.$transaction(async (tx) => {
      const existingCount = await tx.address.count({ where: { userId } });
      const shouldBeDefault = existingCount === 0 || input.isDefault;

      if (shouldBeDefault && existingCount > 0) {
        await tx.address.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.address.create({
        data: {
          userId,
          label: input.label,
          recipientName: input.recipientName,
          phone: input.phone,
          line1: input.line1,
          line2: input.line2 ?? null,
          landmark: input.landmark ?? null,
          city: input.city,
          state: input.state,
          postalCode: input.postalCode,
          isDefault: shouldBeDefault,
        },
      });
    });

    return toAddressDto(created);
  }

  public async updateAddress(
    userId: string,
    addressId: string,
    input: Prisma.AddressUpdateInput & { isDefault?: boolean },
  ): Promise<AddressDto> {
    assertValidUuid(addressId, 'Address ID');

    const updated = await prisma.$transaction(async (tx) => {
      const target = await tx.address.findFirst({
        where: { id: addressId, userId },
      });

      if (!target) {
        throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Saved address not found');
      }

      if (input.isDefault === true) {
        await tx.address.updateMany({
          where: { userId, id: { not: addressId }, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.address.update({
        where: { id: addressId },
        data: {
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.recipientName !== undefined ? { recipientName: input.recipientName } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          ...(input.line1 !== undefined ? { line1: input.line1 } : {}),
          ...(input.line2 !== undefined ? { line2: input.line2 } : {}),
          ...(input.landmark !== undefined ? { landmark: input.landmark } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.state !== undefined ? { state: input.state } : {}),
          ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        },
      });
    });

    return toAddressDto(updated);
  }

  public async setDefaultAddress(userId: string, addressId: string): Promise<AddressDto> {
    assertValidUuid(addressId, 'Address ID');

    const updated = await prisma.$transaction(async (tx) => {
      const target = await tx.address.findFirst({
        where: { id: addressId, userId },
      });

      if (!target) {
        throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Saved address not found');
      }

      await tx.address.updateMany({
        where: { userId, id: { not: addressId }, isDefault: true },
        data: { isDefault: false },
      });

      return tx.address.update({
        where: { id: addressId },
        data: { isDefault: true },
      });
    });

    return toAddressDto(updated);
  }

  public async deleteAddress(userId: string, addressId: string): Promise<void> {
    assertValidUuid(addressId, 'Address ID');

    await prisma.$transaction(async (tx) => {
      const target = await tx.address.findFirst({
        where: { id: addressId, userId },
      });

      if (!target) {
        throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Saved address not found');
      }

      await tx.address.delete({ where: { id: addressId } });

      if (target.isDefault) {
        const nextAddress = await tx.address.findFirst({
          where: { userId },
          orderBy: { updatedAt: 'desc' },
        });
        if (nextAddress) {
          await tx.address.update({
            where: { id: nextAddress.id },
            data: { isDefault: true },
          });
        }
      }
    });
  }
}
