'use client';

import { useAuth } from '@/hooks/useAuth';
import { CampaignWizard } from '@/components/campaigns/wizard';
import { Loader2 } from 'lucide-react';

export default function NewCampaignPage() {
  const { organization, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!organization?.id) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold">No Organization Selected</h2>
          <p className="mt-2 text-muted-foreground">
            Please select an organization to create a campaign.
          </p>
        </div>
      </div>
    );
  }

  return <CampaignWizard organizationId={organization.id} />;
}
