"use client";

import { Page } from "@/components/dashboard/Page";
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
  GeneralSettingsTab,
  TeamTab,
  ClientsTab,
  IntegrationsTab,
  ApiKeysTab,
  BillingTab,
  AccountTab,
} from "@/components/settings";
import { useSession } from "@/lib/auth-client";
import { useActiveOrganization } from "@/lib/auth-client";
import { useListOrganizationMembers } from "@/hooks/api/useOrganization";

export default function SettingsPage() {
  const { data: session } = useSession();
  const { data: activeOrganization } = useActiveOrganization();
  const user = session?.user;

  // Get members to check user role
  const { data: membersData } = useListOrganizationMembers();
  const members = membersData?.data?.members || [];
  const currentUserMember = members.find((m: { userId: string }) => m.userId === user?.id);
  const isAdmin = currentUserMember?.role === "admin";
  const isOwner = currentUserMember?.role === "owner";
  const canManageSettings = isAdmin || isOwner;

  return (
    <Page title="Settings" subtitle="Manage your organization and account settings">
      <Tabs defaultValue="general">
        <TabsList className="w-full justify-start">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="clients">Clients</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="api-keys">API Keys</TabsTrigger>
          {canManageSettings && <TabsTrigger value="billing">Billing</TabsTrigger>}
          <TabsTrigger value="account">Account</TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          {activeOrganization ? (
            <GeneralSettingsTab />
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No organization selected
            </div>
          )}
        </TabsContent>

        <TabsContent value="team">
          {activeOrganization ? (
            <TeamTab />
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No organization selected
            </div>
          )}
        </TabsContent>

        <TabsContent value="clients">
          {activeOrganization ? (
            <ClientsTab />
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No organization selected
            </div>
          )}
        </TabsContent>

        <TabsContent value="integrations">
          {activeOrganization ? (
            <IntegrationsTab />
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No organization selected
            </div>
          )}
        </TabsContent>

        <TabsContent value="api-keys">
          {activeOrganization ? (
            <ApiKeysTab />
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              No organization selected
            </div>
          )}
        </TabsContent>

        {canManageSettings && (
          <TabsContent value="billing">
            <BillingTab />
          </TabsContent>
        )}

        <TabsContent value="account">
          <AccountTab />
        </TabsContent>
      </Tabs>
    </Page>
  );
}
