"use client";

import { useState } from "react";
import { X, Server, Eye, EyeOff } from "lucide-react";
import { useCreateServer, useTestServerConnection } from "@/hooks/api/useServers";
import { useClients } from "@/hooks/api/useSettings";
import { toast } from "sonner";

interface AddServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  clientId?: string;
}

export default function AddServerModal({ isOpen, onClose, clientId }: AddServerModalProps) {
  const [step, setStep] = useState(1);
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    clientId: clientId ?? "",
    name: "",
    hostname: "",
    ipAddress: "",
    provider: "",
    smtpHost: "",
    smtpPort: 587,
    smtpUsername: "",
    smtpPassword: "",
    smtpSecure: false,
    smtpTls: true,
    enableImap: false,
    imapHost: "",
    imapPort: 993,
    imapUsername: "",
    imapPassword: "",
    imapSecure: true,
    imapTls: true,
    enableSsh: false,
    sshPort: 22,
  });

  const createServer = useCreateServer();
  const testConnection = useTestServerConnection();
  const { data: clients } = useClients();

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    let parsedValue: string | number | boolean = value;

    if (type === "checkbox") {
      parsedValue = (e.target as HTMLInputElement).checked;
    } else if (type === "number") {
      parsedValue = value === "" ? 0 : parseInt(value, 10);
    }

    // Auto-set smtpSecure based on port: 465 = SSL/TLS, everything else = STARTTLS
    if (name === "smtpPort") {
      const port = value === "" ? 0 : parseInt(value, 10);
      setFormData((prev) => ({
        ...prev,
        smtpPort: port,
        smtpSecure: port === 465,
        smtpTls: port !== 465,
      }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [name]: parsedValue,
    }));
  };

  const handleSubmit = async () => {
    try {
      const result = await createServer.mutateAsync({
        clientId: formData.clientId || undefined,
        name: formData.name,
        hostname: formData.hostname,
        ipAddress: formData.ipAddress,
        provider: formData.provider || undefined,
        smtpConfig: {
          host: formData.smtpHost || formData.hostname,
          port: formData.smtpPort,
          username: formData.smtpUsername,
          password: formData.smtpPassword,
          secure: formData.smtpSecure,
          tls: formData.smtpTls,
        },
        imapConfig: formData.enableImap && formData.imapUsername && formData.imapPassword
          ? {
              host: formData.imapHost || formData.hostname,
              port: formData.imapPort,
              username: formData.imapUsername,
              password: formData.imapPassword,
              secure: formData.imapSecure,
              tls: formData.imapTls,
            }
          : undefined,
        sshConfig: formData.enableSsh
          ? { port: formData.sshPort }
          : undefined,
      });
      const serverName = formData.name;
      const serverId = result.id;
      handleClose();
      // Auto-test connection immediately after creation
      const toastId = toast.loading(`Testing connection to ${serverName}...`);
      testConnection.mutateAsync(serverId).then((r) => {
        if (r.connected) {
          toast.success(`${serverName} connected! (${r.responseTime}ms)`, { id: toastId });
        } else {
          toast.error(`${serverName} added but connection failed: ${r.error || "Unknown error"}`, { id: toastId });
        }
      }).catch((err) => {
        toast.error(`${serverName} added but connection failed: ${err?.message ?? "Unknown error"}`, { id: toastId });
      });
    } catch {
      toast.error("Failed to add server");
    }
  };

  const handleClose = () => {
    setStep(1);
    setFormData({
      clientId: clientId ?? "",
      name: "",
      hostname: "",
      ipAddress: "",
      provider: "",
      smtpHost: "",
      smtpPort: 587,
      smtpUsername: "",
      smtpPassword: "",
      smtpSecure: false,
      smtpTls: true,
      enableImap: false,
      imapHost: "",
      imapPort: 993,
      imapUsername: "",
      imapPassword: "",
      imapSecure: true,
      imapTls: true,
      enableSsh: false,
      sshPort: 22,
    });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={handleClose} />
      <div className="relative bg-card border border-border rounded-xl shadow-xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-card border-b border-border px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Server className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-foreground">Add Server</h2>
              <p className="text-sm text-muted-foreground">Step {step} of 2</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 hover:bg-muted rounded-lg transition-colors"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>

        <div className="p-6">
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Client (Optional)
                </label>
                <select
                  name="clientId"
                  value={formData.clientId}
                  onChange={handleChange}
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                >
                  <option value="">No client</option>
                  {clients?.map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Server Name
                </label>
                <input
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g., Primary Mail Server"
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Hostname
                </label>
                <input
                  type="text"
                  name="hostname"
                  value={formData.hostname}
                  onChange={handleChange}
                  placeholder="e.g., mail.example.com"
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  IP Address
                </label>
                <input
                  type="text"
                  name="ipAddress"
                  value={formData.ipAddress}
                  onChange={handleChange}
                  placeholder="e.g., 192.168.1.100"
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1">
                  Provider (Optional)
                </label>
                <select
                  name="provider"
                  value={formData.provider}
                  onChange={handleChange}
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                >
                  <option value="">Select provider...</option>
                  <option value="racknerd">RackNerd</option>
                  <option value="aws">AWS</option>
                  <option value="gcp">Google Cloud</option>
                  <option value="azure">Azure</option>
                  <option value="digitalocean">DigitalOcean</option>
                  <option value="hetzner">Hetzner</option>
                  <option value="linode">Linode</option>
                  <option value="vultr">Vultr</option>
                  <option value="ovh">OVH</option>
                  <option value="contabo">Contabo</option>
                  <option value="hostinger">Hostinger</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold text-foreground mb-3">SMTP Configuration</h3>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        SMTP Host
                      </label>
                      <input
                        type="text"
                        name="smtpHost"
                        value={formData.smtpHost}
                        onChange={handleChange}
                        placeholder={formData.hostname || "smtp.example.com"}
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        Port
                      </label>
                      <input
                        type="number"
                        name="smtpPort"
                        value={formData.smtpPort}
                        onChange={handleChange}
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      name="smtpUsername"
                      value={formData.smtpUsername}
                      onChange={handleChange}
                      placeholder="username"
                      className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? "text" : "password"}
                        name="smtpPassword"
                        value={formData.smtpPassword}
                        onChange={handleChange}
                        placeholder="password"
                        className="w-full px-3 py-2 pr-10 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="smtpSecure"
                        checked={formData.smtpSecure}
                        onChange={handleChange}
                        className="rounded border-border"
                      />
                      <span className="text-sm text-foreground">SSL/TLS</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="smtpTls"
                        checked={formData.smtpTls}
                        onChange={handleChange}
                        className="rounded border-border"
                      />
                      <span className="text-sm text-foreground">STARTTLS</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="border-t border-border pt-6">
                <label className="flex items-center gap-2 mb-4">
                  <input
                    type="checkbox"
                    name="enableImap"
                    checked={formData.enableImap}
                    onChange={handleChange}
                    className="rounded border-border"
                  />
                  <span className="text-sm font-semibold text-foreground">Enable IMAP (for receiving emails)</span>
                </label>

                {formData.enableImap && (
                  <div className="space-y-4 pl-6 border-l-2 border-primary/20">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          IMAP Host
                        </label>
                        <input
                          type="text"
                          name="imapHost"
                          value={formData.imapHost}
                          onChange={handleChange}
                          placeholder={formData.hostname || "imap.example.com"}
                          className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1">
                          Port
                        </label>
                        <input
                          type="number"
                          name="imapPort"
                          value={formData.imapPort}
                          onChange={handleChange}
                          className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        Dovecot Master User
                      </label>
                      <p className="text-xs text-muted-foreground mb-1">Used to access all mailboxes on this server. Set up with <code>setup-dovecot.sh</code>.</p>
                      <input
                        type="text"
                        name="imapUsername"
                        value={formData.imapUsername}
                        onChange={handleChange}
                        placeholder="imapmaster"
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1">
                        Master User Password
                      </label>
                      <input
                        type="password"
                        name="imapPassword"
                        value={formData.imapPassword}
                        onChange={handleChange}
                        placeholder="password"
                        className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-border pt-6">
                <label className="flex items-center gap-2 mb-2">
                  <input
                    type="checkbox"
                    name="enableSsh"
                    checked={formData.enableSsh}
                    onChange={handleChange}
                    className="rounded border-border"
                  />
                  <span className="text-sm font-semibold text-foreground">Enable SSH Provisioning</span>
                </label>
                <p className="text-xs text-muted-foreground mb-4 ml-6">
                  Automatically creates Dovecot mailboxes when inboxes are added. Requires <code>SSH_PROVISION_PRIVATE_KEY</code> env var and <code>setup-provision-user.sh</code> run on the server.
                </p>

                {formData.enableSsh && (
                  <div className="pl-6 border-l-2 border-primary/20">
                    <label className="block text-sm font-medium text-foreground mb-1">SSH Port</label>
                    <input
                      type="number"
                      name="sshPort"
                      value={formData.sshPort}
                      onChange={handleChange}
                      className="w-32 px-3 py-2 bg-background border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent"
                    />
                    <p className="text-xs text-muted-foreground mt-1">Host defaults to server hostname. User is always <code>provision</code>.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="sticky bottom-0 bg-card border-t border-border px-6 py-4 flex justify-between">
          {step > 1 ? (
            <button
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              Back
            </button>
          ) : (
            <button
              onClick={handleClose}
              className="px-4 py-2 text-muted-foreground hover:text-foreground transition-colors"
            >
              Cancel
            </button>
          )}

          {step < 2 ? (
            <button
              onClick={() => setStep(step + 1)}
              disabled={!formData.name || !formData.hostname || !formData.ipAddress}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={!formData.smtpUsername || !formData.smtpPassword || createServer.isPending}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {createServer.isPending ? "Adding..." : testConnection.isPending ? "Testing..." : "Add Server"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
