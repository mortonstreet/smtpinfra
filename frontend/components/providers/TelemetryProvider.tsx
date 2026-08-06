"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { useActiveOrganization, useSession } from "@/lib/auth-client";

const isPostHogConfigured = Boolean(
  process.env.NEXT_PUBLIC_POSTHOG_ENABLED === "true" &&
    (process.env.NEXT_PUBLIC_POSTHOG_KEY ||
      process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN),
);

export function TelemetryProvider() {
  const { data: session, isPending: isSessionPending } = useSession();
  const { data: activeOrganization } = useActiveOrganization();

  useEffect(() => {
    if (isSessionPending) return;

    const user = session?.user;
    if (!user?.id) {
      Sentry.setUser(null);
      if (isPostHogConfigured) {
        posthog.reset();
      }
      return;
    }

    Sentry.setUser({
      id: user.id,
      email: user.email ?? undefined,
      username: user.name ?? undefined,
    });

    if (isPostHogConfigured) {
      posthog.identify(user.id, {
        email: user.email ?? undefined,
        name: user.name ?? undefined,
      });
    }
  }, [isSessionPending, session?.user]);

  useEffect(() => {
    const organizationId = activeOrganization?.id;

    if (!organizationId) {
      Sentry.setContext("organization", null);
      Sentry.setTag("organization_id", "");
      return;
    }

    Sentry.setTag("organization_id", organizationId);
    Sentry.setContext("organization", {
      id: organizationId,
      name: activeOrganization.name,
      slug: activeOrganization.slug,
    });

    if (isPostHogConfigured) {
      posthog.group("organization", organizationId, {
        name: activeOrganization.name,
        slug: activeOrganization.slug,
      });
    }
  }, [activeOrganization]);

  return null;
}
