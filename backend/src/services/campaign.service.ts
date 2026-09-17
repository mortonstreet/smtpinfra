import * as campaignRepository from '@/repositories/campaign.repository'
import * as spintaxService from './spintax.service'
import * as smartleadIntegration from '@/integrations/smartlead.integration'
import * as settingsService from './settings.service'
import * as sendingGuardService from './sending-guard.service'
import { db } from '@/lib/db'
import {
  CampaignStatus,
  CampaignSchedule,
  CampaignSettings,
  CampaignStats,
  DBInbox,
} from '@shared/db/src/types'
import {
  PaginationRequest,
  CampaignWithRelations,
  SequenceWithVariants,
  CampaignLeadWithData,
  InboxForCampaign,
  SpintaxPreviewResult,
  SpintaxValidationResult,
  TimelineDataPoint,
} from '@shared/types/src'

// Default campaign settings
const DEFAULT_SETTINGS: CampaignSettings = {
  throttlePerInbox: 30,
  dailyLimitPerInbox: 50,
  trackOpens: true,
  trackClicks: true,
  stopOnReply: true,
  stopOnClick: false,
  useSmartDistribution: true,
}

// Default campaign schedule
const DEFAULT_SCHEDULE: CampaignSchedule = {
  timezone: 'America/New_York',
  sendingDays: [1, 2, 3, 4, 5], // Monday - Friday
  sendingWindow: {
    start: '09:00',
    end: '17:00',
  },
}

// =====================
// Campaign CRUD
// =====================

export const listCampaigns = async (
  organizationId: string,
  options: PaginationRequest & { status?: CampaignStatus; search?: string },
) => {
  return campaignRepository.findByOrganizationId(organizationId, options)
}

export const getCampaign = async (
  id: string,
): Promise<CampaignWithRelations | undefined> => {
  return campaignRepository.findById(id)
}

export const createCampaign = async (
  organizationId: string,
  name: string,
): Promise<CampaignWithRelations> => {
  const campaign = await campaignRepository.create({
    organizationId,
    name,
    status: 'draft',
    schedule: JSON.stringify(DEFAULT_SCHEDULE),
    settings: JSON.stringify(DEFAULT_SETTINGS),
    stats: JSON.stringify({
      totalLeads: 0,
      queued: 0,
      sent: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      replied: 0,
      bounced: 0,
      unsubscribed: 0,
      openRate: 0,
      clickRate: 0,
      replyRate: 0,
      bounceRate: 0,
    } as CampaignStats),
  })

  return {
    ...campaign,
    sequences: [],
    inboxCount: 0,
    leadCount: 0,
    list: null,
  }
}

export const updateCampaign = async (
  id: string,
  data: { name?: string; listId?: string | null },
): Promise<CampaignWithRelations | undefined> => {
  const campaign = await campaignRepository.update(id, data)
  if (!campaign) return undefined

  return campaignRepository.findById(id)
}

export const deleteCampaign = async (id: string): Promise<void> => {
  await campaignRepository.deleteById(id)
}

export const duplicateCampaign = async (
  id: string,
  newName?: string,
): Promise<CampaignWithRelations | undefined> => {
  const original = await campaignRepository.findById(id)
  if (!original) return undefined

  // Create new campaign
  const newCampaign = await campaignRepository.create({
    organizationId: original.organizationId,
    name: newName || `${original.name} (Copy)`,
    status: 'draft',
    schedule: original.schedule,
    settings: original.settings,
    stats: JSON.stringify({
      totalLeads: 0,
      queued: 0,
      sent: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      replied: 0,
      bounced: 0,
      unsubscribed: 0,
      openRate: 0,
      clickRate: 0,
      replyRate: 0,
      bounceRate: 0,
    } as CampaignStats),
    listId: original.listId,
  })

  // Copy sequences and variants
  if (original.sequences) {
    for (const seq of original.sequences) {
      const newSequence = await campaignRepository.createSequence({
        campaignId: newCampaign.id,
        stepNumber: seq.stepNumber,
        delayDays: seq.delayDays,
        delayHours: seq.delayHours,
        stats: JSON.stringify({
          sent: 0,
          delivered: 0,
          opened: 0,
          clicked: 0,
          replied: 0,
          bounced: 0,
        }),
      })

      for (const variant of seq.variants) {
        await campaignRepository.createVariant({
          sequenceId: newSequence.id,
          label: variant.label,
          weight: variant.weight,
          subject: variant.subject,
          body: variant.body,
          stats: JSON.stringify({
            sent: 0,
            delivered: 0,
            opened: 0,
            clicked: 0,
            replied: 0,
            bounced: 0,
          }),
        })
      }
    }
  }

  // Copy inbox assignments
  const inboxes = await campaignRepository.findCampaignInboxes(id)
  if (inboxes.length > 0) {
    await campaignRepository.createCampaignInboxes(
      newCampaign.id,
      inboxes.map((i) => i.inboxId),
    )
  }

  return campaignRepository.findById(newCampaign.id)
}

// =====================
// Campaign Status
// =====================

export const startCampaign = async (
  id: string,
): Promise<CampaignWithRelations | undefined> => {
  const campaign = await campaignRepository.findById(id)
  if (!campaign) return undefined

  // Validate campaign can be started
  if (campaign.status !== 'draft' && campaign.status !== 'scheduled') {
    throw new Error(`Cannot start campaign with status: ${campaign.status}`)
  }

  if (!campaign.sequences || campaign.sequences.length === 0) {
    throw new Error('Campaign must have at least one sequence step')
  }

  if (!campaign.inboxCount || campaign.inboxCount === 0) {
    throw new Error('Campaign must have at least one inbox assigned')
  }

  if (!campaign.listId) {
    throw new Error('Campaign must have a lead list assigned')
  }

  const settings: CampaignSettings =
    typeof campaign.settings === 'string'
      ? JSON.parse(campaign.settings)
      : (campaign.settings as CampaignSettings)

  const schedule: CampaignSchedule =
    typeof campaign.schedule === 'string'
      ? JSON.parse(campaign.schedule)
      : (campaign.schedule as CampaignSchedule)

  // ── Smartlead sending path ──────────────────────────────────────────────
  if (settings.sendingProvider === 'smartlead') {
    // Collect Smartlead account IDs from assigned inboxes and choose the API key
    // from the same client scope those accounts were registered under.
    const campaignInboxes = await campaignRepository.findCampaignInboxes(id)
    const smartleadAccountIds: number[] = []
    const clientIds = new Set<string>()
    let hasWorkspaceScopedInbox = false

    for (const ci of campaignInboxes) {
      const inbox = await db
        .selectFrom('inbox')
        .where('id', '=', ci.inboxId)
        .selectAll()
        .executeTakeFirst()
      const cfg = inbox?.warmupConfig as Record<string, unknown> | null
      const accountId = cfg?.smartleadAccountId as number | undefined
      if (accountId) smartleadAccountIds.push(accountId)

      const clientId = (inbox as { clientId?: string | null } | undefined)
        ?.clientId
      if (clientId) {
        clientIds.add(clientId)
      } else {
        hasWorkspaceScopedInbox = true
      }
    }

    if (smartleadAccountIds.length === 0) {
      throw new Error(
        'No Smartlead-registered inboxes found. Enable Smartlead warmup on the assigned inboxes first.',
      )
    }

    if (
      clientIds.size > 1 ||
      (clientIds.size === 1 && hasWorkspaceScopedInbox)
    ) {
      throw new Error(
        'Smartlead campaigns cannot mix workspace inboxes and client inboxes, or inboxes from multiple clients. Use one client segment per Smartlead campaign.',
      )
    }

    const smartleadClientId = [...clientIds][0] ?? null
    const apiKey = await settingsService.getSmartleadApiKeyForClient(
      campaign.organizationId,
      smartleadClientId,
    )
    if (!apiKey) {
      throw new Error(
        smartleadClientId
          ? 'Smartlead integration is not configured for this client or workspace. Add the client API key in Settings → Clients, or add a workspace key in Settings → Integrations.'
          : 'Smartlead integration is not configured. Add your API key in Settings → Integrations.',
      )
    }

    // Build sequence steps from campaign sequences + variants (first/primary variant per step)
    const steps = campaign.sequences.map((seq) => {
      const primaryVariant = seq.variants[0]
      if (!primaryVariant)
        throw new Error(`Sequence step ${seq.stepNumber} has no variants`)
      return {
        subject: primaryVariant.subject,
        email_body: primaryVariant.body,
        seq_delay_details: {
          delay_in_days: seq.delayDays || (seq.stepNumber === 1 ? 0 : 2),
        },
      }
    })

    // Get leads from list
    const leads = await db
      .selectFrom('lead')
      .where('listId', '=', campaign.listId)
      .select(['email', 'firstName', 'lastName', 'company'])
      .execute()

    if (leads.length === 0) {
      throw new Error(
        'Lead list is empty. Add leads before starting the campaign.',
      )
    }

    // Create campaign in Smartlead
    const smartleadCampaignId = await smartleadIntegration.createCampaign(
      apiKey,
      {
        name: campaign.name,
        dailySendingLimit: settings.dailyLimitPerInbox,
        timezone: schedule.timezone,
        trackOpens: settings.trackOpens !== false,
        trackClicks: settings.trackClicks !== false,
        stopOnReply: settings.stopOnReply !== false,
      },
    )

    // Save sequences
    await smartleadIntegration.saveCampaignSequences(
      apiKey,
      smartleadCampaignId,
      steps,
    )

    // Assign email accounts
    await smartleadIntegration.assignEmailAccountsToCampaign(
      apiKey,
      smartleadCampaignId,
      smartleadAccountIds,
    )

    // Upload leads
    await smartleadIntegration.addLeadsToCampaign(
      apiKey,
      smartleadCampaignId,
      leads.map((l) => ({
        email: l.email,
        first_name: l.firstName ?? undefined,
        last_name: l.lastName ?? undefined,
        company_name: l.company ?? undefined,
      })),
    )

    // Start the Smartlead campaign
    await smartleadIntegration.startCampaign(apiKey, smartleadCampaignId)

    // Persist Smartlead campaign ID in settings
    const updatedSettings: CampaignSettings = {
      ...settings,
      smartleadCampaignId,
      smartleadClientId,
    }
    await campaignRepository.update(id, {
      settings: JSON.stringify(updatedSettings),
    })

    await campaignRepository.updateStatus(id, 'active', {
      startedAt: new Date(),
      pausedAt: null,
    })
    return campaignRepository.findById(id)
  }
  // ── Native SMTP path (default) ─────────────────────────────────────────

  // Import leads from list if not already done
  const existingLeadCount = campaign.leadCount || 0
  if (existingLeadCount === 0) {
    await campaignRepository.createCampaignLeadsFromList(id, campaign.listId)
  }

  // Update campaign status
  await campaignRepository.updateStatus(id, 'active', {
    startedAt: new Date(),
    pausedAt: null,
  })

  return campaignRepository.findById(id)
}

export const pauseCampaign = async (
  id: string,
): Promise<CampaignWithRelations | undefined> => {
  const campaign = await campaignRepository.findById(id)
  if (!campaign) return undefined

  if (campaign.status !== 'active') {
    throw new Error(`Cannot pause campaign with status: ${campaign.status}`)
  }

  const settings: CampaignSettings =
    typeof campaign.settings === 'string'
      ? JSON.parse(campaign.settings)
      : (campaign.settings as CampaignSettings)

  if (
    settings.sendingProvider === 'smartlead' &&
    settings.smartleadCampaignId
  ) {
    const apiKey = await settingsService.getSmartleadApiKeyForClient(
      campaign.organizationId,
      settings.smartleadClientId ?? null,
    )
    if (apiKey) {
      await smartleadIntegration.pauseCampaign(
        apiKey,
        settings.smartleadCampaignId,
      )
    }
  }

  await campaignRepository.updateStatus(id, 'paused', {
    pausedAt: new Date(),
  })

  return campaignRepository.findById(id)
}

export const resumeCampaign = async (
  id: string,
): Promise<CampaignWithRelations | undefined> => {
  const campaign = await campaignRepository.findById(id)
  if (!campaign) return undefined

  if (campaign.status !== 'paused') {
    throw new Error(`Cannot resume campaign with status: ${campaign.status}`)
  }

  const settings: CampaignSettings =
    typeof campaign.settings === 'string'
      ? JSON.parse(campaign.settings)
      : (campaign.settings as CampaignSettings)

  if (
    settings.sendingProvider === 'smartlead' &&
    settings.smartleadCampaignId
  ) {
    const apiKey = await settingsService.getSmartleadApiKeyForClient(
      campaign.organizationId,
      settings.smartleadClientId ?? null,
    )
    if (apiKey) {
      await smartleadIntegration.startCampaign(
        apiKey,
        settings.smartleadCampaignId,
      )
    }
  }

  await campaignRepository.updateStatus(id, 'active', {
    pausedAt: null,
  })

  return campaignRepository.findById(id)
}

export const stopCampaign = async (
  id: string,
): Promise<CampaignWithRelations | undefined> => {
  const campaign = await campaignRepository.findById(id)
  if (!campaign) return undefined

  if (campaign.status !== 'active' && campaign.status !== 'paused') {
    throw new Error(`Cannot stop campaign with status: ${campaign.status}`)
  }

  const settings: CampaignSettings =
    typeof campaign.settings === 'string'
      ? JSON.parse(campaign.settings)
      : (campaign.settings as CampaignSettings)

  if (
    settings.sendingProvider === 'smartlead' &&
    settings.smartleadCampaignId
  ) {
    const apiKey = await settingsService.getSmartleadApiKeyForClient(
      campaign.organizationId,
      settings.smartleadClientId ?? null,
    )
    if (apiKey) {
      await smartleadIntegration.stopCampaign(
        apiKey,
        settings.smartleadCampaignId,
      )
    }
  }

  await campaignRepository.updateStatus(id, 'completed', {
    completedAt: new Date(),
  })

  return campaignRepository.findById(id)
}

// =====================
// Sequences
// =====================

export const getSequences = async (
  campaignId: string,
): Promise<SequenceWithVariants[]> => {
  return campaignRepository.findSequencesByCampaignId(campaignId)
}

export const saveSequences = async (
  campaignId: string,
  sequences: {
    id?: string
    stepNumber: number
    delayDays: number
    delayHours: number
    variants: {
      id?: string
      label: string
      weight: number
      subject: string
      body: string
    }[]
  }[],
): Promise<SequenceWithVariants[]> => {
  // Get existing sequences
  const existingSequences =
    await campaignRepository.findSequencesByCampaignId(campaignId)
  const existingIds = new Set(existingSequences.map((s) => s.id))

  // Track which sequences we're keeping
  const keptIds = new Set<string>()

  for (const seq of sequences) {
    if (seq.id && existingIds.has(seq.id)) {
      // Update existing sequence
      keptIds.add(seq.id)
      await campaignRepository.updateSequence(seq.id, {
        stepNumber: seq.stepNumber,
        delayDays: seq.delayDays,
        delayHours: seq.delayHours,
      })

      // Handle variants
      const existingVariants =
        await campaignRepository.findVariantsBySequenceId(seq.id)
      const existingVariantIds = new Set(existingVariants.map((v) => v.id))
      const keptVariantIds = new Set<string>()

      for (const variant of seq.variants) {
        if (variant.id && existingVariantIds.has(variant.id)) {
          // Update existing variant
          keptVariantIds.add(variant.id)
          await campaignRepository.updateVariant(variant.id, {
            label: variant.label,
            weight: variant.weight,
            subject: variant.subject,
            body: variant.body,
          })
        } else {
          // Create new variant
          await campaignRepository.createVariant({
            sequenceId: seq.id,
            label: variant.label,
            weight: variant.weight,
            subject: variant.subject,
            body: variant.body,
            stats: JSON.stringify({
              sent: 0,
              delivered: 0,
              opened: 0,
              clicked: 0,
              replied: 0,
              bounced: 0,
            }),
          })
        }
      }

      // Delete removed variants
      for (const existingVariant of existingVariants) {
        if (!keptVariantIds.has(existingVariant.id)) {
          await campaignRepository.deleteVariant(existingVariant.id)
        }
      }
    } else {
      // Create new sequence
      const newSequence = await campaignRepository.createSequence({
        campaignId,
        stepNumber: seq.stepNumber,
        delayDays: seq.delayDays,
        delayHours: seq.delayHours,
        stats: JSON.stringify({
          sent: 0,
          delivered: 0,
          opened: 0,
          clicked: 0,
          replied: 0,
          bounced: 0,
        }),
      })

      keptIds.add(newSequence.id)

      // Create variants
      for (const variant of seq.variants) {
        await campaignRepository.createVariant({
          sequenceId: newSequence.id,
          label: variant.label,
          weight: variant.weight,
          subject: variant.subject,
          body: variant.body,
          stats: JSON.stringify({
            sent: 0,
            delivered: 0,
            opened: 0,
            clicked: 0,
            replied: 0,
            bounced: 0,
          }),
        })
      }
    }
  }

  // Delete removed sequences
  for (const existingSeq of existingSequences) {
    if (!keptIds.has(existingSeq.id)) {
      await campaignRepository.deleteSequence(existingSeq.id)
    }
  }

  return campaignRepository.findSequencesByCampaignId(campaignId)
}

export const deleteSequence = async (
  campaignId: string,
  sequenceId: string,
): Promise<void> => {
  const sequence = await campaignRepository.findSequenceById(sequenceId)
  if (!sequence || sequence.campaignId !== campaignId) {
    throw new Error('Sequence not found')
  }

  await campaignRepository.deleteSequence(sequenceId)
}

// =====================
// Campaign Inboxes
// =====================

export const getCampaignInboxes = async (
  campaignId: string,
  organizationId: string,
): Promise<InboxForCampaign[]> => {
  // Get all organization inboxes
  const allInboxes = await db
    .selectFrom('inbox')
    .where('organizationId', '=', organizationId)
    .where('status', '!=', 'deleted')
    .selectAll()
    .execute()

  // Get assigned inbox IDs
  const assigned = await campaignRepository.findCampaignInboxes(campaignId)
  const assignedIds = new Set(assigned.map((a) => a.inboxId))

  return allInboxes.map((inbox) => ({
    id: inbox.id,
    email: inbox.email,
    displayName: inbox.displayName,
    status: inbox.status,
    isAssigned: assignedIds.has(inbox.id),
  }))
}

export const assignInboxes = async (
  campaignId: string,
  inboxIds: string[],
): Promise<void> => {
  await campaignRepository.createCampaignInboxes(campaignId, inboxIds)
}

export const removeInbox = async (
  campaignId: string,
  inboxId: string,
): Promise<void> => {
  await campaignRepository.deleteCampaignInbox(campaignId, inboxId)
}

// =====================
// Schedule & Settings
// =====================

export const updateSchedule = async (
  id: string,
  schedule: CampaignSchedule,
): Promise<CampaignWithRelations | undefined> => {
  await campaignRepository.update(id, {
    schedule: JSON.stringify(schedule),
  })

  return campaignRepository.findById(id)
}

export const updateSettings = async (
  id: string,
  settings: CampaignSettings,
): Promise<CampaignWithRelations | undefined> => {
  await campaignRepository.update(id, {
    settings: JSON.stringify(settings),
  })

  return campaignRepository.findById(id)
}

export const assignList = async (
  id: string,
  listId: string,
): Promise<CampaignWithRelations | undefined> => {
  await campaignRepository.update(id, { listId })
  return campaignRepository.findById(id)
}

// =====================
// Campaign Leads
// =====================

export const getCampaignLeads = async (
  campaignId: string,
  options: PaginationRequest & { status?: string },
) => {
  return campaignRepository.findCampaignLeads(campaignId, options as any)
}

export const pauseLead = async (
  campaignId: string,
  leadId: string,
): Promise<void> => {
  await campaignRepository.updateCampaignLeadStatus(
    campaignId,
    leadId,
    'paused',
  )
}

export const resumeLead = async (
  campaignId: string,
  leadId: string,
): Promise<void> => {
  const lead = await campaignRepository.findCampaignLeadById(campaignId, leadId)
  if (!lead) {
    throw new Error('Lead not found in campaign')
  }

  // Resume to previous status (queued or in_progress based on currentStep)
  const newStatus = lead.currentStep === 0 ? 'queued' : 'in_progress'
  await campaignRepository.updateCampaignLeadStatus(
    campaignId,
    leadId,
    newStatus,
  )
}

// =====================
// Analytics
// =====================

export const getCampaignStats = async (
  campaignId: string,
): Promise<CampaignStats> => {
  return campaignRepository.getCampaignStats(campaignId)
}

export const getSequenceStats = async (campaignId: string) => {
  return campaignRepository.getSequenceStats(campaignId)
}

export const getVariantStats = async (campaignId: string) => {
  return campaignRepository.getVariantStats(campaignId)
}

export const getTimelineStats = async (
  campaignId: string,
  startDate?: Date,
  endDate?: Date,
  interval: 'hour' | 'day' | 'week' = 'day',
): Promise<TimelineDataPoint[]> => {
  const campaign = await campaignRepository.findById(campaignId)
  if (!campaign) return []

  const start = startDate || campaign.createdAt
  const end = endDate || new Date()

  return campaignRepository.getTimelineStats(campaignId, start, end, interval)
}

// =====================
// Spintax
// =====================

export const previewSpintax = (
  subject: string,
  body: string,
  sampleData?: Record<string, string>,
): SpintaxPreviewResult => {
  return spintaxService.previewSpintax(subject, body, sampleData)
}

export const validateSpintax = (text: string): SpintaxValidationResult => {
  return spintaxService.validateSpintax(text)
}

// =====================
// Sending Helpers
// =====================

export const getNextInboxForSending = async (
  campaignId: string,
  settings: CampaignSettings,
  organizationId: string,
): Promise<string | null> => {
  const availableInboxes =
    await campaignRepository.getAvailableInboxesForCampaign(campaignId)

  if (availableInboxes.length === 0) return null

  // Check throttling for each inbox
  for (const inboxId of availableInboxes) {
    const [hourlyCount, dailyCount] = await Promise.all([
      campaignRepository.getInboxSendCountLastHour(inboxId),
      campaignRepository.getInboxSendCountToday(inboxId),
    ])

    if (
      hourlyCount >= settings.throttlePerInbox ||
      dailyCount >= settings.dailyLimitPerInbox
    ) {
      continue
    }

    // Volume limits alone do not stop a mailbox whose mail is being rejected.
    // Refuse to keep sending from an inbox, domain or IP that is bouncing.
    const guard = await sendingGuardService.canSendFromInbox(
      organizationId,
      inboxId,
    )
    if (!guard.allowed) continue

    return inboxId
  }

  return null
}

export const selectVariant = (
  variants: { id: string; weight: number }[],
): string => {
  const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0)
  const random = Math.random() * totalWeight

  let cumulative = 0
  for (const variant of variants) {
    cumulative += variant.weight
    if (random <= cumulative) {
      return variant.id
    }
  }

  // Fallback to first variant
  return variants[0].id
}

export const isWithinSendingWindow = (schedule: CampaignSchedule): boolean => {
  const now = new Date()

  // Convert to campaign timezone
  const options: Intl.DateTimeFormatOptions = {
    timeZone: schedule.timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }

  const formatter = new Intl.DateTimeFormat('en-US', options)
  const parts = formatter.formatToParts(now)

  const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0')
  const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0')
  const weekday = parts.find((p) => p.type === 'weekday')?.value || ''

  // Map weekday to number (0 = Sunday)
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  }
  const dayOfWeek = weekdayMap[weekday] ?? -1

  // Check if day is allowed
  if (!schedule.sendingDays.includes(dayOfWeek)) {
    return false
  }

  // Check if time is within window
  const currentTime = hour * 60 + minute
  const [startHour, startMin] = schedule.sendingWindow.start
    .split(':')
    .map(Number)
  const [endHour, endMin] = schedule.sendingWindow.end.split(':').map(Number)
  const startTime = startHour * 60 + startMin
  const endTime = endHour * 60 + endMin

  return currentTime >= startTime && currentTime <= endTime
}

export const calculateNextSendTime = (
  currentStep: number,
  sequences: { delayDays: number; delayHours: number }[],
): Date | null => {
  const nextStep = sequences[currentStep + 1]
  if (!nextStep) return null

  const now = new Date()
  const delayMs =
    (nextStep.delayDays * 24 * 60 + nextStep.delayHours * 60) * 60 * 1000

  return new Date(now.getTime() + delayMs)
}

// =====================
// Campaign Validation
// =====================

interface ValidationCheck {
  id: string
  label: string
  status: 'pass' | 'fail' | 'warning'
  message?: string
}

interface ValidationResult {
  isReady: boolean
  checks: ValidationCheck[]
  missingRequirements: string[]
}

export const validateCampaign = async (
  campaignId: string,
): Promise<ValidationResult> => {
  const campaign = await campaignRepository.findById(campaignId)

  if (!campaign) {
    return {
      isReady: false,
      checks: [],
      missingRequirements: ['Campaign not found'],
    }
  }

  const checks: ValidationCheck[] = []
  const missingRequirements: string[] = []

  // Check campaign name
  if (campaign.name && campaign.name.trim()) {
    checks.push({
      id: 'name',
      label: 'Campaign name is set',
      status: 'pass',
    })
  } else {
    checks.push({
      id: 'name',
      label: 'Campaign name is set',
      status: 'fail',
      message: 'Please set a campaign name',
    })
    missingRequirements.push('Campaign name')
  }

  // Check list assignment
  if (campaign.listId && campaign.leadCount && campaign.leadCount > 0) {
    checks.push({
      id: 'leads',
      label: 'Leads are imported',
      status: 'pass',
    })
  } else if (campaign.listId) {
    checks.push({
      id: 'leads',
      label: 'Leads are imported',
      status: 'warning',
      message: 'List assigned but no leads found',
    })
  } else {
    checks.push({
      id: 'leads',
      label: 'Leads are imported',
      status: 'fail',
      message: 'Please import leads or select a list',
    })
    missingRequirements.push('Lead list')
  }

  // Check sequences
  const sequences = campaign.sequences || []
  if (sequences.length > 0) {
    checks.push({
      id: 'sequences',
      label: 'At least one sequence step',
      status: 'pass',
    })

    // Check all subjects and bodies
    const allComplete = sequences.every((seq) =>
      seq.variants.every((v) => v.subject?.trim() && v.body?.trim()),
    )

    if (allComplete) {
      checks.push({
        id: 'content',
        label: 'All email content is complete',
        status: 'pass',
      })
    } else {
      checks.push({
        id: 'content',
        label: 'All email content is complete',
        status: 'fail',
        message: 'Some email subjects or bodies are empty',
      })
      missingRequirements.push('Complete email content')
    }
  } else {
    checks.push({
      id: 'sequences',
      label: 'At least one sequence step',
      status: 'fail',
      message: 'Add at least one email step',
    })
    missingRequirements.push('Email sequences')
  }

  // Check inboxes
  const inboxCount = campaign.inboxCount || 0
  if (inboxCount > 0) {
    checks.push({
      id: 'inboxes',
      label: 'Sender accounts selected',
      status: 'pass',
    })
  } else {
    checks.push({
      id: 'inboxes',
      label: 'Sender accounts selected',
      status: 'fail',
      message: 'Select at least one sender account',
    })
    missingRequirements.push('Sender accounts')
  }

  // Check schedule
  const schedule =
    typeof campaign.schedule === 'string'
      ? JSON.parse(campaign.schedule)
      : campaign.schedule
  if (schedule?.sendingDays?.length > 0) {
    checks.push({
      id: 'schedule',
      label: 'Schedule configured',
      status: 'pass',
    })
  } else {
    checks.push({
      id: 'schedule',
      label: 'Schedule configured',
      status: 'warning',
      message: 'No sending days selected',
    })
  }

  const isReady = checks.every(
    (c) => c.status === 'pass' || c.status === 'warning',
  )

  return {
    isReady,
    checks,
    missingRequirements,
  }
}

// =====================
// Campaign Import
// =====================

interface ImportSettings {
  skipDuplicatesWithinList?: boolean
  skipDuplicatesGlobally?: boolean
  skipBlockedEmails?: boolean
  skipUnsubscribedEmails?: boolean
}

interface ImportResult {
  listId: string
  importedCount: number
  duplicateCount: number
  errorCount: number
  errors: { row: number; error: string }[]
}

export const importLeadsForCampaign = async (
  campaignId: string,
  organizationId: string,
  fileName: string,
  fileContent: string,
  columnMapping: Record<string, string>,
  importSettings: ImportSettings,
): Promise<ImportResult> => {
  const campaign = await campaignRepository.findById(campaignId)
  if (!campaign) {
    throw new Error('Campaign not found')
  }

  // Parse CSV content
  const lines = fileContent.split('\n').filter((line) => line.trim())
  if (lines.length < 2) {
    throw new Error('CSV file must have at least a header and one data row')
  }

  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''))

  // Find email column
  const emailColumn = Object.entries(columnMapping).find(
    ([, field]) => field === 'email',
  )?.[0]
  if (!emailColumn) {
    throw new Error('Email column mapping is required')
  }

  const emailIndex = headers.indexOf(emailColumn)
  if (emailIndex === -1) {
    throw new Error('Email column not found in CSV')
  }

  // Create a new list for this campaign
  const listName = `${campaign.name} - ${fileName.replace('.csv', '')}`
  const list = await db
    .insertInto('list')
    .values({
      id: crypto.randomUUID(),
      organizationId,
      name: listName,
      description: `Imported from ${fileName}`,
      leadCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returningAll()
    .executeTakeFirstOrThrow()

  let importedCount = 0
  let duplicateCount = 0
  const errors: { row: number; error: string }[] = []

  // Get blocked and unsubscribed emails if needed
  let blockedEmails = new Set<string>()
  let unsubscribedEmails = new Set<string>()

  if (importSettings.skipBlockedEmails) {
    const blocked = await db
      .selectFrom('block_list_entry')
      .where('organizationId', '=', organizationId)
      .select('value')
      .execute()
    blockedEmails = new Set(blocked.map((b) => b.value.toLowerCase()))
  }

  if (importSettings.skipUnsubscribedEmails) {
    const unsub = await db
      .selectFrom('unsubscribe_entry')
      .where('organizationId', '=', organizationId)
      .select('email')
      .execute()
    unsubscribedEmails = new Set(unsub.map((u) => u.email.toLowerCase()))
  }

  // Track seen emails for deduplication
  const seenEmails = new Set<string>()

  // Process each row
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i]
    const values = row.split(',').map((v) => v.trim().replace(/^"|"$/g, ''))
    const email = values[emailIndex]?.toLowerCase()

    if (!email || !email.includes('@')) {
      errors.push({ row: i + 1, error: 'Invalid or missing email' })
      continue
    }

    // Check blocklist
    if (importSettings.skipBlockedEmails && blockedEmails.has(email)) {
      duplicateCount++
      continue
    }

    // Check unsubscribed
    if (
      importSettings.skipUnsubscribedEmails &&
      unsubscribedEmails.has(email)
    ) {
      duplicateCount++
      continue
    }

    // Check duplicates within import
    if (importSettings.skipDuplicatesWithinList && seenEmails.has(email)) {
      duplicateCount++
      continue
    }

    seenEmails.add(email)

    // Build lead data
    const leadData: Record<string, string> = { email }
    for (const [header, field] of Object.entries(columnMapping)) {
      if (field !== 'skip' && field !== 'email') {
        const idx = headers.indexOf(header)
        if (idx !== -1 && values[idx]) {
          leadData[field] = values[idx]
        }
      }
    }

    try {
      // Create lead
      await db
        .insertInto('lead')
        .values({
          id: crypto.randomUUID(),
          organizationId,
          listId: list.id,
          email: leadData.email,
          firstName: leadData.firstName || null,
          lastName: leadData.lastName || null,
          company: leadData.company || null,
          phone: leadData.phone || null,
          website: leadData.website || null,
          location: leadData.location || null,
          status: 'active',
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .execute()

      importedCount++
    } catch (err) {
      errors.push({ row: i + 1, error: (err as Error).message })
    }
  }

  // Update list lead count
  await db
    .updateTable('list')
    .set({ leadCount: importedCount, updatedAt: new Date() })
    .where('id', '=', list.id)
    .execute()

  // Assign list to campaign
  await campaignRepository.update(campaignId, { listId: list.id })

  return {
    listId: list.id,
    importedCount,
    duplicateCount,
    errorCount: errors.length,
    errors: errors.slice(0, 50), // Limit errors returned
  }
}
