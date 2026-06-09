import { config } from '@/config'
import { resend, resendFromAddress } from '@/lib/resend'
import logger from '@/lib/logger'

type TransactionalEmail = {
  from?: string
  to: string | string[]
  subject: string
  tags?: Array<{ name: string; value: string }>
} & (
  | {
      html: string
      text?: string
    }
  | {
      text: string
      html?: string
    }
)

export class TransactionalEmailError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'TransactionalEmailError'
  }
}

const sendTransactionalEmail = async ({
  from = resendFromAddress,
  subject,
  ...payload
}: TransactionalEmail) => {
  if (!config.resend.apiKey) {
    throw new TransactionalEmailError('Transactional email is not configured')
  }

  const { data, error } = await resend.emails.send({
    from,
    subject,
    ...payload,
  })

  if (error) {
    logger.error(
      {
        to: payload.to,
        subject,
        from,
        error,
      },
      'Failed to send transactional email via Resend',
    )
    throw new TransactionalEmailError(
      'Transactional email provider rejected the message',
      error,
    )
  }

  return data
}

export const sendEmail = async (to: string, subject: string, text: string) => {
  await sendTransactionalEmail({
    to,
    subject,
    text,
    tags: [{ name: 'flow', value: 'generic' }],
  })
}

export const sendVerificationEmail = async (to: string, url: string) => {
  await sendTransactionalEmail({
    to,
    subject: 'Verify your email',
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f7f7f8;">
        <table role="presentation" style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 40px 20px;">
              <table role="presentation" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);">
                <tr>
                  <td style="padding: 48px 40px; text-align: center;">
                    <h1 style="margin: 0 0 8px 0; font-size: 28px; font-weight: 600; color: #171717; letter-spacing: -0.5px;">
                      Verify your email
                    </h1>
                    <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 1.6; color: #666;">
                      Thanks for signing up! Click the button below to verify your email address and get started.
                    </p>
                    <table role="presentation" style="margin: 0 auto;">
                      <tr>
                        <td style="background-color: #D35E55; border-radius: 12px;">
                          <a href="${url}" 
                             style="display: inline-block; padding: 14px 32px; color: #ffffff; text-decoration: none; font-size: 16px; font-weight: 500; border-radius: 12px;">
                            Verify Email
                          </a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin: 32px 0 0 0; font-size: 14px; line-height: 1.5; color: #999;">
                      If the button doesn't work, copy and paste this link into your browser:<br>
                      <a href="${url}" style="color: #D35E55; word-break: break-all;">${url}</a>
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 24px 40px; background-color: #f9f9fa; border-radius: 0 0 12px 12px; border-top: 1px solid #e5e5e5;">
                    <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #999; text-align: center;">
                      If you didn't create an account with SMTP INFRA, you can safely ignore this email.<br>
                      This verification link will expire in 1 hour.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `,
    tags: [{ name: 'flow', value: 'email_verification' }],
  })
}

export const sendResetPasswordEmail = async (to: string, url: string) => {
  await sendTransactionalEmail({
    to,
    subject: 'Reset your password',
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f7f7f8;">
        <table role="presentation" style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 40px 20px;">
              <table role="presentation" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);">
                <tr>
                  <td style="padding: 48px 40px; text-align: center;">
                    <h1 style="margin: 0 0 8px 0; font-size: 28px; font-weight: 600; color: #171717; letter-spacing: -0.5px;">
                      Reset your password
                    </h1>
                    <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 1.6; color: #666;">
                      We received a request to reset your password. Click the button below to create a new password.
                    </p>
                    <table role="presentation" style="margin: 0 auto;">
                      <tr>
                        <td style="background-color: #D35E55; border-radius: 12px;">
                          <a href="${url}" 
                             style="display: inline-block; padding: 14px 32px; color: #ffffff; text-decoration: none; font-size: 16px; font-weight: 500; border-radius: 12px;">
                            Reset Password
                          </a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin: 32px 0 0 0; font-size: 14px; line-height: 1.5; color: #999;">
                      If the button doesn't work, copy and paste this link into your browser:<br>
                      <a href="${url}" style="color: #D35E55; word-break: break-all;">${url}</a>
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 24px 40px; background-color: #f9f9fa; border-radius: 0 0 12px 12px; border-top: 1px solid #e5e5e5;">
                    <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #999; text-align: center;">
                      If you didn't request a password reset, you can safely ignore this email.<br>
                      This reset link will expire in 1 hour.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `,
    tags: [{ name: 'flow', value: 'password_reset' }],
  })
}

export const sendMagicLinkOTP = async (to: string, otp: string) => {
  try {
    const result = await sendTransactionalEmail({
      to,
      subject: `${otp} is your verification code`,
      html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f7f7f8;">
        <table role="presentation" style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 40px 20px;">
              <table role="presentation" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);">
                <tr>
                  <td style="padding: 48px 40px; text-align: center;">
                    <table role="presentation" style="margin: 0 auto 32px;">
                      <tr>
                        <td style="background-color: #000000; border-radius: 16px; width: 64px; height: 64px; text-align: center; vertical-align: middle;">
                          <span style="color: #ffffff; font-size: 22px; font-weight: 800; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; letter-spacing: -0.5px;">SI</span>
                        </td>
                      </tr>
                    </table>
                    <h1 style="margin: 0 0 16px 0; font-size: 28px; font-weight: 700; color: #171717; letter-spacing: -0.5px;">
                      Verification code
                    </h1>
                    <p style="margin: 0 0 24px 0; font-size: 16px; line-height: 1.6; color: #666;">
                      Enter the following verification code when prompted:
                    </p>
                    <p style="margin: 0 0 24px 0; font-size: 42px; font-weight: 700; color: #171717; letter-spacing: 8px; font-family: 'SF Mono', 'Fira Code', 'JetBrains Mono', monospace;">
                      ${otp}
                    </p>
                    <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #999;">
                      To protect your account, do not share this code.
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 24px 40px; background-color: #f9f9fa; border-radius: 0 0 12px 12px; border-top: 1px solid #e5e5e5;">
                    <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #999; text-align: center;">
                      This code expires in 5 minutes.<br>
                      If you didn't request this code, you can safely ignore this email.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `,
      tags: [{ name: 'flow', value: 'login_otp' }],
    })
    logger.info({ to, emailId: result?.id }, 'Magic link OTP email sent')
  } catch (error) {
    logger.error(
      { to, error: error instanceof Error ? error.message : error },
      'Failed to send magic link OTP email via Resend',
    )
    throw error
  }
}

export const sendOrganizationInvitation = async ({
  email,
  invitedByUsername,
  invitedByEmail,
  teamName,
  inviteLink,
}: {
  email: string
  invitedByUsername: string
  invitedByEmail: string
  teamName: string
  inviteLink: string
}) => {
  await sendTransactionalEmail({
    to: email,
    subject: `${invitedByUsername} invited you to join ${teamName} on SMTP INFRA`,
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f7f7f8;">
        <table role="presentation" style="width: 100%; border-collapse: collapse;">
          <tr>
            <td style="padding: 40px 20px;">
              <table role="presentation" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);">
                <tr>
                  <td style="padding: 48px 40px; text-align: center;">
                    <h1 style="margin: 0 0 8px 0; font-size: 28px; font-weight: 600; color: #171717; letter-spacing: -0.5px;">
                      You've been invited!
                    </h1>
                    <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 1.6; color: #666;">
                      <strong>${invitedByUsername}</strong> (${invitedByEmail}) has invited you to join the <strong>${teamName}</strong> organization on SMTP INFRA.
                    </p>
                    <table role="presentation" style="margin: 0 auto;">
                      <tr>
                        <td style="background-color: #D35E55; border-radius: 12px;">
                          <a href="${inviteLink}" 
                             style="display: inline-block; padding: 14px 32px; color: #ffffff; text-decoration: none; font-size: 16px; font-weight: 500; border-radius: 12px;">
                            Accept Invitation
                          </a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin: 32px 0 0 0; font-size: 14px; line-height: 1.5; color: #999;">
                      If the button doesn't work, copy and paste this link into your browser:<br>
                      <a href="${inviteLink}" style="color: #D35E55; word-break: break-all;">${inviteLink}</a>
                    </p>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 24px 40px; background-color: #f9f9fa; border-radius: 0 0 12px 12px; border-top: 1px solid #e5e5e5;">
                    <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #999; text-align: center;">
                      If you don't want to join this organization, you can safely ignore this email.<br>
                      This invitation link will expire in 7 days.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `,
    tags: [{ name: 'flow', value: 'organization_invite' }],
  })
}
