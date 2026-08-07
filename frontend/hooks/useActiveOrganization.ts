import { useCurrentSession } from './useCurrentSession';

/**
 * Hook that provides the active organization.
 *
 * The organization is resolved server-side from the active Clerk organization, so
 * `activeOrganization.id` stays a local UUID — the ~25 query hooks that pass it
 * as organizationId keep working untouched.
 */
export function useActiveOrganization() {
  const { organization, isLoading, error } = useCurrentSession();

  return {
    activeOrganization: organization,
    isLoading,
    error,
  };
}
