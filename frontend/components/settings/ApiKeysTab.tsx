"use client";

import { useState } from "react";
import Card from '@/components/ui/card';
import Input from '@/components/ui/input';
import Button from "@/components/ui/button";
import Modal from '@/components/ui/modal';
import { toast } from "sonner";
import { useApiKeys, useCreateApiKey, useDeleteApiKey } from "@/hooks/api/useSettings";
import { ApiKeyInfo, ApiKeyWithSecret } from "@shared/types/src";

function formatDate(date: Date | string | null | undefined) {
  if (!date) return "Never";
  return new Date(date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatRelativeTime(date: Date | string | null | undefined) {
  if (!date) return "Never";
  const now = new Date();
  const then = new Date(date);
  const diffMs = now.getTime() - then.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins} minute${diffMins !== 1 ? "s" : ""} ago`;
  if (diffHours < 24) return `${diffHours} hour${diffHours !== 1 ? "s" : ""} ago`;
  if (diffDays < 30) return `${diffDays} day${diffDays !== 1 ? "s" : ""} ago`;
  return formatDate(date);
}

interface ApiKeyRowProps {
  apiKey: ApiKeyInfo;
  onRevoke: (id: string) => void;
  isRevoking: boolean;
}

function ApiKeyRow({ apiKey, onRevoke, isRevoking }: ApiKeyRowProps) {
  const [showRevokeModal, setShowRevokeModal] = useState(false);

  return (
    <>
      <div className="flex items-center justify-between p-4 border border-border rounded-lg hover:bg-muted/50 transition">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-foreground truncate">{apiKey.name}</p>
          <div className="flex items-center gap-4 mt-1">
            <span className="text-sm font-mono text-muted-foreground">
              {apiKey.keyPrefix}...
            </span>
            <span className="text-xs text-muted-foreground">
              Last used: {formatRelativeTime(apiKey.lastUsedAt)}
            </span>
            {apiKey.expiresAt && (
              <span className="text-xs text-muted-foreground">
                Expires: {formatDate(apiKey.expiresAt)}
              </span>
            )}
          </div>
        </div>
        <Button
          variant="destructive"
          size="sm"
          onClick={() => setShowRevokeModal(true)}
          disabled={isRevoking}
        >
          Revoke
        </Button>
      </div>

      <Modal
        isOpen={showRevokeModal}
        onClose={() => setShowRevokeModal(false)}
        title="Revoke API Key"
        subtitle={`Are you sure you want to revoke "${apiKey.name}"?`}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            This action cannot be undone. Any applications using this API key will
            immediately lose access.
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setShowRevokeModal(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                onRevoke(apiKey.id);
                setShowRevokeModal(false);
              }}
              disabled={isRevoking}
            >
              Revoke Key
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

interface NewKeyDisplayProps {
  apiKey: ApiKeyWithSecret;
  onClose: () => void;
}

function NewKeyDisplay({ apiKey, onClose }: NewKeyDisplayProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(apiKey.key);
    setCopied(true);
    toast.success("API key copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="API Key Created"
      subtitle="Make sure to copy your API key now. You won't be able to see it again!"
    >
      <div className="space-y-4">
        <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
          <div className="flex items-start gap-2">
            <svg
              className="w-5 h-5 text-yellow-600 flex-shrink-0 mt-0.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <p className="text-sm text-yellow-800">
              This is the only time you&apos;ll see this key. Copy it and store it
              securely.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground mb-1">
            Your API Key
          </label>
          <div className="flex items-center gap-2">
            <code className="flex-1 p-3 bg-muted rounded-lg text-sm font-mono text-foreground break-all">
              {apiKey.key}
            </code>
            <Button variant="outline" size="sm" onClick={handleCopy}>
              {copied ? "Copied!" : "Copy"}
            </Button>
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}

export default function ApiKeysTab() {
  const { data: apiKeys, isLoading } = useApiKeys();
  const createApiKey = useCreateApiKey();
  const deleteApiKey = useDeleteApiKey();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKey, setCreatedKey] = useState<ApiKeyWithSecret | null>(null);
  const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!newKeyName.trim()) {
      toast.error("Please enter a name for the API key");
      return;
    }

    createApiKey.mutate(
      { name: newKeyName.trim() },
      {
        onSuccess: (key) => {
          setCreatedKey(key);
          setShowCreateModal(false);
          setNewKeyName("");
          toast.success("API key created successfully");
        },
        onError: () => {
          toast.error("Failed to create API key");
        },
      }
    );
  };

  const handleRevoke = async (keyId: string) => {
    setRevokingKeyId(keyId);
    deleteApiKey.mutate(keyId, {
      onSuccess: () => {
        toast.success("API key revoked");
        setRevokingKeyId(null);
      },
      onError: () => {
        toast.error("Failed to revoke API key");
        setRevokingKeyId(null);
      },
    });
  };

  if (isLoading) {
    return (
      <Card title="API Keys">
        <div className="text-center py-8 text-muted-foreground">
          Loading API keys...
        </div>
      </Card>
    );
  }

  return (
    <>
      <Card title="API Keys">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              Use API keys to access SMTP INFRA programmatically.
            </p>
            <Button onClick={() => setShowCreateModal(true)}>
              Create API Key
            </Button>
          </div>

          {apiKeys && apiKeys.length > 0 ? (
            <div className="space-y-2">
              {apiKeys.map((key) => (
                <ApiKeyRow
                  key={key.id}
                  apiKey={key}
                  onRevoke={handleRevoke}
                  isRevoking={revokingKeyId === key.id && deleteApiKey.isPending}
                />
              ))}
            </div>
          ) : (
            <div className="text-center py-8 border border-dashed border-border rounded-lg">
              <svg
                className="mx-auto h-12 w-12 text-muted-foreground"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z"
                />
              </svg>
              <h3 className="mt-2 text-sm font-medium text-foreground">
                No API keys
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Create an API key to get started with the API.
              </p>
            </div>
          )}
        </div>
      </Card>

      {/* Create API Key Modal */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => {
          setShowCreateModal(false);
          setNewKeyName("");
        }}
        title="Create API Key"
        subtitle="Give your API key a descriptive name"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Name"
            placeholder="e.g., Production, Development, CI/CD"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            autoFocus
          />
          <div className="flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowCreateModal(false);
                setNewKeyName("");
              }}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createApiKey.isPending}>
              {createApiKey.isPending ? "Creating..." : "Create Key"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Display Created Key */}
      {createdKey && (
        <NewKeyDisplay
          apiKey={createdKey}
          onClose={() => setCreatedKey(null)}
        />
      )}
    </>
  );
}
