'use client';

import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Page } from '@/components/dashboard/Page';
import { CampaignsList } from '@/components/campaigns/CampaignsList';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from 'next/navigation';

export default function CampaignsPage() {
  const router = useRouter();
  const { organization } = useAuth();

  if (!organization?.id) {
    return (
      <Page title="Campaigns" subtitle="Select an organization to view campaigns">
        <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No organization selected
        </div>
      </Page>
    );
  }

  return (
    <Page title="Campaigns" subtitle="Create and manage email campaigns">
      <div className="mb-6 flex items-center justify-between">
        <div />
        <Button onClick={() => router.push('/dashboard/campaigns/new')}>
          <Plus className="mr-2 h-4 w-4" />
          New Campaign
        </Button>
      </div>

      <CampaignsList organizationId={organization.id} />
    </Page>
  );
}
