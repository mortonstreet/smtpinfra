'use client'

import Image from 'next/image'
import { env } from '@/lib/config'
import { cn } from '@/lib/utils'
import {
  SERVER_LAUNCH_PROVIDER_DETAILS,
  type ServerLaunchProviderId,
} from '@shared/types'

type ServerProviderLogoProps = {
  providerId: ServerLaunchProviderId
  size?: number
  className?: string
}

function buildLogoDevUrl(domain: string, size: number) {
  const params = new URLSearchParams({
    size: String(size),
    format: 'png',
    retina: 'true',
    fallback: 'monogram',
  })

  if (env.LOGO_DEV_TOKEN) {
    params.set('token', env.LOGO_DEV_TOKEN)
  }

  return `https://img.logo.dev/${domain}?${params.toString()}`
}

export default function ServerProviderLogo({
  providerId,
  size = 32,
  className,
}: ServerProviderLogoProps) {
  const provider = SERVER_LAUNCH_PROVIDER_DETAILS[providerId]

  return (
    <Image
      src={buildLogoDevUrl(provider.logoDomain, size)}
      alt={`${provider.menuLabel} logo`}
      width={size}
      height={size}
      className={cn('h-8 w-8 rounded-md object-contain', className)}
      unoptimized
    />
  )
}
