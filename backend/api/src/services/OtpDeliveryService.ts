import { getConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../errors/AppError.js';

export interface OtpDispatchResult {
  channel: 'console' | 'sms' | 'whatsapp';
  dispatchedAt: string;
  recipientPhoneHint: string;
}

const OTP_DISPATCH_PATTERN = /(?:\b\d{4,8}\b|\b(?:otp|one[- ]time(?:\s+pass(?:word|code))?|verification\s+code|reset\s+code|passcode)\b)/i;

export class OtpDeliveryService {
  /**
   * SMS/phone OTP delivery is strictly disabled; authentication & recovery OTPs must use EmailService.
   */
  public static async dispatchOtp(_phoneE164: string, _otp: string): Promise<OtpDispatchResult> {
    throw new AppError(
      'SMS/phone OTP delivery is strictly disabled. Authentication OTPs must be sent only to the registered email via EmailService.',
      403,
      'SMS_OTP_DISABLED'
    );
  }

  /**
   * Non-OTP operational notification helper; rejects any attempt to deliver OTPs or verification codes.
   */
  public static async dispatchNotification(phoneE164: string, message: string): Promise<void> {
    if (OTP_DISPATCH_PATTERN.test(message)) {
      throw new AppError(
        'Notification channel cannot be used to deliver OTP or verification codes. Use EmailService instead.',
        403,
        'SMS_OTP_DISABLED'
      );
    }

    const config = getConfig();
    const phoneHint = phoneE164.length > 4 ? `••••••${phoneE164.slice(-4)}` : '••••';

    if (config.ALLOW_LOCAL_CONSOLE_OTP) {
      logger.info('====================================================');
      logger.info(`[SECURITY NOTIFICATION] To: ${phoneHint} | ${message}`);
      logger.info('====================================================');
      return;
    }

    logger.info(`[SECURITY NOTIFICATION LOG] To: ${phoneHint} | ${message}`);
  }
}

