/* eslint-disable @typescript-eslint/no-explicit-any */

"use client";

import Card from '@/components/ui/card';
import Button from "@/components/ui/button";
import { toast } from "sonner";
import { useActiveOrganization } from "@/lib/auth-client";
import {
  useCreateCheckoutSession,
  useOrganizationSubscription,
  useCreatePortalSession,
} from "@/hooks/api/useStripe";
import { useOrganizationCreditBalance } from "@/hooks/api/useOrganization";
import { STRIPE_PLANS } from "@shared/types/src";

export default function BillingTab() {
  const { data: activeOrganization } = useActiveOrganization();

  // Stripe
  const createCheckoutSession = useCreateCheckoutSession();
  const createPortalSession = useCreatePortalSession();
  const { data: subscription, isLoading: subscriptionLoading } =
    useOrganizationSubscription(activeOrganization?.id);
  const { data: creditBalance, isLoading: creditBalanceLoading } =
    useOrganizationCreditBalance();

  const handleUpgrade = async () => {
    if (!activeOrganization) {
      toast.error("No active organization");
      return;
    }

    const proPlan = STRIPE_PLANS[0];
    createCheckoutSession.mutate(
      { planName: proPlan.name, organizationId: activeOrganization.id },
      {
        onSuccess: (data: any) => {
          if (data?.error) {
            toast.error(data.error.message || "Failed to create checkout session");
          } else if (data?.data?.url) {
            window.location.href = data.data.url;
          }
        },
        onError: () => {
          toast.error("Failed to start checkout");
        },
      }
    );
  };

  const handleManageBilling = async () => {
    if (!activeOrganization) {
      toast.error("No active organization");
      return;
    }

    createPortalSession.mutate(
      { organizationId: activeOrganization.id },
      {
        onSuccess: (data: any) => {
          if (data?.error) {
            toast.error(data.error.message || "Failed to open billing portal");
          } else if (data?.data?.url) {
            window.location.href = data.data.url;
          }
        },
        onError: () => {
          toast.error("Failed to open billing portal");
        },
      }
    );
  };

  return (
    <Card title="Billing">
      <div className="space-y-6">
        {subscriptionLoading ? (
          <div className="text-sm text-muted-foreground">Loading subscription...</div>
        ) : subscription ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between p-4 bg-gradient-to-r from-[var(--color-primary)]/5 to-[var(--color-primary)]/10 rounded-lg border border-[var(--color-primary)]/20">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-[var(--color-primary)] rounded-lg flex items-center justify-center">
                  <svg
                    className="w-6 h-6 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z"
                    />
                  </svg>
                </div>
                <div>
                  <p className="font-semibold text-foreground">
                    {subscription.plan.charAt(0).toUpperCase() +
                      subscription.plan.slice(1)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {subscription.status === "active" ? "Active" : subscription.status}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                onClick={handleManageBilling}
                disabled={createPortalSession.isPending}
              >
                Manage Billing
              </Button>
            </div>

            {/* Credits */}
            <div className="p-4 bg-muted rounded-lg border border-border">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
                    <svg
                      className="w-6 h-6 text-green-600"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <div>
                    <p className="font-semibold text-foreground">Credits</p>
                    <p className="text-sm text-muted-foreground">
                      Available credits for operations
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  {creditBalanceLoading ? (
                    <p className="text-2xl font-bold text-muted-foreground">...</p>
                  ) : (
                    <p className="text-2xl font-bold text-green-600">
                      {creditBalance ?? 0}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">credits remaining</p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 bg-muted rounded-lg border border-border">
              <div className="flex items-center justify-between">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    Currently on: Free Plan
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Upgrade to Pro to unlock premium features
                  </p>
                </div>
                <Button
                  onClick={handleUpgrade}
                  disabled={createCheckoutSession.isPending}
                >
                  Upgrade to Pro
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
