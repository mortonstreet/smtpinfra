"use client";

import { useState } from "react";
import Card from "@/components/ui/card";
import Input from "@/components/ui/input";
import Button from "@/components/ui/button";
import { toast } from "sonner";
import {
  useClients,
  useCreateClient,
  useUpdateClient,
  useDeleteClient,
  useVerifyClientSmartlead,
} from "@/hooks/api/useSettings";
import type { Client } from "@shared/types/src";

function ClientRow({
  client,
  onSave,
  onDelete,
  onVerify,
  isSaving,
  isDeleting,
  isVerifying,
}: {
  client: Client;
  onSave: (payload: {
    clientId: string;
    name: string;
    description: string;
    smartleadApiKey?: string;
    clearSmartleadApiKey?: boolean;
  }) => Promise<void>;
  onDelete: (clientId: string) => Promise<void>;
  onVerify: (clientId: string) => Promise<void>;
  isSaving: boolean;
  isDeleting: boolean;
  isVerifying: boolean;
}) {
  const [name, setName] = useState(client.name);
  const [description, setDescription] = useState(client.description ?? "");
  const [smartleadApiKey, setSmartleadApiKey] = useState("");

  return (
    <div className="rounded-lg border border-border p-4 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h4 className="text-lg font-semibold text-foreground">{client.name}</h4>
          <p className="text-sm text-muted-foreground">
            {client.serverCount ?? 0} servers, {client.domainCount ?? 0} domains, {client.inboxCount ?? 0} inboxes
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium ${
            client.hasSmartleadApiKey && client.smartleadIsActive
              ? "bg-green-100 text-green-700"
              : "bg-muted text-muted-foreground"
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              client.hasSmartleadApiKey && client.smartleadIsActive ? "bg-green-500" : "bg-muted-foreground"
            }`}
          />
          {client.hasSmartleadApiKey && client.smartleadIsActive
            ? "Client Smartlead Connected"
            : "Workspace Smartlead Fallback"}
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Input
          label="Client Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          label="Description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      <Input
        label={client.hasSmartleadApiKey ? "Replace Smartlead API Key" : "Client Smartlead API Key"}
        type="password"
        placeholder="Optional. Leave blank to keep current value."
        value={smartleadApiKey}
        onChange={(event) => setSmartleadApiKey(event.target.value)}
      />

      {client.smartleadLastVerifiedAt && (
        <p className="text-xs text-muted-foreground">
          Last client-level Smartlead verification:{" "}
          {new Date(client.smartleadLastVerifiedAt).toLocaleString()}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          onClick={() =>
            onSave({
              clientId: client.id,
              name,
              description,
              ...(smartleadApiKey.trim()
                ? { smartleadApiKey: smartleadApiKey.trim() }
                : {}),
            }).then(() => setSmartleadApiKey(""))
          }
          disabled={isSaving}
        >
          {isSaving ? "Saving..." : "Save"}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={() => onVerify(client.id)}
          disabled={!client.hasSmartleadApiKey || isVerifying}
        >
          {isVerifying ? "Verifying..." : "Verify Smartlead"}
        </Button>

        <Button
          variant="outline"
          size="sm"
          onClick={() => onSave({ clientId: client.id, name, description, clearSmartleadApiKey: true })}
          disabled={!client.hasSmartleadApiKey || isSaving}
        >
          Disconnect Smartlead
        </Button>

        <Button
          variant="destructive"
          size="sm"
          onClick={() => onDelete(client.id)}
          disabled={isDeleting}
        >
          {isDeleting ? "Deleting..." : "Delete Client"}
        </Button>
      </div>
    </div>
  );
}

export default function ClientsTab() {
  const { data: clients, isLoading } = useClients();
  const createClient = useCreateClient();
  const updateClient = useUpdateClient();
  const deleteClient = useDeleteClient();
  const verifyClientSmartlead = useVerifyClientSmartlead();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [smartleadApiKey, setSmartleadApiKey] = useState("");
  const [activeClientId, setActiveClientId] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!name.trim()) {
      toast.error("Enter a client name");
      return;
    }

    setActiveClientId("create");
    createClient.mutate(
      {
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(smartleadApiKey.trim()
          ? { smartleadApiKey: smartleadApiKey.trim() }
          : {}),
      },
      {
        onSuccess: () => {
          toast.success("Client created");
          setName("");
          setDescription("");
          setSmartleadApiKey("");
          setActiveClientId(null);
        },
        onError: (error) => {
          toast.error(error instanceof Error ? error.message : "Failed to create client");
          setActiveClientId(null);
        },
      }
    );
  };

  const handleSave = async (payload: {
    clientId: string;
    name: string;
    description: string;
    smartleadApiKey?: string;
    clearSmartleadApiKey?: boolean;
  }) => {
    setActiveClientId(payload.clientId);
    return updateClient
      .mutateAsync({
        clientId: payload.clientId,
        name: payload.name.trim(),
        description: payload.description.trim() || null,
        smartleadApiKey: payload.smartleadApiKey,
        clearSmartleadApiKey: payload.clearSmartleadApiKey,
      })
      .then(() => {
        toast.success("Client updated");
        setActiveClientId(null);
      })
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : "Failed to update client");
        setActiveClientId(null);
        throw error;
      });
  };

  const handleDelete = async (clientId: string) => {
    if (!confirm("Delete this client? Existing servers, domains, and inboxes will remain but lose their client assignment.")) {
      return;
    }

    setActiveClientId(clientId);
    try {
      await deleteClient.mutateAsync(clientId);
      toast.success("Client deleted");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete client");
    } finally {
      setActiveClientId(null);
    }
  };

  const handleVerify = async (clientId: string) => {
    setActiveClientId(clientId);
    try {
      const result = await verifyClientSmartlead.mutateAsync(clientId);
      if (result.success) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to verify client Smartlead");
    } finally {
      setActiveClientId(null);
    }
  };

  return (
    <Card title="Clients">
      <div className="space-y-6">
        <div className="space-y-4 rounded-lg border border-border p-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Add Client</h3>
            <p className="text-sm text-muted-foreground">
              Create client profiles to segment infrastructure in one workspace. Client Smartlead keys override the workspace key for that client’s inboxes.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Input label="Client Name" value={name} onChange={(event) => setName(event.target.value)} />
            <Input label="Description" value={description} onChange={(event) => setDescription(event.target.value)} />
          </div>

          <Input
            label="Client Smartlead API Key"
            type="password"
            value={smartleadApiKey}
            onChange={(event) => setSmartleadApiKey(event.target.value)}
            hint="Optional. If omitted, this client will use the workspace Smartlead integration."
          />

          <div className="flex justify-end">
            <Button onClick={handleCreate} disabled={createClient.isPending && activeClientId === "create"}>
              {createClient.isPending && activeClientId === "create" ? "Creating..." : "Create Client"}
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="py-8 text-center text-muted-foreground">Loading clients...</div>
        ) : !clients || clients.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
            No clients yet.
          </div>
        ) : (
          <div className="space-y-4">
            {clients.map((client) => (
              <ClientRow
                key={client.id}
                client={client}
                onSave={handleSave}
                onDelete={handleDelete}
                onVerify={handleVerify}
                isSaving={updateClient.isPending && activeClientId === client.id}
                isDeleting={deleteClient.isPending && activeClientId === client.id}
                isVerifying={verifyClientSmartlead.isPending && activeClientId === client.id}
              />
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
