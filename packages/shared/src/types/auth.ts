import type { AppLocale, UserRole } from './enums';

export interface PublicUserDto {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  preferredLocale?: AppLocale;
  employeeProfile?: {
    employeeCode: string;
    designation: string;
    assignedCounter: string | null;
  } | null;
  createdAt: string;
}

export interface AuthSessionDto {
  accessToken: string;
  user: PublicUserDto;
}

export interface AddressDto {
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
  createdAt: string;
  updatedAt: string;
}
