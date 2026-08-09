'use client'

import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { PusherProvider } from '@/components/providers/PusherProvider'
import { TelemetryProvider } from '@/components/providers/TelemetryProvider'
import GlobalInboxImportJobProgress from '@/components/servers/GlobalInboxImportJobProgress'

export default function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            gcTime: 5 * 60 * 1000,
            retry: (failureCount, error) => {
              const message =
                error instanceof Error ? error.message.toLowerCase() : ''

              if (
                message.includes('max clients') ||
                message.includes('too many connections') ||
                message.includes('remaining connection slots')
              ) {
                return false
              }

              return failureCount < 1
            },
          },
        },
      }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <TelemetryProvider />
      <PusherProvider>
        {children}
        <GlobalInboxImportJobProgress />
      </PusherProvider>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  )
}
