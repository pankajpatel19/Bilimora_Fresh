import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

@Injectable()
export class PasswordResetMailer {
  constructor(private readonly config: ConfigService) {}

  async sendResetLink(email: string, resetUrl: string): Promise<void> {
    const host = this.config.get<string>('SMTP_HOST');
    const from = this.config.get<string>('SMTP_FROM');
    if (!host || !from) {
      throw new ServiceUnavailableException(
        'Password recovery email is not configured.',
      );
    }

    const user = this.config.get<string>('SMTP_USER');
    const password = this.config.get<string>('SMTP_PASSWORD');
    const transporter = nodemailer.createTransport({
      host,
      port: this.config.getOrThrow<number>('SMTP_PORT'),
      secure: this.config.getOrThrow<boolean>('SMTP_SECURE'),
      ...(user && password ? { auth: { user, pass: password } } : {}),
    });

    await transporter.sendMail({
      from,
      to: email,
      subject: 'Reset your Bilimora Fresh password',
      text: `Use this link to reset your password. It expires soon and can only be used once:\n\n${resetUrl}`,
      html: `<p>Use this link to reset your Bilimora Fresh password. It expires soon and can only be used once.</p><p><a href="${resetUrl.replaceAll('&', '&amp;')}">Reset password</a></p>`,
    });
  }
}
