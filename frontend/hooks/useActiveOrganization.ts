import { useActiveOrganization as useActiveOrganizationClient } from '@/lib/auth-client';

/**
 * Hook that provides the active organization
 */
export function useActiveOrganization() {
  const { data: activeOrganization, isPending, error } = useActiveOrganizationClient();

  return {
    activeOrganization: activeOrganization ?? null,
    isLoading: isPending,
    error,
  };
}
