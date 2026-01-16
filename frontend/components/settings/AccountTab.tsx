/* eslint-disable @typescript-eslint/no-explicit-any */

"use client";

import { useState } from "react";
import Card from '@/components/ui/card';
import Input from '@/components/ui/input';
import Button from "@/components/ui/button";
import { toast } from "sonner";
import { useSession } from "@/lib/auth-client";
import { useHasPasswordAuth } from "@/hooks/api/useUser";
import { useChangePassword } from "@/hooks/api/useAuth";

export default function AccountTab() {
  const { data: session } = useSession();
  const user = session?.user;

  // Check if user has password authentication (email/password login)
  const hasPasswordAuth = useHasPasswordAuth();

  // Mutations
  const changePasswordMutation = useChangePassword();

  // Password change state
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!oldPassword || !newPassword || !confirmPassword) {
      return toast.error("Please fill in all password fields");
    }

    if (newPassword.length < 8) {
      return toast.error("New password must be at least 8 characters");
    }

    if (newPassword !== confirmPassword) {
      return toast.error("Passwords do not match");
    }

    changePasswordMutation.mutate(
      { currentPassword: oldPassword, newPassword },
      {
        onSuccess: (result: any) => {
          if (result.error) {
            toast.error(result.error.message || "Failed to change password");
          } else {
            toast.success("Password changed successfully!");
            setOldPassword("");
            setNewPassword("");
            setConfirmPassword("");
          }
        },
        onError: () => {
          toast.error("An error occurred. Please try again.");
        },
      }
    );
  };

  return (
    <Card title="Account">
      <div className="space-y-6">
        {/* Account Information */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-foreground">Profile</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Name
              </label>
              <p className="text-foreground">{user?.name || "N/A"}</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Email
              </label>
              <p className="text-foreground">{user?.email || "N/A"}</p>
            </div>
          </div>
        </div>

        {/* Change Password - Only for email/password users */}
        {hasPasswordAuth && (
          <>
            <div className="border-t border-border" />
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-foreground">
                Change Password
              </h3>
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Current Password"
                    type="password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    required
                  />
                  <Input
                    label="New Password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  <Input
                    label="Confirm New Password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={changePasswordMutation.isPending}>
                    Update Password
                  </Button>
                </div>
              </form>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
