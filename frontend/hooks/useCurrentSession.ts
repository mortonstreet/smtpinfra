import { useQuery } from '@tanstack/react-query';
import { useAuth as useClerkAuth } from '@clerk/nextjs';
import { get } from '@/lib/api';
import type { DBOrganization, DBUser } from '@shared/types/src';

export type CurrentSession = {
  user: DBUser | null;
  organization: DBOrganization | null;
};

/**
 * Source of truth for "who am I" in *local* ids.
 *
 * Clerk only knows its own user/org ids, but every org-scoped call passes
 * organizationId into queries against our own tables, so the mapping has to come
 * from the backend. Keyed on the Clerk user and org so switching either one
 * refetches instead of serving another account's row.
 */
export function useCurrentSession() {
  const { isLoaded, isSignedIn, userId, orgId } = useClerkAuth();

  const query = useQuery<CurrentSession>({
    queryKey: ['currentSession', userId ?? null, orgId ?? null],
    queryFn: () => get<CurrentSession>('/user/session'),
    enabled: isLoaded && isSignedIn,
    staleTime: 60 * 1000,
  });

  return {
    user: query.data?.user ?? null,
    organization: query.data?.organization ?? null,
    // Clerk still resolving, or signed in but the local row has not arrived yet.
    isLoading: !isLoaded || (isSignedIn && query.isPending),
    isSignedIn: isLoaded && Boolean(isSignedIn),
    error: query.error,
  };
}
