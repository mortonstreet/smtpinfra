import { createElement } from 'react'
import type { DomainAuditReport } from '@shared/types/src'
import { auditFileName } from '@/lib/domain-audit-format'

/**
 * Render the audit to PDF in the browser and save it.
 *
 * The renderer (~1 MB) is imported on click rather than with the page, since
 * most visits to the audit page never download anything.
 */
export async function downloadAuditPdf(report: DomainAuditReport) {
  const [{ pdf }, { DomainAuditPdf }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('./DomainAuditPdf'),
  ])
  const blob = await pdf(createElement(DomainAuditPdf, { report }) as Parameters<typeof pdf>[0]).toBlob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = auditFileName(report)
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoked on the next tick: Safari cancels a download whose URL is revoked
  // synchronously.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
