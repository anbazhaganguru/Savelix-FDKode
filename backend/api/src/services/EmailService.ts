import net from 'node:net';
import tls from 'node:tls';
import { getConfig } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../errors/AppError.js';

export interface EmailDispatchResult {
  channel: 'smtp' | 'console';
  dispatchedAt: string;
  recipientEmailHint: string;
}

export function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '••••@••••';
  const [local, domain] = email.split('@');
  if (local.length <= 2) {
    return `${local.charAt(0)}•••@${domain}`;
  }
  return `${local.slice(0, 3)}•••@${domain}`;
}

export function normalizeSmtpBody(content: string): string {
  // RFC 5321 §2.3.8 / §4.5.2: normalize line endings to CRLF and dot-stuff leading periods
  return content
    .replace(/\r?\n/g, '\r\n')
    .replace(/(^|\r\n)\./g, '$1..');
}

/**
 * Standard RFC 5321 SMTP Client using Node.js standard net and tls libraries.
 * Zero external dependencies. Supports STARTTLS (port 587) and SSL/TLS (port 465).
 */
export async function sendSmtpMail(options: {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  const { host, port, secure, user, pass, from, to, subject, text, html } = options;

  return new Promise<void>((resolve, reject) => {
    let socket: net.Socket;
    let buffer = '';
    let step = 0;
    let isUpgradedToTls = false;
    let settled = false;

    const timeoutMs = 25000;
    const timer = setTimeout(() => {
      fail(new AppError(`SMTP connection to ${host}:${port} timed out after ${timeoutMs}ms.`, 504, 'SMTP_TIMEOUT'));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      if (socket) {
        socket.removeAllListeners?.('data');
        socket.removeAllListeners?.('error');
        socket.removeAllListeners?.('close');
        socket.on?.('error', () => {});
        socket.end?.();
        socket.destroy?.();
      }
    }

    function fail(err: unknown) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    }

    function succeed() {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }

    function send(cmd: string) {
      if (socket && socket.writable) {
        socket.write(cmd + '\r\n');
      }
    }

    function handleResponse(response: string) {
      if (settled) return;
      const code = parseInt(response.slice(0, 3), 10);
      const isMultiLine = response.length >= 4 && response.charAt(3) === '-';
      if (isMultiLine) {
        return; // wait for final line
      }

      if (code >= 400) {
        fail(new AppError(`SMTP Error (${code}): ${response.trim()}`, 502, 'SMTP_SERVER_ERROR'));
        return;
      }

      try {
        switch (step) {
          case 0: // Server greeting (220)
            if (code === 220) {
              step = 1;
              send(`EHLO savelixclinic.com`);
            }
            break;

          case 1: // EHLO response (250)
            if (code === 250) {
              if (!secure && !isUpgradedToTls && (port === 587 || port === 25)) {
                // Issue STARTTLS
                step = 2;
                send('STARTTLS');
              } else if (user && pass) {
                step = 4; // Start AUTH
                send('AUTH LOGIN');
              } else {
                step = 7; // Skip auth
                send(`MAIL FROM:<${from}>`);
              }
            }
            break;

          case 2: // STARTTLS response (220)
            if (code === 220) {
              step = 3;
              const rawSocket = socket;
              // Detach plain-socket data/close listeners before TLS takes ownership;
              // keep an error forwarder so underlying socket errors never go unhandled.
              rawSocket.removeAllListeners?.('data');
              rawSocket.removeAllListeners?.('error');
              rawSocket.removeAllListeners?.('close');
              rawSocket.on?.('error', (err: Error) => {
                fail(new AppError(`SMTP Socket error: ${err.message}`, 502, 'SMTP_NETWORK_ERROR'));
              });

              const secureSocket = tls.connect({
                socket: rawSocket,
                host,
                servername: host,
                rejectUnauthorized: true
              }, () => {
                isUpgradedToTls = true;
                socket = secureSocket;
                send(`EHLO savelixclinic.com`);
              });
              socket = secureSocket;
              attachListeners(secureSocket, 'SMTP_TLS_ERROR');
            }
            break;

          case 3: // EHLO after TLS (250)
            if (code === 250) {
              if (user && pass) {
                step = 4;
                send('AUTH LOGIN');
              } else {
                step = 7;
                send(`MAIL FROM:<${from}>`);
              }
            }
            break;

          case 4: // AUTH LOGIN prompt for Username (334)
            if (code === 334) {
              step = 5;
              send(Buffer.from(user || '').toString('base64'));
            }
            break;

          case 5: // AUTH LOGIN prompt for Password (334)
            if (code === 334) {
              step = 6;
              send(Buffer.from(pass || '').toString('base64'));
            }
            break;

          case 6: // Authentication successful (235)
            if (code === 235) {
              step = 7;
              send(`MAIL FROM:<${from}>`);
            }
            break;

          case 7: // MAIL FROM ok (250)
            if (code === 250) {
              step = 8;
              send(`RCPT TO:<${to}>`);
            }
            break;

          case 8: // RCPT TO ok (250)
            if (code === 250) {
              step = 9;
              send('DATA');
            }
            break;

          case 9: // DATA prompt (354)
            if (code === 354) {
              step = 10;
              const boundary = `----=_Part_${Date.now()}`;
              const messageDate = new Date().toUTCString();
              const messageId = `<${Date.now()}@savelixclinic.com>`;

              let message = `Date: ${messageDate}\r\n`;
              message += `From: SAVELIX Clinic Platform <${from}>\r\n`;
              message += `To: <${to}>\r\n`;
              message += `Subject: ${subject}\r\n`;
              message += `Message-ID: ${messageId}\r\n`;
              message += `MIME-Version: 1.0\r\n`;

              if (html) {
                message += `Content-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n`;
                message += `--${boundary}\r\n`;
                message += `Content-Type: text/plain; charset=UTF-8\r\n\r\n`;
                message += `${normalizeSmtpBody(text)}\r\n\r\n`;
                message += `--${boundary}\r\n`;
                message += `Content-Type: text/html; charset=UTF-8\r\n\r\n`;
                message += `${normalizeSmtpBody(html)}\r\n\r\n`;
                message += `--${boundary}--\r\n.`;
              } else {
                message += `Content-Type: text/plain; charset=UTF-8\r\n\r\n`;
                message += `${normalizeSmtpBody(text)}\r\n.`;
              }

              send(message);
            }
            break;

          case 10: // DATA accepted (250)
            if (code === 250) {
              step = 11;
              send('QUIT');
              succeed();
            }
            break;
        }
      } catch (err: unknown) {
        fail(err);
      }
    }

    function attachListeners(s: net.Socket, errorCode: string = 'SMTP_NETWORK_ERROR') {
      s.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split('\r\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (line.trim()) {
            handleResponse(line);
          }
        }
      });

      s.on('error', (err) => {
        const message =
          errorCode === 'SMTP_TLS_ERROR'
            ? `TLS handshake failed with ${host}: ${err.message}`
            : `SMTP Socket error: ${err.message}`;
        fail(new AppError(message, 502, errorCode));
      });

      s.on('close', () => {
        if (!settled) {
          fail(new AppError('SMTP connection closed unexpectedly before message delivery completed.', 502, 'SMTP_NETWORK_ERROR'));
          return;
        }
        clearTimeout(timer);
      });
    }

    if (secure) {
      socket = tls.connect({
        host,
        port,
        servername: host,
        rejectUnauthorized: true
      });
      attachListeners(socket, 'SMTP_TLS_ERROR');
    } else {
      socket = net.connect({ host, port });
      attachListeners(socket, 'SMTP_CONNECTION_REFUSED');
    }
  });
}

export class EmailService {
  private static async dispatchOtpEmail(options: {
    recipientEmail: string;
    code: string;
    subject: string;
    textHeading: string;
    htmlIntro: string;
    logLabel: string;
  }): Promise<EmailDispatchResult> {
    const { recipientEmail, code, subject, textHeading, htmlIntro, logLabel } = options;
    const config = getConfig();
    const emailHint = maskEmail(recipientEmail);

    const isSmtpConfigured = Boolean(
      config.SMTP_HOST &&
      config.SMTP_USER &&
      config.SMTP_PASSWORD &&
      config.SMTP_FROM_EMAIL
    );

    // If SMTP is properly configured, send real email via SMTP (never fall back to SMS or console)
    if (isSmtpConfigured) {
      const text = [
        textHeading,
        '',
        `Your verification code is: ${code}`,
        '',
        'This verification code is strictly confidential, single-use, and valid for 5 minutes.',
        'If you did not initiate this request, please contact the SAVELIX clinic system administrator immediately.',
        '',
        'SAVELIX Psychiatric & Rehabilitation Clinic',
        'Secure Identity & Access Management'
      ].join('\n');

      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="text-align: center; margin-bottom: 24px;">
            <div style="display: inline-block; width: 48px; height: 48px; line-height: 48px; border-radius: 12px; background-color: #4A154B; color: #ffffff; font-size: 22px; font-weight: bold;">S</div>
            <h2 style="color: #4A154B; margin: 12px 0 4px 0; font-size: 20px;">SAVELIX CLINIC CRM</h2>
            <p style="color: #64748b; margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Admin Security Verification</p>
          </div>
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 20px;">
            <p style="color: #475569; font-size: 13px; margin: 0 0 12px 0;">${htmlIntro}</p>
            <div style="font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1e293b; padding: 12px; background-color: #ffffff; border: 1px solid #cbd5e1; border-radius: 6px; display: inline-block;">${code}</div>
            <p style="color: #94a3b8; font-size: 11px; margin: 12px 0 0 0;">Valid for 5 minutes • Single-use only</p>
          </div>
          <p style="color: #64748b; font-size: 12px; line-height: 1.6; margin: 0 0 16px 0;">
            This email was sent to your authorized administrator address. If you did not initiate this request, your account credentials may be compromised. Please notify the security team immediately.
          </p>
          <div style="border-top: 1px solid #f1f5f9; padding-top: 16px; text-align: center; color: #94a3b8; font-size: 11px;">
            SAVELIX Psychiatric Clinic & Rehabilitation Platform • Authoritative Identity Service
          </div>
        </div>
      `;

      try {
        await sendSmtpMail({
          host: config.SMTP_HOST!,
          port: config.SMTP_PORT,
          secure: config.SMTP_SECURE,
          user: config.SMTP_USER,
          pass: config.SMTP_PASSWORD,
          from: config.SMTP_FROM_EMAIL!,
          to: recipientEmail,
          subject,
          text,
          html
        });

        logger.info(`${logLabel} dispatched via SMTP to ${emailHint}`);

        return {
          channel: 'smtp',
          dispatchedAt: new Date().toISOString(),
          recipientEmailHint: emailHint
        };
      } catch (err: unknown) {
        const errorCode = err instanceof AppError ? err.code : 'UNKNOWN_SMTP_ERROR';
        const errorMsg = err instanceof Error ? err.message : String(err);
        logger.error(`Failed to dispatch SMTP email to ${emailHint}: [${errorCode}] ${errorMsg}`);
        throw new AppError(
          'Unable to deliver verification email at this time. Please try again later.',
          502,
          'EMAIL_DISPATCH_FAILED'
        );
      }
    }

    // Local / Test Environment Console Delivery (when SMTP is unconfigured in development/test)
    if (config.ALLOW_LOCAL_CONSOLE_OTP) {
      if (config.NODE_ENV === 'production') {
        throw new AppError('FATAL: Console email code delivery is strictly prohibited in production.', 500, 'SECURITY_VIOLATION');
      }

      logger.info('========================================================================');
      logger.info(`[LOCAL CONSOLE EMAIL CODE DELIVERY - ${logLabel}]`);
      logger.info(`To: ${emailHint} | Expires in 5 min`);
      logger.info('========================================================================');

      return {
        channel: 'console',
        dispatchedAt: new Date().toISOString(),
        recipientEmailHint: emailHint
      };
    }

    // When ALLOW_LOCAL_CONSOLE_OTP is false and SMTP is unconfigured:
    logger.error(`SMTP configuration missing when attempting ${logLabel} dispatch to ${emailHint}.`);
    throw new AppError(
      'Email delivery service is not configured. Please contact the system administrator.',
      500,
      'SMTP_CONFIG_MISSING'
    );
  }

  /**
   * Dispatches a 6-digit password reset verification code via email.
   */
  public static async sendPasswordResetCode(recipientEmail: string, code: string): Promise<EmailDispatchResult> {
    return EmailService.dispatchOtpEmail({
      recipientEmail,
      code,
      subject: 'SAVELIX CRM — Password Reset Verification Code',
      textHeading: 'SAVELIX HEALTHCARE CRM — PASSWORD RESET REQUEST',
      htmlIntro: 'Use the following single-use verification code to complete your password reset:',
      logLabel: 'Password reset verification code'
    });
  }

  /**
   * Dispatches a 6-digit change-password verification code via email.
   */
  public static async sendChangePasswordCode(recipientEmail: string, code: string): Promise<EmailDispatchResult> {
    return EmailService.dispatchOtpEmail({
      recipientEmail,
      code,
      subject: 'SAVELIX CRM — Password Change Verification Code',
      textHeading: 'SAVELIX HEALTHCARE CRM — PASSWORD CHANGE REQUEST',
      htmlIntro: 'Use the following single-use verification code to authorize your password change:',
      logLabel: 'Password change verification code'
    });
  }

  /**
   * Dispatches a 6-digit login verification code via email.
   */
  public static async sendLoginOtpCode(recipientEmail: string, code: string): Promise<EmailDispatchResult> {
    return EmailService.dispatchOtpEmail({
      recipientEmail,
      code,
      subject: 'SAVELIX CRM — Login Verification Code',
      textHeading: 'SAVELIX HEALTHCARE CRM — LOGIN VERIFICATION REQUEST',
      htmlIntro: 'Use the following single-use verification code to complete your sign-in:',
      logLabel: 'Login verification code'
    });
  }

  /**
   * Sends confirmation notification upon successful password reset or password change.
   */
  public static async sendPasswordResetConfirmation(recipientEmail: string): Promise<void> {
    const config = getConfig();
    const emailHint = maskEmail(recipientEmail);

    const isSmtpConfigured = Boolean(
      config.SMTP_HOST &&
      config.SMTP_USER &&
      config.SMTP_PASSWORD &&
      config.SMTP_FROM_EMAIL
    );

    if (isSmtpConfigured) {
      try {
        await sendSmtpMail({
          host: config.SMTP_HOST!,
          port: config.SMTP_PORT,
          secure: config.SMTP_SECURE,
          user: config.SMTP_USER,
          pass: config.SMTP_PASSWORD,
          from: config.SMTP_FROM_EMAIL!,
          to: recipientEmail,
          subject: 'SAVELIX CRM — Password Changed Successfully',
          text: 'Your SAVELIX CRM account password was updated successfully. All other active sessions have been revoked.'
        });
      } catch (err) {
        logger.warn(`Failed to send password change confirmation email: ${err}`);
      }
      return;
    }

    logger.info(`[SECURITY NOTIFICATION] Password changed for ${emailHint}. Sessions invalidated.`);
  }
}
