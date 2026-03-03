import Stripe from 'stripe'
import { config } from '@/config'

const isRealKey =
  !!config.stripe.secretKey &&
  config.stripe.secretKey.startsWith('sk_') &&
  config.stripe.secretKey.length > 30

export const stripeClient = new Stripe(
  isRealKey ? config.stripe.secretKey : 'sk_test_placeholder_safe_init',
  { apiVersion: '2025-11-17.clover', typescript: true },
)
