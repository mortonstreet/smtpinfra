// app/dashboard/layout.tsx
"use client";
import { useAuth as useClerkAuth, useClerk } from "@clerk/nextjs";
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
  const { isLoaded, isSignedIn } = useClerkAuth();
  const { signOut } = useClerk();
  const router = useRouter();
  const [manualShowCreateModal, setManualShowCreateModal] = useState(false);
  const [modalAllowClose, setModalAllowClose] = useState(false);
  const { isLoading: isLoadingOrgs } = useOrganizations();
  const { data: organizations } = useOrganizations();
  const { activeOrganization } = useActiveOrganization();

  // Derive whether to show modal from data
  const hasNoOrgs = isSignedIn && !isLoadingOrgs && organizations?.data?.length === 0;
  const showCreateModal = hasNoOrgs || manualShowCreateModal;

  // Clerk resolves the session itself, so this is just the redirect for the case
  // where middleware was bypassed (e.g. a client-side navigation after sign-out).
  useEffect(() => {
    if (isLoaded && !isSignedIn) {
      toast.error("Please login to access the dashboard");
      router.push("/login");
    }
  }, [isLoaded, isSignedIn, router]);

  if (!isLoaded) {
    return (
      <div className="min-h-screen grid place-items-center bg-background">
        <div className="text-muted-foreground">Loading...</div>
      </div>
    );
  }

  if (!isSignedIn) {
    return null;
  }

  const handleLogout = async () => {
    await signOut({ redirectUrl: "/login" });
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
