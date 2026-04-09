"use client";

import { useState } from "react";
import { X, Mail } from "lucide-react";
import { useCreateInbox, useServers, useDomains, type Domain } from "@/hooks/api/useServers";
import { useClients } from "@/hooks/api/useSettings";
import { toast } from "sonner";

interface AddInboxModalProps {
  isOpen: boolean;
  onClose: () => void;
  serverId?: string;
  clientId?: string;
  domains?: Domain[];
}

export default function AddInboxModal({
  isOpen,
  onClose,
  serverId: initialServerId,
  clientId: initialClientId,
  domains: initialDomains,
}: AddInboxModalProps) {
  const [selectedServerId, setSelectedServerId] = useState(initialServerId || "");
  const [selectedClientId, setSelectedClientId] = useState(initialClientId || "");
  const [formData, setFormData] = useState({
    domainId: "",
    localPart: "",
    displayName: "",
    dailyLimit: 100,
    hourlyLimit: 20,
  });
  const [manualCredentials, setManualCredentials] = useState(false);
  const [credentials, setCredentials] = useState({
    smtpUsername: "",
    smtpPassword: "",
    imapUsername: "",
    imapPassword: "",
  });

  const createInbox = useCreateInbox();
  const { data: servers, isLoading: serversLoading } = useServers();
  const { data: clients } = useClients();

  // Use initialServerId if provided, otherwise use local state
  const effectiveServerId = initialServerId || selectedServerId;
  const { data: fetchedDomains, isLoading: domainsLoading } = useDomains(effectiveServerId || undefined);

  const showServerSelector = !initialServerId;

  // Use provided domains if available, otherwise use fetched domains
  const domains = initialDomains || (fetchedDomains ?? []);
  const isLoadingDomains = !initialDomains && domainsLoading;

  const selectedDomain = domains.find((d) => d.id === formData.domainId);
  const email = formData.localPart && selectedDomain
    ? `${formData.localPart}@${selectedDomain.name}`
    : "";

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "number" ? parseInt(value, 10) || 0 : value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!effectiveServerId) {
      toast.error("Please select a server");
      return;
    }

    if (!formData.domainId || !formData.localPart || !formData.displayName) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (manualCredentials && !credentials.smtpPassword.trim()) {
      toast.error("SMTP password is required when using manual credentials");
      return;
    }

    try {
      await createInbox.mutateAsync({
        serverId: effectiveServerId,
        domainId: formData.domainId,
        clientId: selectedClientId || undefined,
        email,
        displayName: formData.displayName,
        ...(manualCredentials
          ? {
              smtpCredentials: {
                username: credentials.smtpUsername.trim() || email,
                password: credentials.smtpPassword.trim(),
              },
              imapCredentials:
                credentials.imapUsername.trim() ||
                credentials.imapPassword.trim()
                  ? {
                      username: credentials.imapUsername.trim() || email,
                      password:
                        credentials.imapPassword.trim() ||
                        credentials.smtpPassword.trim(),
                    }
                  : {
                      username: credentials.smtpUsername.trim() || email,
                      password: credentials.smtpPassword.trim(),
                    },
            }
          : {}),
        sendingLimits: {
          dailyLimit: formData.dailyLimit,
          hourlyLimit: formData.hourlyLimit,
          minDelay: 60,
          maxDelay: 180,
        },
      });
      toast.success("Inbox created successfully");
      handleClose();
    } catch (error: unknown) {
      if (error instanceof Error && error.message.includes("409")) {
        toast.error("Inbox already exists");
      } else {
        toast.error("Failed to create inbox");
      }
    }
  };

  const handleClose = () => {
    setFormData({
      domainId: "",
      localPart: "",
      displayName: "",
      dailyLimit: 100,
      hourlyLimit: 20,
    });
    setManualCredentials(false);
    setCredentials({
      smtpUsername: "",
      smtpPassword: "",
      imapUsername: "",
      imapPassword: "",
    });
    setSelectedServerId(initialServerId || "");
    setSelectedClientId(initialClientId || "");
    onClose();
  };

  if (!isOpen) return null;

  const hasNoServers = !serversLoading && (!servers || servers.length === 0);
  const hasNoDomains = !isLoadingDomains && domains.length === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative bg-card border border-border rounded-xl shadow-xl w-full max-w-md mx-4 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-card px-6 py-4 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Mail className="h-5 w-5 text-primary" />
            </div>
            <h2 className="text-lg font-semibold text-foreground">Add Inbox</h2>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-muted rounded-lg transition-colors"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {showServerSelector && (
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">
                Server
              </label>
              {serversLoading ? (
                <div className="w-full px-3 py-2 bg-background border border-border rounded-lg text-muted-foreground">
                  Loading servers...
                </div>
              ) : hasNoServers ? (
                <div className="text-sm text-muted-foreground p-3 bg-muted/50 rounded-lg">
                  No servers available. Please add a server first.
                </div>
              ) : (
                <select
                  value={selectedServerId}
                  onChange={(e) => setSelectedServerId(e.target.value)}
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                >
                  <option value="">Select a server...</option>
                  {servers?.map((server) => (
                    <option key={server.id} value={server.id}>
                      {server.name} ({server.hostname})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-foreground mb-1">
              Client (Optional)
            </label>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
            >
              <option value="">Inherit from domain or server</option>
              {clients?.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </div>

          {hasNoServers ? null : hasNoDomains && effectiveServerId ? (
            <div className="text-center py-4">
              <p className="text-muted-foreground">
                No domains available for this server. Add or import a domain first so mailbox provisioning has a target.
              </p>
            </div>
          ) : isLoadingDomains ? (
            <div className="text-center py-4">
              <p className="text-muted-foreground">Loading domains...</p>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Domain
                </label>
                <select
                  name="domainId"
                  value={formData.domainId}
                  onChange={handleChange}
                  disabled={!effectiveServerId}
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="">Select domain...</option>
                  {domains.map((domain) => (
                    <option key={domain.id} value={domain.id}>
                      {domain.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Email Address
                </label>
                <div className="flex">
                  <input
                    type="text"
                    name="localPart"
                    value={formData.localPart}
                    onChange={handleChange}
                    placeholder="contact"
                    className="flex-1 px-3 py-2 bg-background border border-border rounded-l-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                  />
                  <span className="px-3 py-2 bg-muted border border-l-0 border-border rounded-r-lg text-muted-foreground">
                    @{selectedDomain?.name || "domain.com"}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  name="displayName"
                  value={formData.displayName}
                  onChange={handleChange}
                  placeholder="John Doe"
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                />
              </div>

              <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={manualCredentials}
                    onChange={(event) =>
                      setManualCredentials(event.target.checked)
                    }
                    className="mt-0.5"
                  />
                  <span>
                    Use existing mailbox credentials instead of automatic server
                    provisioning.
                  </span>
                </label>

                {manualCredentials ? (
                  <div className="space-y-3 rounded-lg border border-border bg-background p-3">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        SMTP Username
                      </label>
                      <input
                        type="text"
                        value={credentials.smtpUsername}
                        onChange={(event) =>
                          setCredentials((current) => ({
                            ...current,
                            smtpUsername: event.target.value,
                          }))
                        }
                        placeholder={email || "user@example.com"}
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        SMTP Password
                      </label>
                      <input
                        type="password"
                        value={credentials.smtpPassword}
                        onChange={(event) =>
                          setCredentials((current) => ({
                            ...current,
                            smtpPassword: event.target.value,
                          }))
                        }
                        placeholder="Required"
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          IMAP Username
                        </label>
                        <input
                          type="text"
                          value={credentials.imapUsername}
                          onChange={(event) =>
                            setCredentials((current) => ({
                              ...current,
                              imapUsername: event.target.value,
                            }))
                          }
                          placeholder="Defaults to email/SMTP username"
                          className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          IMAP Password
                        </label>
                        <input
                          type="password"
                          value={credentials.imapPassword}
                          onChange={(event) =>
                            setCredentials((current) => ({
                              ...current,
                              imapPassword: event.target.value,
                            }))
                          }
                          placeholder="Defaults to SMTP password"
                          className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                        />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      This skips the missing Dovecot mailbox scripts and stores
                      the credentials directly for MVP use.
                    </p>
                  </div>
                ) : (
                  <p>
                    SMTP and IMAP credentials will be generated on the server
                    during provisioning. This action creates the mailbox and
                    stores the generated credentials automatically.
                  </p>
                )}
              </div>

              <div className="border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-foreground mb-3">Sending Limits</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">
                      Daily Limit
                    </label>
                    <input
                      type="number"
                      name="dailyLimit"
                      value={formData.dailyLimit}
                      onChange={handleChange}
                      min={1}
                      className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">
                      Hourly Limit
                    </label>
                    <input
                      type="number"
                      name="hourlyLimit"
                      value={formData.hourlyLimit}
                      onChange={handleChange}
                      min={1}
                      className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={hasNoServers || hasNoDomains || !effectiveServerId || !formData.domainId || !formData.localPart || createInbox.isPending}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {createInbox.isPending ? "Creating..." : "Create Inbox"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
