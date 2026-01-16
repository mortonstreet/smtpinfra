/* eslint-disable @typescript-eslint/no-explicit-any */

"use client";

import { useState } from "react";
import Image from "next/image";
import Card from '@/components/ui/card';
import Input from '@/components/ui/input';
import Button from "@/components/ui/button";
import Modal from '@/components/ui/modal';
import { toast } from "sonner";
import { useSession } from "@/lib/auth-client";
import {
  useInviteMember,
  useListOrganizationMembers,
  useListOrganizationInvitations,
  useCancelOrganizationInvitation,
  useRemoveOrganizationMember,
} from "@/hooks/api/useOrganization";
import { useActiveOrganization } from "@/lib/auth-client";

export default function TeamTab() {
  const { data: session } = useSession();
  const { data: activeOrganization } = useActiveOrganization();
  const user = session?.user;

  // Queries
  const { data: membersData, isLoading: membersLoading } = useListOrganizationMembers();
  const members = membersData?.data?.members || [];
  const { data: invitationsData, isLoading: invitationsLoading } = useListOrganizationInvitations();
  const allInvitations = invitationsData?.data || [];
  const invitations = allInvitations.filter((inv: any) => inv.status === "pending");

  // Mutations
  const inviteMemberMutation = useInviteMember();
  const cancelInvitationMutation = useCancelOrganizationInvitation();
  const removeMemberMutation = useRemoveOrganizationMember();

  // Invite member state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");

  // Modal state
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [invitationToCancel, setInvitationToCancel] = useState<string | null>(null);
  const [isRemoveMemberModalOpen, setIsRemoveMemberModalOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<{
    id: string;
    name: string;
    email: string;
  } | null>(null);

  // Check if current user is admin
  const currentUserMember = members.find((m: any) => m.userId === user?.id);
  const isAdmin = currentUserMember?.role === "admin";
  const isOwner = currentUserMember?.role === "owner";

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!inviteEmail) {
      return toast.error("Please enter an email address");
    }

    if (!activeOrganization) {
      return toast.error("No active organization selected");
    }

    inviteMemberMutation.mutate(
      { email: inviteEmail, role: inviteRole, organizationId: activeOrganization.id },
      {
        onSuccess: (result: any) => {
          if (result.error) {
            toast.error(result.error.message || "Failed to send invitation");
          } else {
            toast.success(`Invitation sent to ${inviteEmail}!`);
            setInviteEmail("");
            setInviteRole("member");
          }
        },
        onError: () => {
          toast.error("An error occurred. Please try again.");
        },
      }
    );
  };

  const handleRemoveMember = (member: any) => {
    setMemberToRemove({
      id: member.id,
      name: member.user?.name || member.user?.email || "Unknown",
      email: member.user?.email || "",
    });
    setIsRemoveMemberModalOpen(true);
  };

  const confirmRemoveMember = () => {
    if (!memberToRemove) return;

    removeMemberMutation.mutate(
      { memberIdOrEmail: memberToRemove.id },
      {
        onSuccess: (result: any) => {
          if (result.error) {
            toast.error(result.error.message || "Failed to remove member");
          } else {
            toast.success("Member removed successfully");
          }
          setIsRemoveMemberModalOpen(false);
          setMemberToRemove(null);
        },
        onError: () => {
          toast.error("Failed to remove member");
          setIsRemoveMemberModalOpen(false);
          setMemberToRemove(null);
        },
      }
    );
  };

  const handleCancelInvitation = async (invitationId: string) => {
    setInvitationToCancel(invitationId);
    setIsCancelModalOpen(true);
  };

  const confirmCancelInvitation = () => {
    if (!invitationToCancel) return;

    cancelInvitationMutation.mutate(
      { invitationId: invitationToCancel },
      {
        onSuccess: (result: any) => {
          if (result.error) {
            toast.error(result.error.message || "Failed to cancel invitation");
          } else {
            toast.success("Invitation cancelled successfully");
          }
          setIsCancelModalOpen(false);
          setInvitationToCancel(null);
        },
        onError: () => {
          toast.error("Failed to cancel invitation");
          setIsCancelModalOpen(false);
          setInvitationToCancel(null);
        },
      }
    );
  };

  return (
    <>
      <Card title="Team">
        <div className="space-y-6">
          {/* Invite New Member (Admin Only) */}
          {(isAdmin || isOwner) && (
            <>
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-foreground">
                  Invite New Member
                </h3>
                <form onSubmit={handleInviteMember} className="space-y-4">
                  <div className="flex gap-3">
                    <div className="flex-1">
                      <Input
                        placeholder="Enter email address"
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        required
                      />
                    </div>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as "member")}
                      className="px-4 py-2 border border-border rounded-lg text-sm text-foreground bg-card focus:outline-none focus:ring-2 focus:ring-[var(--color-primary)] focus:border-transparent"
                      aria-label="Member role"
                    >
                      <option value="member">Member</option>
                    </select>
                    <Button type="submit" disabled={inviteMemberMutation.isPending}>
                      Invite
                    </Button>
                  </div>
                </form>
              </div>
              <div className="border-t border-border" />
            </>
          )}

          {/* Members List */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">
              Team Members ({members.length})
            </h3>
            {membersLoading ? (
              <div className="text-center py-8 text-muted-foreground">
                Loading members...
              </div>
            ) : members.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                No members yet
              </div>
            ) : (
              <div className="space-y-2">
                {members.map((member: any) => {
                  const memberName = member.user?.name || "Unknown";
                  const memberEmail = member.user?.email || "";
                  const avatarImage = member.user?.image;
                  const avatarFallback = memberName.charAt(0).toUpperCase();

                  return (
                    <div
                      key={member.id}
                      className="flex items-center justify-between p-4 border border-border rounded-lg hover:bg-muted transition"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[var(--color-primary)] flex items-center justify-center overflow-hidden">
                          {avatarImage ? (
                            <Image
                              src={avatarImage}
                              alt={memberName}
                              width={40}
                              height={40}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-white font-semibold">
                              {avatarFallback}
                            </span>
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-foreground">{memberName}</p>
                          <p className="text-sm text-muted-foreground">{memberEmail}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`px-3 py-1 text-xs font-medium rounded-full ${
                            member.role === "admin" || member.role === "owner"
                              ? "bg-[var(--color-primary)]/10 text-[var(--color-primary)]"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {member.role}
                        </span>
                        {(isAdmin || isOwner) &&
                          member.userId !== user?.id &&
                          member.role !== "admin" &&
                          member.role !== "owner" && (
                            <button
                              onClick={() => handleRemoveMember(member)}
                              className="p-1.5 text-red-600 hover:text-red-700 hover:bg-red-50 rounded transition"
                              aria-label="Remove member"
                            >
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-5 w-5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                />
                              </svg>
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Pending Invitations */}
          {invitations.length > 0 && (
            <>
              <div className="border-t border-border" />
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Pending Invitations ({invitations.length})
                </h3>
                {invitationsLoading ? (
                  <div className="text-center py-8 text-muted-foreground">
                    Loading invitations...
                  </div>
                ) : (
                  <div className="space-y-2">
                    {invitations.map((invitation: any) => {
                      const inviteeEmail = invitation.email;
                      const avatar = inviteeEmail.charAt(0).toUpperCase();

                      return (
                        <div
                          key={invitation.id}
                          className="flex items-center justify-between p-4 border border-border rounded-lg hover:bg-muted transition"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                              <span className="text-muted-foreground font-semibold">
                                {avatar}
                              </span>
                            </div>
                            <div>
                              <p className="font-medium text-foreground">
                                {inviteeEmail}
                              </p>
                              <p className="text-sm text-muted-foreground">
                                Invited - Pending acceptance
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="px-3 py-1 text-xs font-medium rounded-full bg-yellow-100 text-yellow-700">
                              {invitation.role}
                            </span>
                            {(isAdmin || isOwner) && (
                              <button
                                onClick={() => handleCancelInvitation(invitation.id)}
                                className="text-sm text-red-600 hover:text-red-700"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </Card>

      {/* Cancel Invitation Modal */}
      <Modal
        isOpen={isCancelModalOpen}
        onClose={() => {
          setIsCancelModalOpen(false);
          setInvitationToCancel(null);
        }}
        title="Cancel Invitation"
        subtitle="Are you sure you want to cancel this invitation?"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            The invited user will no longer be able to accept this invitation.
          </p>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => {
                setIsCancelModalOpen(false);
                setInvitationToCancel(null);
              }}
            >
              No, Keep It
            </Button>
            <Button
              onClick={confirmCancelInvitation}
              disabled={cancelInvitationMutation.isPending}
            >
              Yes, Cancel Invitation
            </Button>
          </div>
        </div>
      </Modal>

      {/* Remove Member Modal */}
      <Modal
        isOpen={isRemoveMemberModalOpen}
        onClose={() => {
          setIsRemoveMemberModalOpen(false);
          setMemberToRemove(null);
        }}
        title="Remove Member"
        subtitle="Are you sure you want to remove this member?"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {memberToRemove && (
              <>
                <strong>{memberToRemove.name}</strong>
                {memberToRemove.email && ` (${memberToRemove.email})`} will be
                removed from the organization.
              </>
            )}
          </p>
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => {
                setIsRemoveMemberModalOpen(false);
                setMemberToRemove(null);
              }}
            >
              No, Keep Member
            </Button>
            <Button
              onClick={confirmRemoveMember}
              disabled={removeMemberMutation.isPending}
            >
              Yes, Remove Member
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
