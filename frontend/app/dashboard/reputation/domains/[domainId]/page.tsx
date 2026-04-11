'use client'

import { useParams, useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AuthStatusBadge } from '@/components/reputation'
import {
  useDomainHealth,
  useDomainHealthHistory,
  useTriggerDnsCheck,
} from '@/hooks/api/useReputation'
import { toast } from 'sonner'
import { AuthenticationStatus } from '@shared/types/src'
import Link from 'next/link'
import { useState } from 'react'

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }}
      className="text-xs text-muted-foreground hover:text-foreground transition-colors"
    >
      {copied ? 'Copied!' : 'Copy'}
    </button>
  )
}

export default function DomainDetailPage() {
  const params = useParams()
  const router = useRouter()
  const domainId = params.domainId as string

  const { data: domain, isPending: isLoading } = useDomainHealth(domainId)
  const { data: history } = useDomainHealthHistory(domainId, 30)
  const { mutate: checkDns, isPending: isChecking } = useTriggerDnsCheck()

  const handleCheckDns = () => {
    checkDns(domainId, {
      onSuccess: () => {
        toast.success('DNS check completed')
      },
      onError: () => {
        toast.error('Failed to check DNS')
      },
    })
  }

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
        <div className="animate-pulse">
          <div className="h-8 bg-muted rounded w-48 mb-2" />
          <div className="h-4 bg-muted rounded w-64" />
        </div>
        <div className="grid grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 bg-muted rounded-lg" />
          ))}
        </div>
      </div>
    )
  }

  if (!domain) {
    return (
      <div className="text-center py-12">
        <h2 className="text-xl font-semibold mb-2">Domain Not Found</h2>
        <p className="text-muted-foreground mb-4">
          The requested domain could not be found.
        </p>
        <Link href="/dashboard/reputation">
          <Button>Back to Reputation</Button>
        </Link>
      </div>
    )
  }

  const auth = domain.authStatus as AuthenticationStatus
  const neverChecked = !domain.id
  const domainName = domain.name

  const checks = [
    {
      name: 'SPF',
      description: 'Sender Policy Framework',
      valid: auth?.spf?.valid ?? false,
      record: auth?.spf?.record,
      issues: auth?.spf?.issues ?? [],
      digCmd: `dig TXT ${domainName} +short`,
      what: 'Should contain a record starting with v=spf1',
    },
    {
      name: 'DKIM',
      description: 'DomainKeys Identified Mail',
      valid: auth?.dkim?.valid ?? false,
      record: auth?.dkim?.record,
      issues: auth?.dkim?.issues ?? [],
      digCmd: `dig TXT ${auth?.dkim?.selector ?? 'default'}._domainkey.${domainName} +short`,
      what: 'Should contain a record with v=DKIM1',
    },
    {
      name: 'DMARC',
      description: 'Domain-based Message Authentication',
      valid: auth?.dmarc?.valid ?? false,
      record: auth?.dmarc?.record,
      issues: auth?.dmarc?.issues ?? [],
      digCmd: `dig TXT _dmarc.${domainName} +short`,
      what: 'Should contain a record starting with v=DMARC1',
    },
  ]

  return (
    <div className="mx-auto w-full max-w-7xl py-2 sm:py-4 space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.back()}
              className="mr-2"
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </Button>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">{domain.name}</h1>
          </div>
          <p className="text-muted-foreground">{domain.serverName}</p>
        </div>
        <Button onClick={handleCheckDns} disabled={isChecking}>
          {isChecking ? 'Checking...' : 'Verify DNS'}
        </Button>
      </div>

      {/* Score Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Auth Score</div>
          <div className="text-3xl font-semibold mt-1">
            {neverChecked ? '-' : `${domain.authScore}%`}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Last Checked</div>
          <div className="text-sm font-medium mt-1">
            {neverChecked
              ? 'Never — hit Verify DNS'
              : new Date(domain.checkedAt).toLocaleString()}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">History (30d)</div>
          <div className="text-2xl font-semibold mt-1">
            {history?.length ?? 0} checks
          </div>
        </Card>
      </div>

      {/* DNS Checks */}
      <Card>
        <CardHeader className="border-b">
          <CardTitle>DNS Authentication</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="divide-y">
            {checks.map((check) => (
              <div key={check.name} className="px-4 py-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-medium">{check.name}</span>
                    <span className="text-sm text-muted-foreground ml-2">
                      {check.description}
                    </span>
                  </div>
                  <AuthStatusBadge
                    unknown={neverChecked}
                    valid={check.valid}
                    label={
                      neverChecked ? 'Unknown' : check.valid ? 'Pass' : 'Fail'
                    }
                  />
                </div>

                {/* Found record */}
                {!neverChecked && check.record && (
                  <div className="bg-green-50 border border-green-200 rounded px-3 py-2">
                    <div className="text-xs text-green-700 font-medium mb-0.5">
                      Record found
                    </div>
                    <p className="text-xs font-mono text-green-800 break-all">
                      {check.record}
                    </p>
                  </div>
                )}

                {/* Issues */}
                {!neverChecked && !check.valid && check.issues.length > 0 && (
                  <div className="bg-red-50 border border-red-200 rounded px-3 py-2">
                    {check.issues.map((issue, i) => (
                      <p key={i} className="text-xs text-red-700">
                        • {issue}
                      </p>
                    ))}
                  </div>
                )}

                {/* Dig command */}
                <div className="bg-muted rounded px-3 py-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-muted-foreground">
                      Verify manually
                    </span>
                    <CopyButton text={check.digCmd} />
                  </div>
                  <p className="text-xs font-mono">{check.digCmd}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {check.what}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* History */}
      {history && history.length > 0 && (
        <Card>
          <CardHeader className="border-b">
            <CardTitle>Check History</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b bg-muted/50">
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                      Date
                    </th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                      Score
                    </th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                      SPF
                    </th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                      DKIM
                    </th>
                    <th className="px-4 py-3 text-left text-sm font-medium text-muted-foreground">
                      DMARC
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-4 py-3 text-sm">
                        {new Date(row.date).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-sm font-medium">
                        {row.authScore}%
                      </td>
                      <td className="px-4 py-3">
                        <AuthStatusBadge
                          valid={row.spfValid}
                          label={row.spfValid ? 'Pass' : 'Fail'}
                          size="sm"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <AuthStatusBadge
                          valid={row.dkimValid}
                          label={row.dkimValid ? 'Pass' : 'Fail'}
                          size="sm"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <AuthStatusBadge
                          valid={row.dmarcValid}
                          label={row.dmarcValid ? 'Pass' : 'Fail'}
                          size="sm"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
