import net from 'node:net';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { normalizeSmtpBody, sendSmtpMail, EmailService } from '../../src/services/EmailService.js';
import { AppError } from '../../src/errors/AppError.js';
import * as envModule from '../../src/config/env.js';
import { logger } from '../../src/utils/logger.js';

interface MockSmtpSession {
  port: number;
  receivedCommands: string[];
  receivedBody: string;
  close: () => Promise<void>;
}

async function startMockSmtpServer(options?: {
  rejectAtStep?: 'MAIL_FROM' | 'DATA' | 'DROP_BEFORE_DATA_OK';
}): Promise<MockSmtpSession> {
  const receivedCommands: string[] = [];
  let receivedBody = '';

  const activeSockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    activeSockets.add(socket);
    socket.on('close', () => activeSockets.delete(socket));
    socket.on('error', () => {
      // Ignore client-initiated reset/close after QUIT
    });
    let readingData = false;
    let buffer = '';

    socket.write('220 localhost ESMTP MockSMTP\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      if (!readingData) {
        while (!readingData && buffer.includes('\r\n')) {
          const idx = buffer.indexOf('\r\n');
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          receivedCommands.push(line);

          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO')) {
            socket.write('250-localhost Hello\r\n250 AUTH LOGIN\r\n');
          } else if (upper === 'AUTH LOGIN') {
            socket.write('334 VXNlcm5hbWU6\r\n');
          } else if (receivedCommands.length >= 2 && receivedCommands[receivedCommands.length - 2].toUpperCase() === 'AUTH LOGIN') {
            socket.write('334 UGFzc3dvcmQ6\r\n');
          } else if (receivedCommands.length >= 3 && receivedCommands[receivedCommands.length - 3].toUpperCase() === 'AUTH LOGIN') {
            socket.write('235 2.7.0 Authentication successful\r\n');
          } else if (upper.startsWith('MAIL FROM:')) {
            if (options?.rejectAtStep === 'MAIL_FROM') {
              socket.write('550 5.1.0 Sender rejected\r\n');
            } else {
              socket.write('250 2.1.0 OK\r\n');
            }
          } else if (upper.startsWith('RCPT TO:')) {
            socket.write('250 2.1.5 OK\r\n');
          } else if (upper === 'DATA') {
            if (options?.rejectAtStep === 'DATA') {
              socket.write('554 5.5.1 DATA rejected\r\n');
            } else {
              readingData = true;
              socket.write('354 Start mail input; end with <CRLF>.<CRLF>\r\n');
              break;
            }
          } else if (upper === 'QUIT') {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
          } else {
            socket.write('250 OK\r\n');
          }
        }
      }

      if (readingData && buffer.length > 0) {
        receivedBody += buffer;
        buffer = '';
        if (receivedBody.includes('\r\n.\r\n')) {
          readingData = false;
          if (options?.rejectAtStep === 'DROP_BEFORE_DATA_OK') {
            socket.destroy();
          } else {
            socket.write('250 2.0.0 OK queued\r\n');
          }
        }
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to obtain mock SMTP port');
  }

  return {
    port: addr.port,
    receivedCommands,
    get receivedBody() {
      return receivedBody;
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of activeSockets) {
          s.destroy();
        }
        server.close(() => resolve());
      })
  };
}

describe('EmailService & SMTP Transport (Unit)', () => {
  const servers: MockSmtpSession[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (servers.length > 0) {
      const s = servers.pop()!;
      await s.close();
    }
  });

  it('normalizes LF to CRLF and dot-stuffs leading periods per RFC 5321', () => {
    const input = '.first line\nnormal line\r\n.second dot line\n..already doubled';
    const normalized = normalizeSmtpBody(input);

    expect(normalized).toBe('..first line\r\nnormal line\r\n..second dot line\r\n...already doubled');
  });

  it('completes SMTP AUTH LOGIN and DATA handshake with CRLF and dot-stuffing', async () => {
    const server = await startMockSmtpServer();
    servers.push(server);

    await sendSmtpMail({
      host: '127.0.0.1',
      port: server.port,
      secure: false,
      user: 'mailer@example.com',
      pass: 'app-pass-value',
      from: 'mailer@example.com',
      to: 'admin@example.com',
      subject: 'SAVELIX Test OTP',
      text: 'Line 1\n.LeadingDotLine\nEnd',
      html: '<p>Hello\n.Dot</p>'
    });

    expect(server.receivedCommands).toContain('EHLO savelixclinic.com');
    expect(server.receivedCommands).toContain('AUTH LOGIN');
    expect(server.receivedCommands).toContain('MAIL FROM:<mailer@example.com>');
    expect(server.receivedCommands).toContain('RCPT TO:<admin@example.com>');
    expect(server.receivedCommands).toContain('DATA');
    expect(server.receivedBody).toContain('Line 1\r\n..LeadingDotLine\r\nEnd');
    expect(server.receivedBody).toContain('<p>Hello\r\n..Dot</p>');
    expect(server.receivedBody.endsWith('\r\n.\r\n')).toBe(true);
  });

  it('rejects cleanly with SMTP_SERVER_ERROR on 5xx server response', async () => {
    const server = await startMockSmtpServer({ rejectAtStep: 'MAIL_FROM' });
    servers.push(server);

    await expect(
      sendSmtpMail({
        host: '127.0.0.1',
        port: server.port,
        secure: false,
        user: 'mailer@example.com',
        pass: 'app-pass-value',
        from: 'mailer@example.com',
        to: 'admin@example.com',
        subject: 'Failure test',
        text: 'Body'
      })
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'SMTP_SERVER_ERROR'
    });
  });

  it('fails promptly with SMTP_NETWORK_ERROR if the remote socket closes before DATA 250 OK', async () => {
    const server = await startMockSmtpServer({ rejectAtStep: 'DROP_BEFORE_DATA_OK' });
    servers.push(server);

    await expect(
      sendSmtpMail({
        host: '127.0.0.1',
        port: server.port,
        secure: false,
        user: 'mailer@example.com',
        pass: 'app-pass-value',
        from: 'mailer@example.com',
        to: 'admin@example.com',
        subject: 'Premature close test',
        text: 'Body'
      })
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'SMTP_NETWORK_ERROR'
    });
  });

  it('wraps SMTP dispatch failures into sanitized 502 EMAIL_DISPATCH_FAILED and logs the error code', async () => {
    const server = await startMockSmtpServer({ rejectAtStep: 'DATA' });
    servers.push(server);

    const baseConfig = envModule.getConfig();
    vi.spyOn(envModule, 'getConfig').mockReturnValue({
      ...baseConfig,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: server.port,
      SMTP_SECURE: false,
      SMTP_USER: 'mailer@example.com',
      SMTP_PASSWORD: 'super-secret-smtp-password',
      SMTP_FROM_EMAIL: 'mailer@example.com',
      ALLOW_LOCAL_CONSOLE_OTP: false
    });
    const errorLogSpy = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

    let thrown: unknown;
    try {
      await EmailService.sendPasswordResetCode('adminsavelix@gmail.com', '123456');
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(AppError);
    expect(thrown).toMatchObject({
      statusCode: 502,
      code: 'EMAIL_DISPATCH_FAILED',
      message: 'Unable to deliver verification email at this time. Please try again later.'
    });
    expect(errorLogSpy).toHaveBeenCalledTimes(1);
    const logged = String(errorLogSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('[SMTP_SERVER_ERROR]');
    expect(logged).not.toContain('super-secret-smtp-password');
    expect(logged).not.toContain('123456');
  });
});

