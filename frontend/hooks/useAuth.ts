import { useActiveOrganization, useSession } from '@/lib/auth-client';

/**
 * Hook that provides authentication state and organization info
 */
export function useAuth() {
  const { data: session, isPending: isSessionLoading } = useSession();
  const { data: activeOrg, isPending: isOrgLoading } = useActiveOrganization();

  return {
    user: session?.user ?? null,
    organization: activeOrg ?? null,
    isLoading: isSessionLoading || isOrgLoading,
    isAuthenticated: !!session?.user,
  };
}
