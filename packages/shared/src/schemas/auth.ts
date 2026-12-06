import { z } from 'zod';
import { SUPPORTED_LOCALES } from '../types/enums';
import { normalizeIndianPhone } from '../utils/phone';

const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .refine((val) => /[A-Za-z]/.test(val) && /\d/.test(val), {
    message: 'Password must contain at least one letter and one number',
  });

const optionalNormalizedEmail = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(255)
  .optional()
  .or(z.literal('').transform(() => undefined));

const optionalNormalizedPhone = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val === '' ? undefined : val))
  .refine((val) => val === undefined || normalizeIndianPhone(val) !== null, {
    message: 'Enter a valid 10-digit Indian mobile number',
  })
  .transform((val) => (val ? (normalizeIndianPhone(val) as string) : undefined));

export const registerCustomerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    email: optionalNormalizedEmail,
    phone: optionalNormalizedPhone,
    password: passwordRule,
    preferredLocale: z.enum(SUPPORTED_LOCALES).default('en'),
  })
  .strict()
  .refine((data) => Boolean(data.email || data.phone), {
    message: 'Provide at least an email address or a mobile number',
    path: ['email'],
  });

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3, 'Email or mobile number is required').max(255),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: passwordRule,
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must differ from current password',
    path: ['newPassword'],
  });

export const forgotPasswordSchema = z
  .object({
    identifier: z.string().trim().min(3, 'Email or mobile number is required').max(255),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    identifier: z.string().trim().min(3, 'Email or mobile number is required').max(255),
    code: z.string().trim().min(4, 'Reset code is required').max(64),
    newPassword: passwordRule,
  })
  .strict();

export const updateCustomerProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(150)
      .optional(),
    email: optionalNormalizedEmail,
    phone: optionalNormalizedPhone,
    preferredLocale: z.enum(SUPPORTED_LOCALES).optional(),
  })
  .strict();

export const addressInputSchema = z
  .object({
    label: z.string().trim().min(1, 'Label is required (e.g. Home, Work)').max(50),
    recipientName: z.string().trim().min(2, 'Recipient name is required').max(150),
    phone: z
      .string()
      .trim()
      .refine((val) => normalizeIndianPhone(val) !== null, {
        message: 'Enter a valid 10-digit Indian mobile number',
      })
      .transform((val) => normalizeIndianPhone(val) as string),
    line1: z.string().trim().min(3, 'Address line 1 is required').max(255),
    line2: z
      .string()
      .trim()
      .max(255)
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
    landmark: z
      .string()
      .trim()
      .max(150)
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
    city: z.string().trim().min(2, 'City is required').max(100),
    state: z.string().trim().min(2, 'State is required').max(100),
    postalCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter a valid 6-digit PIN code'),
    isDefault: z.boolean().optional().default(false),
  })
  .strict();

export const addressUpdateSchema = addressInputSchema.partial().strict();

export const createEmployeeSchema = z
  .object({
    fullName: z.string().trim().min(2).max(150),
    email: optionalNormalizedEmail,
    phone: optionalNormalizedPhone,
    password: passwordRule,
    role: z.enum(['BILLING_STAFF', 'ADMIN']),
    employeeCode: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/, 'Employee code must contain only letters, digits, - or _'),
    designation: z.string().trim().min(2).max(100),
    assignedCounter: z
      .string()
      .trim()
      .max(50)
      .optional()
      .transform((val) => (val === '' ? undefined : val)),
  })
  .strict()
  .refine((data) => Boolean(data.email || data.phone), {
    message: 'Provide at least an email address or a mobile number for the staff member',
    path: ['email'],
  });

export const updateEmployeeStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();
