import { betterAuth, Session } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { APIError } from 'better-auth/api'
import { prisma_OnlyForBetterAuth } from '@/lib/db'
import { organization, emailOTP } from 'better-auth/plugins'
import {
  sendResetPasswordEmail,
  sendVerificationEmail,
  sendOrganizationInvitation,
  sendMagicLinkOTP,
  TransactionalEmailError,
} from '@/clients/email.client'
import logger from '@/lib/logger'
import {
  getLastActiveOrganization,
  updateUserLastActiveOrganizationId,
} from '@/repositories/auth.repository'
import { config } from '@/config'
import { admin } from 'better-auth/plugins'

const EMAIL_DELIVERY_UNAVAILABLE_MESSAGE =
  'Email delivery is temporarily unavailable. Please try again shortly.'

async function sendAuthEmail(
  flow: string,
  email: string,
  send: () => Promise<void>,
) {
  try {
    await send()
  } catch (error) {
    if (error instanceof TransactionalEmailError) {
      logger.error(
        { email, flow, error: error.cause ?? error.message },
        'Unable to send auth email',
      )
      throw new APIError('SERVICE_UNAVAILABLE', {
        message: EMAIL_DELIVERY_UNAVAILABLE_MESSAGE,
      })
    }

    throw error
  }
}

export const auth = betterAuth({
  secret: config.betterAuth.secret,
  database: prismaAdapter(prisma_OnlyForBetterAuth, {
    provider: 'postgresql',
  }),
  trustedOrigins: config.trustedOrigins,
  baseURL: config.backendUrl,
  basePath: '/api/auth',
  databaseHooks: {
    session: {
      create: {
        before: async (data, _context) => {
          const activeOrganizationId = await getLastActiveOrganization(
            data.userId,
          )
          logger.info(`Active organization ID: ${activeOrganizationId}`)
          return {
            data: {
              ...data,
              activeOrganizationId: activeOrganizationId,
            },
          }
        },
      },
      update: {
        after: async (data) => {
          const session = data as Session & { activeOrganizationId: string }
          const activeOrganizationId = session.activeOrganizationId
          await updateUserLastActiveOrganizationId(
            data.userId,
            activeOrganizationId,
          )
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await sendAuthEmail('password_reset', user.email, () =>
        sendResetPasswordEmail(user.email, url),
      )
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      await sendAuthEmail('email_verification', user.email, () =>
        sendVerificationEmail(user.email, url),
      )
    },
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
  },
  plugins: [
    emailOTP({
      async sendVerificationOTP({ email, otp }) {
        await sendAuthEmail('login_otp', email, () =>
          sendMagicLinkOTP(email, otp),
        )
      },
    }),
    organization({
      async sendInvitationEmail(data) {
        const frontendUrl = config.frontendUrl
        const inviteLink = `${frontendUrl}/accept-invitation/${data.id}?email=${encodeURIComponent(data.email)}`
        await sendAuthEmail('organization_invite', data.email, () =>
          sendOrganizationInvitation({
            email: data.email,
            invitedByUsername: data.inviter.user.name,
            invitedByEmail: data.inviter.user.email,
            teamName: data.organization.name,
            inviteLink,
          }),
        )
      },
    }),
    admin(),
  ],
})
