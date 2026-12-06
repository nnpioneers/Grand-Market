import { OtpPurpose } from '@prisma/client';
import { AppError } from '../../utils/app-error';

export interface OtpDeliveryRequest {
  target: string;
  channel: 'email' | 'phone';
  purpose: OtpPurpose;
  code: string;
}

export interface OtpProvider {
  readonly providerName: string;
  isEnabled(): boolean;
  sendOtp(request: OtpDeliveryRequest): Promise<void>;
}

/**
 * Default production-safe OTP provider when OTP_PROVIDER=disabled.
 * Refuses to simulate or bypass OTP delivery.
 */
export class DisabledOtpProvider implements OtpProvider {
  public readonly providerName = 'disabled';

  public isEnabled(): boolean {
    return false;
  }

  public async sendOtp(_request: OtpDeliveryRequest): Promise<void> {
    void _request;
    throw new AppError(
      503,
      'OTP_PROVIDER_NOT_CONFIGURED',
      'OTP and automated password-reset delivery is disabled until a real SMS or email provider is configured.',
    );
  }
}
