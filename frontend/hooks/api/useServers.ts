"use client";

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useActiveOrganization } from '@/lib/auth-client';
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config';
import { get, post, patch, del } from '@/lib/api';

// Types
interface SmtpConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  secure?: boolean;
  tls?: boolean;
}

interface ImapConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  secure?: boolean;
  tls?: boolean;
}

interface SshConfig {
  host?: string;
  port: number;
}

export interface Server {
  id: string;
  organizationId: string;
  name: string;
  hostname: string;
  ipAddress: string;
  provider?: string;
  status: string;
  smtpConfig: SmtpConfig | string;
  imapConfig?: ImapConfig | string | null;
  sshConfig?: SshConfig | string | null;
  lastCheckedAt?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  ipCount?: number;
  domainCount?: number;
  inboxCount?: number;
}

export interface Domain {
  id: string;
  organizationId: string;
  serverId: string;
  name: string;
  dnsRecords: Record<string, unknown> | string;
  dnsStatus: Record<string, unknown> | string;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
  inboxCount?: number;
}

export interface Inbox {
  id: string;
  organizationId: string;
  serverId: string;
  domainId: string;
  email: string;
  displayName: string;
  smtpCredentials: Record<string, unknown> | string;
  imapCredentials?: Record<string, unknown> | string | null;
  status: string;
  warmupConfig?: Record<string, unknown> | string | null;
  sendingLimits: Record<string, unknown> | string;
  stats: Record<string, unknown> | string;
  createdAt: string;
  updatedAt: string;
  domainName?: string;
  serverName?: string;
}

interface CreateServerData {
  name: string;
  hostname: string;
  ipAddress: string;
  provider?: string;
  smtpConfig: SmtpConfig;
  imapConfig?: ImapConfig;
  sshConfig?: SshConfig;
}

interface UpdateServerData {
  name?: string;
  hostname?: string;
  ipAddress?: string;
  provider?: string;
  smtpConfig?: SmtpConfig;
  imapConfig?: ImapConfig;
  sshConfig?: SshConfig;
}

interface CreateDomainData {
  serverId: string;
  name: string;
  dnsRecords?: Record<string, unknown>;
}

interface UpdateDomainData {
  dnsRecords?: Record<string, unknown>;
}

interface CreateInboxData {
  serverId: string;
  domainId: string;
  email: string;
  displayName: string;
  smtpCredentials: {
    username: string;
    password: string;
  };
  imapCredentials?: {
    username: string;
    password: string;
  };
  sendingLimits?: {
    dailyLimit: number;
    hourlyLimit: number;
    minDelay: number;
    maxDelay: number;
  };
  warmupConfig?: {
    enabled: boolean;
    dailyTarget: number;
  };
}

interface UpdateInboxData {
  displayName?: string;
  smtpCredentials?: {
    username: string;
    password: string;
  };
  imapCredentials?: {
    host: string;
    port: number;
    user: string;
    password: string;
    tls?: boolean;
  };
  status?: 'active' | 'paused' | 'disabled';
  sendingLimits?: {
    dailyLimit: number;
    hourlyLimit: number;
    minDelay: number;
    maxDelay: number;
  };
  warmupConfig?: {
    enabled: boolean;
    dailyTarget: number;
    currentDay?: number;
    startDate?: string;
  };
}

// Servers hooks
export function useServers() {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.servers(orgId),
    queryFn: async () => {
      const result = await get<{ servers: Server[] }>(ENDPOINTS.SERVERS.LIST(orgId!));
      return result.servers ?? [];
    },
    enabled: !!orgId,
  });
}

export function useServer(serverId?: string) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.server(orgId, serverId),
    queryFn: async () => {
      const result = await get<{ server: Server }>(ENDPOINTS.SERVERS.GET(orgId!, serverId!));
      if (!result.server) {
        throw new Error('Server not found');
      }
      return result.server;
    },
    enabled: !!orgId && !!serverId,
  });
}

export function useCreateServer() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (data: CreateServerData) => {
      const result = await post<{ server: Server }>(ENDPOINTS.SERVERS.CREATE(orgId!), data);
      return result.server;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
    },
  });
}

export function useUpdateServer() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async ({ serverId, data }: { serverId: string; data: UpdateServerData }) => {
      const result = await patch<{ server: Server }>(ENDPOINTS.SERVERS.UPDATE(orgId!, serverId), data);
      return result.server;
    },
    onSuccess: (_, { serverId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.server(orgId, serverId) });
    },
  });
}

export function useDeleteServer() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (serverId: string) => {
      await del(ENDPOINTS.SERVERS.DELETE(orgId!, serverId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
    },
  });
}

export function useTestServerConnection() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (serverId: string) => {
      const result = await post<{
        server: Server;
        connected: boolean;
        error?: string;
        responseTime?: number;
      }>(ENDPOINTS.SERVERS.TEST(orgId!, serverId));
      return result;
    },
    onSuccess: (_, serverId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.server(orgId, serverId) });
    },
  });
}

// Domains hooks
export function useDomains(serverId?: string) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.domains(orgId, serverId),
    queryFn: async () => {
      const result = await get<{ domains: Domain[] }>(ENDPOINTS.DOMAINS.LIST(orgId!, serverId));
      return result.domains;
    },
    enabled: !!orgId,
  });
}

export function useDomain(domainId?: string) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.domain(orgId, domainId),
    queryFn: async () => {
      const result = await get<{ domain: Domain }>(ENDPOINTS.DOMAINS.GET(orgId!, domainId!));
      return result.domain;
    },
    enabled: !!orgId && !!domainId,
  });
}

export function useCreateDomain() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (data: CreateDomainData) => {
      const result = await post<{ domain: Domain }>(ENDPOINTS.DOMAINS.CREATE(orgId!), data);
      return result.domain;
    },
    onSuccess: (_, { serverId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId, serverId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
    },
  });
}

export function useUpdateDomain() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async ({ domainId, data }: { domainId: string; data: UpdateDomainData }) => {
      const result = await patch<{ domain: Domain }>(ENDPOINTS.DOMAINS.UPDATE(orgId!, domainId), data);
      return result.domain;
    },
    onSuccess: (_, { domainId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domain(orgId, domainId) });
    },
  });
}

export function useDeleteDomain() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (domainId: string) => {
      await del(ENDPOINTS.DOMAINS.DELETE(orgId!, domainId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
    },
  });
}

export function useVerifyDomainDns() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (domainId: string) => {
      const result = await post<{ domain: Domain }>(ENDPOINTS.DOMAINS.VERIFY(orgId!, domainId));
      return result.domain;
    },
    onSuccess: (_, domainId) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domain(orgId, domainId) });
    },
  });
}

// Inboxes hooks
export function useInboxes(serverId?: string, domainId?: string) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.inboxes(orgId, serverId, domainId),
    queryFn: async () => {
      const result = await get<{ inboxes: Inbox[] }>(ENDPOINTS.INBOXES.LIST(orgId!, serverId, domainId));
      return result.inboxes;
    },
    enabled: !!orgId,
  });
}

export function useInbox(inboxId?: string) {
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useQuery({
    queryKey: QUERY_KEYS.inbox(orgId, inboxId),
    queryFn: async () => {
      const result = await get<{ inbox: Inbox }>(ENDPOINTS.INBOXES.GET(orgId!, inboxId!));
      return result.inbox;
    },
    enabled: !!orgId && !!inboxId,
  });
}

export function useCreateInbox() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (data: CreateInboxData) => {
      const result = await post<{ inbox: Inbox }>(ENDPOINTS.INBOXES.CREATE(orgId!), data);
      return result.inbox;
    },
    onSuccess: (_, { serverId, domainId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId, serverId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId, serverId, domainId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxes(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.mailboxesStats(orgId) });
    },
  });
}

export function useUpdateInbox() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async ({ inboxId, data }: { inboxId: string; data: UpdateInboxData }) => {
      const result = await patch<{ inbox: Inbox }>(ENDPOINTS.INBOXES.UPDATE(orgId!, inboxId), data);
      return result.inbox;
    },
    onSuccess: (_, { inboxId }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inbox(orgId, inboxId) });
    },
  });
}

export function useDeleteInbox() {
  const queryClient = useQueryClient();
  const activeOrganization = useActiveOrganization();
  const orgId = activeOrganization?.data?.id;

  return useMutation({
    mutationFn: async (inboxId: string) => {
      await del(ENDPOINTS.INBOXES.DELETE(orgId!, inboxId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inboxes(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.servers(orgId) });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.domains(orgId) });
    },
  });
}
