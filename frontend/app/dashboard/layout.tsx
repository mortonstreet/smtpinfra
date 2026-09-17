// app/dashboard/layout.tsx
"use client";
import { authClient, useSession, signOut } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useOrganizations } from "@/hooks/api/useOrganization";
import CreateOrganizationModal from "@/components/organization/CreateOrganizationModal";
import { InfrastructureAlertModal } from "@/components/dashboard/InfrastructureAlertModal";
import { useActiveOrganization } from "@/hooks/useActiveOrganization";
import { themeConfig } from "@/theme.config";
import {
  SidebarLayout,
  TopnavWithSidebarLayout,
  SidebarWithTopbarLayout,
} from "@/components/layouts";

const layoutMap = {
  sidebar: SidebarLayout,
  topnavWithSidebar: TopnavWithSidebarLayout,
  sidebarWithTopbar: SidebarWithTopbarLayout,
} as const;

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [manualShowCreateModal, setManualShowCreateModal] = useState(false);
  const [modalAllowClose, setModalAllowClose] = useState(false);
  const { isLoading: isLoadingOrgs } = useOrganizations();
  const { data: organizations } = useOrganizations();
  const { activeOrganization } = useActiveOrganization();

  // Derive whether to show modal from data
  const hasNoOrgs = authChecked && !isLoadingOrgs && session && organizations?.data?.length === 0;
  const showCreateModal = hasNoOrgs || manualShowCreateModal;

  // Do a single definitive server-side session check on mount instead of relying
  // on the atom store's initial state (which starts as null, causing a redirect loop).
  useEffect(() => {
    authClient.getSession().then(({ data }) => {
      if (!data?.session) {
        toast.error("Please login to access the dashboard");
        router.push("/login");
      } else {
        setAuthChecked(true);
      }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!authChecked) {
    return (
      <div className="min-h-screen grid place-items-center bg-background">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!session) {
    return null;
  }

  const handleLogout = async () => {
    await signOut();
    router.push("/login");
  };

  const handleCreateSuccess = () => {
    setManualShowCreateModal(false);
  };

  const handleOpenCreateOrg = () => {
    setModalAllowClose(true);
    setManualShowCreateModal(true);
  };

  // Select layout from config
  const LayoutComponent = layoutMap[themeConfig.layout] ?? layoutMap.sidebar;

  return (
    <>
      <LayoutComponent
        onLogout={handleLogout}
        onOpenCreateOrg={handleOpenCreateOrg}
      >
        {children}
      </LayoutComponent>

      <CreateOrganizationModal
        isOpen={showCreateModal}
        onClose={hasNoOrgs ? () => {} : () => setManualShowCreateModal(false)}
        onSuccess={handleCreateSuccess}
        allowClose={modalAllowClose || !hasNoOrgs}
      />

      {/* Deliverability problems are invisible in the sending platform's own
          dashboard, so they get surfaced here on login instead. */}
      {activeOrganization?.id && !showCreateModal && (
        <InfrastructureAlertModal organizationId={activeOrganization.id} />
      )}
    </>
  );
}
