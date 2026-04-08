"use client";

import { useState } from "react";
import { Plus, Globe, MoreVertical, Trash2, CheckCircle, AlertCircle } from "lucide-react";
import { useDomains, useDeleteDomain, useServers, type Domain } from "@/hooks/api/useServers";
import { toast } from "sonner";
import Link from "next/link";
import AddDomainModal from "@/components/servers/AddDomainModal";

function DnsStatusBadge({ domain }: { domain: Domain }) {
  const dnsStatus = typeof domain.dnsStatus === 'string'
    ? JSON.parse(domain.dnsStatus)
    : domain.dnsStatus;

  const statusValues =
    dnsStatus && typeof dnsStatus === 'object'
      ? Object.values(dnsStatus as Record<string, unknown>)
      : [];
  const isVerified =
    !!domain.verifiedAt ||
    (statusValues.length > 0 &&
      statusValues.every(
        (value) =>
          typeof value === 'object' &&
          value !== null &&
          'verified' in value &&
          (value as { verified?: boolean }).verified === true,
      ));

  if (isVerified) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-green-600">
        <CheckCircle className="h-3.5 w-3.5" />
        Verified
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 text-xs text-amber-600">
      <AlertCircle className="h-3.5 w-3.5" />
      Pending DNS
    </span>
  );
}

function DomainRow({ domain, serverName, onDelete }: {
  domain: Domain;
  serverName?: string;
  onDelete: (id: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <tr className="border-b border-border hover:bg-muted/30 transition-colors">
      <td className="py-3 px-4">
        <input type="checkbox" className="rounded border-border" />
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <Globe className="h-4 w-4 text-muted-foreground" />
          <Link
            href={`/dashboard/servers/${domain.serverId}`}
            className="font-medium text-foreground hover:text-primary transition-colors"
          >
            {domain.name}
          </Link>
        </div>
      </td>
      <td className="py-3 px-4">
        <span className="text-sm text-muted-foreground">{serverName || '-'}</span>
      </td>
      <td className="py-3 px-4">
        <DnsStatusBadge domain={domain} />
      </td>
      <td className="py-3 px-4">
        <span className="text-sm text-muted-foreground">
          {domain.inboxCount ?? 0} {(domain.inboxCount ?? 0) === 1 ? 'mailbox' : 'mailboxes'}
        </span>
      </td>
      <td className="py-3 px-4">
        <div className="relative">
          <button
            onClick={() => setMenuOpen(!menuOpen)}
            className="p-1 hover:bg-muted rounded-lg transition-colors"
          >
            <MoreVertical className="h-4 w-4 text-muted-foreground" />
          </button>
          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-10"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 mt-1 w-40 bg-card border border-border rounded-lg shadow-lg z-20">
                <Link
                  href={`/dashboard/servers/${domain.serverId}`}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-foreground hover:bg-muted transition-colors"
                >
                  <Globe className="h-4 w-4" />
                  View Server
                </Link>
                <button
                  onClick={() => {
                    onDelete(domain.id);
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

export default function DomainsPage() {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const { data: domains, isLoading } = useDomains();
  const { data: servers } = useServers();
  const deleteDomain = useDeleteDomain();

  const serverMap = new Map(servers?.map(s => [s.id, s.name]) ?? []);

  const handleDelete = async (domainId: string) => {
    if (!confirm("Are you sure you want to delete this domain? This will also delete all associated mailboxes.")) {
      return;
    }

    try {
      await deleteDomain.mutateAsync(domainId);
      toast.success("Domain deleted successfully");
    } catch {
      toast.error("Failed to delete domain");
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen p-6">
        <div className="max-w-7xl mx-auto">
          <div className="animate-pulse space-y-4">
            <div className="h-8 w-48 bg-muted rounded"></div>
            <div className="h-64 bg-muted rounded-xl"></div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold text-foreground">
            Domains ({domains?.length ?? 0})
          </h1>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>

        {!domains || domains.length === 0 ? (
          <div className="text-center py-16 bg-card border border-border rounded-xl">
            <Globe className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-foreground mb-2">No domains yet</h3>
            <p className="text-muted-foreground mb-6">
              Add your first domain to start setting up mailboxes
            </p>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2 rounded-lg hover:bg-primary/90 transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Domain
            </button>
          </div>
        ) : (
          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-muted/30">
                  <th className="py-3 px-4 text-left w-10">
                    <input type="checkbox" className="rounded border-border" />
                  </th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted-foreground">
                    Domain
                  </th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted-foreground">
                    Server
                  </th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted-foreground">
                    Status
                  </th>
                  <th className="py-3 px-4 text-left text-sm font-medium text-muted-foreground">
                    Mailboxes
                  </th>
                  <th className="py-3 px-4 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {domains.map((domain) => (
                  <DomainRow
                    key={domain.id}
                    domain={domain}
                    serverName={serverMap.get(domain.serverId)}
                    onDelete={handleDelete}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <AddDomainModal
          isOpen={isAddModalOpen}
          onClose={() => setIsAddModalOpen(false)}
        />
      </div>
    </div>
  );
}
