"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrganization, useOrganizationList } from '@clerk/nextjs';
import { ENDPOINTS, QUERY_KEYS } from '@/lib/config';
import { get } from '@/lib/api';
import { useActiveOrganization } from '@/hooks/useActiveOrganization';

/**
 * Organization management, backed by Clerk.
 *
 * Clerk owns organizations, memberships and invitations (it sends the invitation
 * emails), and the clerk-sync webhook mirrors each change into our own tables. The
 * return shapes here deliberately match what the Better Auth organization plugin
 * produced — `{ data: [...] }`, `{ data: { members } }` — so the consuming
 * components did not have to change.
 *
 * Ids here are Clerk ids, which is correct for Clerk-side operations. Anything
 * that queries our own tables must use `useActiveOrganization()`, which resolves
 * to a local UUID.
 */

const mapOrganization = (organization: {
  id: string;
  name: string;
  slug: string | null;
  imageUrl?: string;
}) => ({
  id: organization.id,
  name: organization.name,
  slug: organization.slug,
  logo: organization.imageUrl ?? null,
});

export function useOrganizations() {
  const { isLoaded, userMemberships } = useOrganizationList({
    userMemberships: { infinite: true },
  });

  const organizations = (userMemberships?.data ?? []).map((membership) =>
    mapOrganization(membership.organization),
  );

  return {
    data: { data: organizations },
    isLoading: !isLoaded || Boolean(userMemberships?.isLoading),
  };
}

/**
 * Create a new organization and make it active.
 *
 * The organization.created webhook creates the matching local row, so no separate
 * write to our API is needed.
 */
export function useCreateOrganization() {
  const queryClient = useQueryClient();
  const { isLoaded, createOrganization, setActive } = useOrganizationList();

  return useMutation({
    mutationFn: async (params: { name: string; slug: string }) => {
      if (!isLoaded || !createOrganization || !setActive) {
        throw new Error('Clerk is still loading. Please try again.');
      }

      const organization = await createOrganization({
        name: params.name,
        slug: params.slug,
      });
      await setActive({ organization: organization.id });
      // `error` is kept so callers that branch on it (CreateOrganizationModal)
      // behave as they did with the Better Auth plugin. Clerk throws instead, so
      // a returned result is always a success.
      return {
        data: mapOrganization(organization),
        error: null as null | { message?: string; status?: number },
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.organizations() });
      // The local row arrives via webhook, so refetch the resolved local session.
      queryClient.invalidateQueries({ queryKey: ['currentSession'] });
    },
  });
}

/**
 * Clerk validates slug uniqueness when the organization is created and returns a
 * field error there, so there is nothing to pre-check.
 */
export function useCheckSlug() {
  return useMutation({
    mutationFn: async (_slug: string) => ({ data: { status: true } }),
  });
}

export function useListOrganizationMembers() {
  const { isLoaded, memberships } = useOrganization({
    memberships: { infinite: true },
  });

  const members = (memberships?.data ?? []).map((membership) => ({
    id: membership.id,
    role: membership.role.replace(/^org:/, ''),
    userId: membership.publicUserData?.userId ?? '',
    user: {
      id: membership.publicUserData?.userId ?? '',
      name:
        [membership.publicUserData?.firstName, membership.publicUserData?.lastName]
          .filter(Boolean)
          .join(' ') || null,
      email: membership.publicUserData?.identifier ?? '',
      image: membership.publicUserData?.imageUrl ?? null,
    },
  }));

  // Consumers read `membersData?.data?.members`, matching the envelope the Better
  // Auth plugin returned.
  return {
    data: { data: { members } },
    isLoading: !isLoaded || Boolean(memberships?.isLoading),
  };
}

export function useListOrganizationInvitations() {
  const { isLoaded, invitations } = useOrganization({
    invitations: { infinite: true },
  });

  const mapped = (invitations?.data ?? []).map((invitation) => ({
    id: invitation.id,
    email: invitation.emailAddress,
    role: invitation.role.replace(/^org:/, ''),
    status: invitation.status,
  }));

  return {
    data: { data: mapped },
    isLoading: !isLoaded || Boolean(invitations?.isLoading),
  };
}

/**
 * Set the active organization.
 *
 * Switching in Clerk changes the `orgId` on the session, which the backend
 * resolves back to a local organization on the next request — so invalidating the
 * session query is what actually re-scopes the app.
 */
export function useSetActiveOrganizationMutation() {
  const queryClient = useQueryClient();
  const { isLoaded, setActive } = useOrganizationList();

  return useMutation({
    mutationFn: async (params: {
      organizationId?: string;
      organizationSlug?: string;
    }) => {
      if (!isLoaded || !setActive) {
        throw new Error('Clerk is still loading. Please try again.');
      }

      await setActive({
        organization: params.organizationId ?? params.organizationSlug,
      });
      return { data: true };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['currentSession'] });
      queryClient.invalidateQueries();
    },
  });
}

export function useInviteMember() {
  const queryClient = useQueryClient();
  const { organization } = useOrganization();

  return useMutation({
    mutationFn: async (params: {
      email: string;
      role: 'member' | 'admin' | 'owner';
      organizationId: string;
    }) => {
      if (!organization) throw new Error('No active organization.');

      // Clerk's default role set has no owner; admin is its highest role.
      const role = params.role === 'member' ? 'org:member' : 'org:admin';
      const invitation = await organization.inviteMember({
        emailAddress: params.email,
        role,
      });
      return { data: { id: invitation.id } };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.organizationInvitations(undefined),
      });
      queryClient.invalidateQueries();
    },
  });
}

export function useCancelOrganizationInvitation() {
  const queryClient = useQueryClient();
  const { organization, invitations } = useOrganization({
    invitations: { infinite: true },
  });

  return useMutation({
    mutationFn: async (params: { invitationId: string }) => {
      if (!organization) throw new Error('No active organization.');

      const invitation = (invitations?.data ?? []).find(
        (candidate) => candidate.id === params.invitationId,
      );
      if (!invitation) throw new Error('Invitation not found.');

      await invitation.revoke();
      return { data: true };
    },
    onSuccess: () => {
      invitations?.revalidate?.();
      queryClient.invalidateQueries();
    },
  });
}

export const useRemoveOrganizationMember = () => {
  const queryClient = useQueryClient();
  const { organization, memberships } = useOrganization({
    memberships: { infinite: true },
  });

  return useMutation({
    mutationFn: async (params: { memberIdOrEmail: string }) => {
      if (!organization) throw new Error('No active organization.');

      // Callers pass the Clerk user id (member.userId in the table).
      await organization.removeMember(params.memberIdOrEmail);
      return { data: true };
    },
    onSuccess: () => {
      memberships?.revalidate?.();
      queryClient.invalidateQueries();
    },
  });
};

export function useOrganizationCreditBalance() {
  // Local UUID: this one hits our own API, not Clerk.
  const { activeOrganization } = useActiveOrganization();
  const orgId = activeOrganization?.id;

  return useQuery({
    queryKey: QUERY_KEYS.organizationCreditBalance(orgId),
    queryFn: async () => {
      const result = await get<{ balance: number }>(
        ENDPOINTS.ORGANIZATION.CREDIT_BALANCE(orgId!),
      );
      return result.balance;
    },
    enabled: !!orgId,
  });
}
