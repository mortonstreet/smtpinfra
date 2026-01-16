"use client";

import { useLeadWithActivity, useUpdateLead, useAddTags, useRemoveTags } from "@/hooks/api/useLists";
import { Modal } from '@/components/ui/modal';
import { Input } from '@/components/ui/input';
import { useState } from "react";
import { formatDistanceToNow, format } from "date-fns";
import { toast } from "sonner";
import {
  Phone,
  Building,
  Globe,
  MapPin,
  Tag,
  Clock,
  Activity,
  X,
} from "lucide-react";
import { LeadStatus } from "@shared/types/src";

interface LeadDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  leadId: string;
}

const STATUS_OPTIONS: LeadStatus[] = [
  "new",
  "contacted",
  "opened",
  "clicked",
  "replied",
  "bounced",
  "unsubscribed",
  "blocked",
];

const STATUS_COLORS: Record<LeadStatus, { bg: string; text: string }> = {
  new: { bg: "bg-neutral-100", text: "text-neutral-700" },
  contacted: { bg: "bg-yellow-100", text: "text-yellow-700" },
  opened: { bg: "bg-green-100", text: "text-green-700" },
  clicked: { bg: "bg-purple-100", text: "text-purple-700" },
  replied: { bg: "bg-emerald-100", text: "text-emerald-700" },
  bounced: { bg: "bg-red-100", text: "text-red-700" },
  unsubscribed: { bg: "bg-gray-100", text: "text-gray-700" },
  blocked: { bg: "bg-red-100", text: "text-red-700" },
};

const ACTIVITY_ICONS: Record<string, string> = {
  imported: "📥",
  emailed: "📧",
  opened: "👁",
  clicked: "🖱",
  replied: "💬",
  bounced: "⚠️",
  unsubscribed: "🚫",
  status_changed: "🔄",
};

export function LeadDetailModal({ isOpen, onClose, leadId }: LeadDetailModalProps) {
  const { data, isLoading } = useLeadWithActivity(leadId);
  const updateLead = useUpdateLead(leadId);
  const addTags = useAddTags(leadId);
  const removeTags = useRemoveTags(leadId);
  const [newTag, setNewTag] = useState("");

  if (isLoading || !data) {
    return (
      <Modal isOpen={isOpen} onClose={onClose} title="Lead Details">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-secondary rounded w-1/2" />
          <div className="h-4 bg-secondary rounded w-3/4" />
          <div className="h-4 bg-secondary rounded w-1/4" />
        </div>
      </Modal>
    );
  }

  const { lead, activities } = data;

  const handleStatusChange = async (status: LeadStatus) => {
    try {
      await updateLead.mutateAsync({ status });
      toast.success("Status updated");
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTag.trim()) return;

    try {
      await addTags.mutateAsync([newTag.trim()]);
      setNewTag("");
      toast.success("Tag added");
    } catch {
      toast.error("Failed to add tag");
    }
  };

  const handleRemoveTag = async (tag: string) => {
    try {
      await removeTags.mutateAsync([tag]);
      toast.success("Tag removed");
    } catch {
      toast.error("Failed to remove tag");
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Lead Details" className="max-w-2xl">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-semibold">{lead.email}</h3>
            <p className="text-muted-foreground">
              {lead.firstName || lead.lastName
                ? `${lead.firstName || ""} ${lead.lastName || ""}`.trim()
                : "No name"}
            </p>
          </div>
          <select
            value={lead.status}
            onChange={(e) => handleStatusChange(e.target.value as LeadStatus)}
            className={`px-3 py-1 rounded-full text-sm font-medium capitalize ${
              STATUS_COLORS[lead.status as LeadStatus]?.bg
            } ${STATUS_COLORS[lead.status as LeadStatus]?.text} border-0 cursor-pointer`}
          >
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>

        {/* Contact Info */}
        <div className="grid grid-cols-2 gap-4">
          {lead.company && (
            <div className="flex items-center gap-2 text-sm">
              <Building className="w-4 h-4 text-muted-foreground" />
              <span>{lead.company}</span>
            </div>
          )}
          {lead.phone && (
            <div className="flex items-center gap-2 text-sm">
              <Phone className="w-4 h-4 text-muted-foreground" />
              <span>{lead.phone}</span>
            </div>
          )}
          {lead.website && (
            <div className="flex items-center gap-2 text-sm">
              <Globe className="w-4 h-4 text-muted-foreground" />
              <a
                href={lead.website}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                {lead.website}
              </a>
            </div>
          )}
          {lead.location && (
            <div className="flex items-center gap-2 text-sm">
              <MapPin className="w-4 h-4 text-muted-foreground" />
              <span>{lead.location}</span>
            </div>
          )}
        </div>

        {/* Tags */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Tag className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm font-medium">Tags</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {lead.tags?.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-2 py-1 bg-secondary rounded-full text-sm"
              >
                {tag}
                <button
                  onClick={() => handleRemoveTag(tag)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <form onSubmit={handleAddTag} className="inline-flex">
              <Input
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="Add tag..."
                className="w-24 h-7 text-sm"
              />
            </form>
          </div>
        </div>

        {/* Custom Fields */}
        {lead.customFields && Object.keys(lead.customFields).length > 0 && (
          <div>
            <h4 className="text-sm font-medium mb-2">Custom Fields</h4>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(lead.customFields).map(([key, value]) => (
                <div key={key} className="text-sm">
                  <span className="text-muted-foreground">{key}:</span>{" "}
                  <span>{value}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Activity */}
        <div>
          <div className="flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-muted-foreground" />
            <span className="text-sm font-medium">Activity</span>
          </div>
          <div className="space-y-3 max-h-48 overflow-y-auto">
            {activities.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity yet</p>
            ) : (
              activities.map((activity) => (
                <div
                  key={activity.id}
                  className="flex items-start gap-3 text-sm"
                >
                  <span className="text-lg">
                    {ACTIVITY_ICONS[activity.type] || "📌"}
                  </span>
                  <div className="flex-1">
                    <p className="capitalize">{activity.type.replace("_", " ")}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(activity.createdAt), "MMM d, yyyy h:mm a")}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Meta */}
        <div className="flex items-center gap-4 text-xs text-muted-foreground pt-4 border-t">
          <div className="flex items-center gap-1">
            <Clock className="w-3 h-3" />
            Added {formatDistanceToNow(new Date(lead.createdAt), { addSuffix: true })}
          </div>
          {lead.source && (
            <div>
              Source: <span className="font-medium">{lead.source}</span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
