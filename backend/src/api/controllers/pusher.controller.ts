import { AuthRequestHandler } from '@/types/handlers'
import { authorizeChannel } from '@/clients/pusher.client'
import {
  privateUserChannelPrefix,
  privateOrgChannelPrefix,
  PusherAuthRequest,
} from '@shared/types/src'
import * as organizationRepository from '@/repositories/organization.repository'

export const authChannel: AuthRequestHandler<PusherAuthRequest> = async (
  req,
  res,
) => {
  const { socket_id, channel_name } = req.validated
  const user = req.user

  // Handle private-user-{userId} channels
  if (channel_name.startsWith(privateUserChannelPrefix)) {
    const channelUserId = channel_name.replace(privateUserChannelPrefix, '')
    if (channelUserId !== user.id) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const authResponse = authorizeChannel(socket_id, channel_name)
    res.json(authResponse)
    return
  }

  // Handle private-org-{orgId} channels
  if (channel_name.startsWith(privateOrgChannelPrefix)) {
    const channelOrgId = channel_name.replace(privateOrgChannelPrefix, '')

    // Check if user is a member of this organization
    const member = await organizationRepository.findMember(
      channelOrgId,
      user.id,
    )
    if (!member) {
      res.status(403).json({ error: 'Forbidden' })
      return
    }

    const authResponse = authorizeChannel(socket_id, channel_name)
    res.json(authResponse)
    return
  }

  res.status(403).json({ error: 'Invalid channel' })
}
