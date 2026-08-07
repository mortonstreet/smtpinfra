import { createAuthClient } from "better-auth/react";
import { organizationClient, emailOTPClient } from "better-auth/client/plugins"
import { stripeClient } from "@better-auth/stripe/client"
import { adminClient } from "better-auth/client/plugins"
import { env } from "./config";
import { useCurrentSession } from "@/hooks/useCurrentSession";

/**
 * Migration seam for the Better Auth -> Clerk cutover.
 *
 * `useSession` and `useActiveOrganization` are re-implemented on Clerk but keep
 * Better Auth's return envelopes (`{ data, isPending }`), because ~30 components
 * and hooks import them directly from this module. Shimming here converts all of
 * them at once instead of touching every call site, and lets the remaining
 * Better-Auth-only surfaces (billing, admin) keep compiling while they are ported.
 *
 * New code should prefer `@/hooks/useAuth` and `@/hooks/useActiveOrganization`.
 */

export const authClient = createAuthClient({
  plugins: [
    organizationClient(),
    stripeClient({
      subscription: true,
    }),
    adminClient(),
    emailOTPClient(),
  ],
  baseURL: env.API_URL.toString() + "/auth",
  fetchOptions: {
    credentials: "include",
  }
});

/**
 * Clerk-backed replacement. `data.session.activeOrganizationId` is preserved
 * because callers use it to scope queries; it holds the local organization UUID,
 * not a Clerk id.
 */
export const useSession = () => {
  const { user, organization, isLoading, isSignedIn } = useCurrentSession();

  return {
    data:
      isSignedIn && user
        ? {
            user,
            session: {
              userId: user.id,
              activeOrganizationId: organization?.id ?? null,
            },
          }
        : null,
    isPending: isLoading,
    error: null,
  };
};

/** Clerk-backed replacement returning the *local* organization row. */
export const useActiveOrganization = () => {
  const { organization, isLoading } = useCurrentSession();

  return {
    data: organization,
    isPending: isLoading,
    error: null,
  };
};

// Still Better Auth: these back billing, admin and the invitation flow, which
// have not been ported yet.
export const {
  signIn,
  signUp,
  signOut,
  sendVerificationEmail,
  organization,
  subscription,
  admin,
} = authClient;
