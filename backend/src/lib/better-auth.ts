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
      await sendResetPasswordEmail(user.email, url)
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      await sendVerificationEmail(user.email, url)
    },
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
  },
  plugins: [
    emailOTP({
      async sendVerificationOTP({ email, otp }) {
        try {
          await sendMagicLinkOTP(email, otp)
        } catch (error) {
          if (error instanceof TransactionalEmailError) {
            // Local development usually has no working email provider, which
            // would otherwise make login impossible: the OTP is already stored,
            // but a thrown error stops the UI advancing to the code entry step.
            // Log the code and continue instead. Never do this outside
            // development — it would put a valid credential in the logs.
            if (config.nodeEnv === 'development') {
              logger.warn(
                { email, otp },
                'Email delivery failed; logging login OTP because NODE_ENV=development',
              )
              return
            }

            logger.error(
              { email, error: error.cause ?? error.message },
              'Unable to send login OTP email',
            )
            throw new APIError('SERVICE_UNAVAILABLE', {
              message:
                'Email delivery is temporarily unavailable. Please try again shortly.',
            })
          }

          throw error
        }
      },
    }),
    organization({
      async sendInvitationEmail(data) {
        const frontendUrl = config.frontendUrl
        const inviteLink = `${frontendUrl}/accept-invitation/${data.id}?email=${encodeURIComponent(data.email)}`
        await sendOrganizationInvitation({
          email: data.email,
          invitedByUsername: data.inviter.user.name,
          invitedByEmail: data.inviter.user.email,
          teamName: data.organization.name,
          inviteLink,
        })
      },
    }),
    admin(),
  ],
})
