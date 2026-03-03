"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Server,
  Globe,
  Mail,
  Settings,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle,
  XCircle,
  Clock,
} from "lucide-react";
import {
  useServer,
  useDeleteServer,
  useTestServerConnection,
  useDomains,
  useInboxes,
  useDeleteDomain,
  useVerifyDomainDns,
  useDeleteInbox,
  useUpdateServer,
  type Domain,
  type Inbox,
} from "@/hooks/api/useServers";
import { toast } from "sonner";
import AddDomainModal from "@/components/servers/AddDomainModal";
import AddInboxModal from "@/components/servers/AddInboxModal";

type Tab = "overview" | "domains" | "inboxes" | "settings";

function StatusBadge({ status }: { status: string }) {
  const statusConfig: Record<string, { color: string; label: string; icon: React.ElementType }> = {
    connected: { color: "bg-green-100 text-green-800", label: "Connected", icon: CheckCircle },
    disconnected: { color: "bg-gray-100 text-gray-800", label: "Disconnected", icon: XCircle },
    error: { color: "bg-red-100 text-red-800", label: "Error", icon: XCircle },
    checking: { color: "bg-yellow-100 text-yellow-800", label: "Checking...", icon: Clock },
    active: { color: "bg-green-100 text-green-800", label: "Active", icon: CheckCircle },
    paused: { color: "bg-yellow-100 text-yellow-800", label: "Paused", icon: Clock },
    disabled: { color: "bg-gray-100 text-gray-800", label: "Disabled", icon: XCircle },
  };

  const config = statusConfig[status] || statusConfig.disconnected;
  const Icon = config.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${config.color}`}>
      <Icon className="h-3 w-3" />
      {config.label}
    </span>
  );
}

function DomainRow({
  domain,
  onVerify,
  onDelete,
}: {
  domain: Domain;
  onVerify: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const dnsStatus = typeof domain.dnsStatus === "string"
    ? JSON.parse(domain.dnsStatus)
    : domain.dnsStatus;

  return (
    <tr className="border-b border-border hover:bg-muted/50">
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <Globe className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium text-foreground">{domain.name}</span>
        </div>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2">
          {domain.verifiedAt ? (
            <span className="inline-flex items-center gap-1 text-green-600 text-sm">
              <CheckCircle className="h-4 w-4" />
              Verified
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-yellow-600 text-sm">
              <Clock className="h-4 w-4" />
              Pending
            </span>
          )}
        </div>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${dnsStatus.spf?.verified ? "bg-green-500" : "bg-gray-300"}`}></span>
          <span className="text-xs text-muted-foreground">SPF</span>
          <span className={`w-2 h-2 rounded-full ${dnsStatus.dkim?.verified ? "bg-green-500" : "bg-gray-300"}`}></span>
          <span className="text-xs text-muted-foreground">DKIM</span>
          <span className={`w-2 h-2 rounded-full ${dnsStatus.dmarc?.verified ? "bg-green-500" : "bg-gray-300"}`}></span>
          <span className="text-xs text-muted-foreground">DMARC</span>
        </div>
      </td>
      <td className="py-3 px-4 text-center">
        <span className="text-muted-foreground">{domain.inboxCount ?? 0}</span>
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2 justify-end">
          <button
            onClick={() => onVerify(domain.id)}
            className="p-1.5 text-muted-foreground hover:text-primary hover:bg-muted rounded transition-colors"
            title="Verify DNS"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={() => onDelete(domain.id)}
            className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded transition-colors"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}

function InboxRow({
  inbox,
  onDelete,
}: {
  inbox: Inbox;
  onDelete: (id: string) => void;
}) {
  return (
    <tr className="border-b border-border hover:bg-muted/50">
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <Mail className="h-4 w-4 text-muted-foreground" />
          <div>
            <span className="font-medium text-foreground">{inbox.email}</span>
            <p className="text-xs text-muted-foreground">{inbox.displayName}</p>
          </div>
        </div>
      </td>
      <td className="py-3 px-4">
        <span className="text-sm text-muted-foreground">{inbox.domainName}</span>
      </td>
      <td className="py-3 px-4">
        <StatusBadge status={inbox.status} />
      </td>
      <td className="py-3 px-4">
        <div className="flex items-center gap-2 justify-end">
          <button
            onClick={() => onDelete(inbox.id)}
            className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded transition-colors"
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </td>
    </tr>
  );
}

export default function ServerDetailPage() {
  const params = useParams();
  const router = useRouter();
  const serverId = params.serverId as string;
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [isAddDomainOpen, setIsAddDomainOpen] = useState(false);
  const [isAddInboxOpen, setIsAddInboxOpen] = useState(false);
  const [editingSsh, setEditingSsh] = useState(false);
  const [sshForm, setSshForm] = useState({ host: "", port: 22 });

  const { data: server, isLoading } = useServer(serverId);
  const { data: domains } = useDomains(serverId);
  const { data: inboxes } = useInboxes(serverId);
  const deleteServer = useDeleteServer();
  const testConnection = useTestServerConnection();
  const deleteDomain = useDeleteDomain();
  const verifyDns = useVerifyDomainDns();
  const deleteInbox = useDeleteInbox();
  const updateServer = useUpdateServer();

  const handleTestConnection = async () => {
    try {
      const result = await testConnection.mutateAsync(serverId);
      if (result.connected) {
        toast.success(`Connection successful! (${result.responseTime}ms)`);
      } else {
        toast.error(`Connection failed: ${result.error || 'Unknown error'}`);
      }
    } catch {
      toast.error("Failed to test connection");
    }
  };

  const handleDeleteServer = async () => {
    if (!confirm("Are you sure you want to delete this server? This will also delete all associated domains and inboxes.")) {
      return;
    }

    try {
      await deleteServer.mutateAsync(serverId);
      toast.success("Server deleted successfully");
      router.push("/dashboard/servers");
    } catch {
      toast.error("Failed to delete server");
    }
  };

  const handleVerifyDns = async (domainId: string) => {
    try {
      await verifyDns.mutateAsync(domainId);
      toast.success("DNS verification initiated");
    } catch {
      toast.error("Failed to verify DNS");
    }
  };

  const handleDeleteDomain = async (domainId: string) => {
    if (!confirm("Are you sure you want to delete this domain?")) return;
    try {
      await deleteDomain.mutateAsync(domainId);
      toast.success("Domain deleted");
    } catch {
      toast.error("Failed to delete domain");
    }
  };

  const handleDeleteInbox = async (inboxId: string) => {
    if (!confirm("Are you sure you want to delete this inbox?")) return;
    try {
      await deleteInbox.mutateAsync(inboxId);
      toast.success("Inbox deleted");
    } catch {
      toast.error("Failed to delete inbox");
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen p-6">
        <div className="max-w-5xl mx-auto">
          <div className="animate-pulse space-y-4">
            <div className="h-8 w-48 bg-muted rounded"></div>
            <div className="h-64 bg-muted rounded-xl"></div>
          </div>
        </div>
      </div>
    );
  }

  if (!server) {
    return (
      <div className="min-h-screen p-6">
        <div className="max-w-5xl mx-auto text-center py-16">
          <Server className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-foreground mb-2">Server not found</h2>
          <Link
            href="/dashboard/servers"
            className="text-primary hover:underline"
          >
            Back to servers
          </Link>
        </div>
      </div>
    );
  }

  const tabs = [
    { id: "overview" as Tab, label: "Overview", icon: Server },
    { id: "domains" as Tab, label: "Domains", icon: Globe, count: domains?.length },
    { id: "inboxes" as Tab, label: "Inboxes", icon: Mail, count: inboxes?.length },
    { id: "settings" as Tab, label: "Settings", icon: Settings },
  ];

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-5xl mx-auto">
        <div className="mb-6">
          <Link
            href="/dashboard/servers"
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mb-4"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to servers
          </Link>

          <div className="flex items-start justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-primary/10 rounded-xl">
                <Server className="h-8 w-8 text-primary" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-foreground">{server.name}</h1>
                <p className="text-muted-foreground">{server.hostname}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={server.status} />
              <button
                onClick={handleTestConnection}
                disabled={testConnection.isPending}
                className="flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${testConnection.isPending ? "animate-spin" : ""}`} />
                Test
              </button>
            </div>
          </div>
        </div>

        <div className="border-b border-border mb-6">
          <nav className="flex gap-6">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 pb-3 px-1 border-b-2 transition-colors ${
                    activeTab === tab.id
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {tab.count !== undefined && (
                    <span className="text-xs bg-muted px-1.5 py-0.5 rounded">{tab.count}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {activeTab === "overview" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-card border border-border rounded-xl p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">Server Info</h3>
              <dl className="space-y-3">
                <div>
                  <dt className="text-xs text-muted-foreground">IP Address</dt>
                  <dd className="font-mono text-foreground">{server.ipAddress}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Provider</dt>
                  <dd className="text-foreground">{server.provider || "Not specified"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Last Checked</dt>
                  <dd className="text-foreground">
                    {server.lastCheckedAt
                      ? new Date(server.lastCheckedAt).toLocaleString()
                      : "Never"}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="bg-card border border-border rounded-xl p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">Statistics</h3>
              <div className="grid grid-cols-3 gap-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-foreground">{server.domainCount ?? 0}</p>
                  <p className="text-xs text-muted-foreground">Domains</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-foreground">{server.inboxCount ?? 0}</p>
                  <p className="text-xs text-muted-foreground">Inboxes</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-foreground">{server.ipCount ?? 0}</p>
                  <p className="text-xs text-muted-foreground">IPs</p>
                </div>
              </div>
            </div>

            <div className="bg-card border border-border rounded-xl p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">Quick Actions</h3>
              <div className="space-y-2">
                <button
                  onClick={() => setIsAddDomainOpen(true)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  Add Domain
                </button>
                <button
                  onClick={() => setIsAddInboxOpen(true)}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted transition-colors"
                >
                  <Mail className="h-4 w-4" />
                  Add Inbox
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "domains" && (
          <div className="bg-card border border-border rounded-xl">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <h3 className="font-semibold text-foreground">Domains</h3>
              <button
                onClick={() => setIsAddDomainOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
              >
                <Plus className="h-4 w-4" />
                Add Domain
              </button>
            </div>
            {domains && domains.length > 0 ? (
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">Domain</th>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">Status</th>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">DNS Records</th>
                    <th className="text-center py-2 px-4 text-xs font-medium text-muted-foreground">Inboxes</th>
                    <th className="text-right py-2 px-4 text-xs font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {domains.map((domain) => (
                    <DomainRow
                      key={domain.id}
                      domain={domain}
                      onVerify={handleVerifyDns}
                      onDelete={handleDeleteDomain}
                    />
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center">
                <Globe className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-muted-foreground">No domains yet</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "inboxes" && (
          <div className="bg-card border border-border rounded-xl">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <h3 className="font-semibold text-foreground">Inboxes</h3>
              <button
                onClick={() => setIsAddInboxOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
              >
                <Plus className="h-4 w-4" />
                Add Inbox
              </button>
            </div>
            {inboxes && inboxes.length > 0 ? (
              <table className="w-full">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">Email</th>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">Domain</th>
                    <th className="text-left py-2 px-4 text-xs font-medium text-muted-foreground">Status</th>
                    <th className="text-right py-2 px-4 text-xs font-medium text-muted-foreground">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {inboxes.map((inbox) => (
                    <InboxRow
                      key={inbox.id}
                      inbox={inbox}
                      onDelete={handleDeleteInbox}
                    />
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-8 text-center">
                <Mail className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-muted-foreground">No inboxes yet</p>
              </div>
            )}
          </div>
        )}

        {activeTab === "settings" && (
          <div className="bg-card border border-border rounded-xl p-6">
            <h3 className="font-semibold text-foreground mb-6">Server Settings</h3>

            <div className="space-y-6">
              <div className="border-b border-border pb-6">
                <h4 className="text-sm font-medium text-foreground mb-4">SMTP Configuration</h4>
                {(() => {
                  const smtpConfig = typeof server.smtpConfig === 'string'
                    ? JSON.parse(server.smtpConfig)
                    : server.smtpConfig;
                  return (
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-muted-foreground">Host:</span>
                        <span className="ml-2 font-mono text-foreground">{smtpConfig?.host || server.hostname}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Port:</span>
                        <span className="ml-2 font-mono text-foreground">{smtpConfig?.port || 587}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Username:</span>
                        <span className="ml-2 font-mono text-foreground">{smtpConfig?.username || 'Not set'}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Security:</span>
                        <span className="ml-2 text-foreground">
                          {smtpConfig?.secure ? 'SSL/TLS' : smtpConfig?.tls ? 'STARTTLS' : 'None'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {server.imapConfig && (
                <div className="border-b border-border pb-6">
                  <h4 className="text-sm font-medium text-foreground mb-4">IMAP Configuration</h4>
                  {(() => {
                    const imapConfig = typeof server.imapConfig === 'string'
                      ? JSON.parse(server.imapConfig)
                      : server.imapConfig;
                    return (
                      <div className="grid grid-cols-2 gap-4 text-sm">
                        <div>
                          <span className="text-muted-foreground">Host:</span>
                          <span className="ml-2 font-mono text-foreground">{imapConfig?.host || server.hostname}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Port:</span>
                          <span className="ml-2 font-mono text-foreground">{imapConfig?.port || 993}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Username:</span>
                          <span className="ml-2 font-mono text-foreground">{imapConfig?.username || 'Not set'}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Security:</span>
                          <span className="ml-2 text-foreground">
                            {imapConfig?.secure ? 'SSL/TLS' : imapConfig?.tls ? 'STARTTLS' : 'None'}
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="border-b border-border pb-6">
                <div className="flex items-center justify-between mb-4">
                  <h4 className="text-sm font-medium text-foreground">SSH Provisioning</h4>
                  <button
                    onClick={() => {
                      if (!editingSsh) {
                        const cfg = typeof server.sshConfig === 'string'
                          ? JSON.parse(server.sshConfig)
                          : server.sshConfig;
                        setSshForm({ host: cfg?.host ?? '', port: cfg?.port ?? 22 });
                      }
                      setEditingSsh(!editingSsh);
                    }}
                    className="text-xs text-primary hover:underline"
                  >
                    {editingSsh ? 'Cancel' : server.sshConfig ? 'Edit' : 'Configure'}
                  </button>
                </div>
                {editingSsh ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">SSH Host (optional)</label>
                        <input
                          type="text"
                          placeholder={server.hostname}
                          value={sshForm.host}
                          onChange={(e) => setSshForm((p) => ({ ...p, host: e.target.value }))}
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-muted-foreground mb-1">SSH Port</label>
                        <input
                          type="number"
                          value={sshForm.port}
                          onChange={(e) => setSshForm((p) => ({ ...p, port: Number(e.target.value) }))}
                          className="w-full px-3 py-1.5 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        disabled={updateServer.isPending}
                        onClick={async () => {
                          try {
                            await updateServer.mutateAsync({
                              serverId,
                              data: {
                                sshConfig: {
                                  ...(sshForm.host ? { host: sshForm.host } : {}),
                                  port: sshForm.port,
                                },
                              },
                            });
                            toast.success('SSH config saved');
                            setEditingSsh(false);
                          } catch {
                            toast.error('Failed to save SSH config');
                          }
                        }}
                        className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50"
                      >
                        {updateServer.isPending ? 'Saving...' : 'Save'}
                      </button>
                      {server.sshConfig && (
                        <button
                          disabled={updateServer.isPending}
                          onClick={async () => {
                            try {
                              await updateServer.mutateAsync({ serverId, data: { sshConfig: undefined } });
                              toast.success('SSH provisioning disabled');
                              setEditingSsh(false);
                            } catch {
                              toast.error('Failed to update server');
                            }
                          }}
                          className="px-3 py-1.5 text-xs border border-destructive text-destructive rounded-lg hover:bg-destructive/10 disabled:opacity-50"
                        >
                          Disable
                        </button>
                      )}
                    </div>
                  </div>
                ) : server.sshConfig ? (
                  (() => {
                    const cfg = typeof server.sshConfig === 'string'
                      ? JSON.parse(server.sshConfig)
                      : server.sshConfig;
                    return (
                      <div className="grid grid-cols-2 gap-4 text-sm">
                        <div>
                          <span className="text-muted-foreground">Host:</span>
                          <span className="ml-2 font-mono text-foreground">{cfg?.host || server.hostname}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Port:</span>
                          <span className="ml-2 font-mono text-foreground">{cfg?.port ?? 22}</span>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <p className="text-sm text-muted-foreground">Not configured — SSH provisioning disabled.</p>
                )}
              </div>

              {server.errorMessage && (
                <div className="border-b border-border pb-6">
                  <h4 className="text-sm font-medium text-destructive mb-4">Last Error</h4>
                  <p className="text-sm text-destructive bg-destructive/10 p-3 rounded-lg font-mono">
                    {server.errorMessage}
                  </p>
                </div>
              )}

              <div className="pt-4">
                <h4 className="text-sm font-medium text-destructive mb-4">Danger Zone</h4>
                <button
                  onClick={handleDeleteServer}
                  disabled={deleteServer.isPending}
                  className="flex items-center gap-2 px-4 py-2 text-sm border border-destructive text-destructive rounded-lg hover:bg-destructive/10 transition-colors disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {deleteServer.isPending ? "Deleting..." : "Delete Server"}
                </button>
              </div>
            </div>
          </div>
        )}

        <AddDomainModal
          isOpen={isAddDomainOpen}
          onClose={() => setIsAddDomainOpen(false)}
          serverId={serverId}
        />

        <AddInboxModal
          isOpen={isAddInboxOpen}
          onClose={() => setIsAddInboxOpen(false)}
          serverId={serverId}
          domains={domains || []}
        />
      </div>
    </div>
  );
}
