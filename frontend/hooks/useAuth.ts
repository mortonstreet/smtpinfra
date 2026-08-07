import { useCurrentSession } from './useCurrentSession';

/**
 * Hook that provides authentication state and organization info.
 *
 * Backed by Clerk via [useCurrentSession]; the return shape is unchanged from the
 * Better Auth version so existing consumers keep working.
 */
export function useAuth() {
  const { user, organization, isLoading, isSignedIn } = useCurrentSession();

  return {
    user,
    organization,
    isLoading,
    isAuthenticated: isSignedIn && !!user,
  };
}
