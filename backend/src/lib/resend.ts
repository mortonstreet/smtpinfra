import { Resend } from 'resend'
import { config } from '@/config'

export const resend = new Resend(config.resend.apiKey)

export const resendFromAddress = `${config.resend.fromName} <${config.resend.fromEmail}>`
