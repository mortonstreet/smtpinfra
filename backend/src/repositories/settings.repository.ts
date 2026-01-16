import { db } from '@/lib/db'
import { WorkspaceSettings, WorkspaceSettingsSchema } from '@shared/types/src'

export const getSettings = async (
  organizationId: string,
): Promise<WorkspaceSettings> => {
  const org = await db
    .selectFrom('organization')
    .where('id', '=', organizationId)
    .select(['settings'])
    .executeTakeFirstOrThrow()

  // Parse and validate settings, using defaults for missing fields
  const settings = org.settings ? JSON.parse(org.settings as string) : {}
  return WorkspaceSettingsSchema.parse(settings)
}

export const updateSettings = async (
  organizationId: string,
  settings: Partial<WorkspaceSettings>,
): Promise<WorkspaceSettings> => {
  // Get current settings
  const current = await getSettings(organizationId)

  // Merge with new settings
  const merged = {
    ...current,
    ...settings,
    defaultSendingWindow: {
      ...current.defaultSendingWindow,
      ...settings.defaultSendingWindow,
    },
  }

  // Validate the merged settings
  const validated = WorkspaceSettingsSchema.parse(merged)

  // Update in database
  await db
    .updateTable('organization')
    .set({ settings: JSON.stringify(validated) })
    .where('id', '=', organizationId)
    .execute()

  return validated
}
