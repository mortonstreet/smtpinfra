"use client";

import { useMemo, useState } from "react";
import { Upload } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import {
  useBulkImportInboxes,
  useDomains,
  useServers,
  type BulkInboxImportSummary,
} from "@/hooks/api/useServers";
import { useClients } from "@/hooks/api/useSettings";
import { toast } from "sonner";

interface BulkImportInboxesModalProps {
  isOpen: boolean;
  onClose: () => void;
  serverId?: string;
  domainId?: string;
  clientId?: string;
}

export default function BulkImportInboxesModal({
  isOpen,
  onClose,
  serverId,
  domainId,
  clientId,
}: BulkImportInboxesModalProps) {
  const [localPartSchema, setLocalPartSchema] = useState<"first" | "firstlast" | "first.last" | "first_last" | "f.last" | "firstl">("first.last");
  const [selectedServerId, setSelectedServerId] = useState(serverId ?? "");
  const [selectedDomainId, setSelectedDomainId] = useState(domainId ?? "");
  const [selectedClientId, setSelectedClientId] = useState(clientId ?? "");
  const [csvContent, setCsvContent] = useState("");
  const [skipExisting, setSkipExisting] = useState(true);
  const [waitForProvisioning, setWaitForProvisioning] = useState(true);
  const [result, setResult] = useState<BulkInboxImportSummary | null>(null);

  const { data: servers } = useServers();
  const { data: clients } = useClients();
  const { data: domains } = useDomains((serverId ?? selectedServerId) || undefined);
  const importInboxes = useBulkImportInboxes();
  const effectiveServerId = serverId ?? selectedServerId;
  const effectiveDomainId = domainId ?? selectedDomainId;

  const canSubmit = useMemo(() => {
    return Boolean(csvContent.trim());
  }, [csvContent]);

  const handleClose = () => {
    setCsvContent("");
    setLocalPartSchema("first.last");
    setSkipExisting(true);
    setWaitForProvisioning(true);
    setResult(null);
    setSelectedServerId(serverId ?? "");
    setSelectedDomainId(domainId ?? "");
    setSelectedClientId(clientId ?? "");
    onClose();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith(".csv")) {
      toast.error("Please upload a CSV file");
      return;
    }

    const content = await file.text();
    setCsvContent(content);
    setResult(null);
  };

  const handleImport = async () => {
    try {
      const response = await importInboxes.mutateAsync({
        csvContent,
        serverId: effectiveServerId || undefined,
        domainId: effectiveDomainId || undefined,
        clientId: selectedClientId || undefined,
        localPartSchema,
        skipExisting,
        waitForProvisioning,
      });

      setResult(response);
      toast.success(
        `Imported ${response.created} inbox${response.created === 1 ? "" : "es"}`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import failed");
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Bulk Import Inboxes"
      subtitle="Upload names or mailbox rows and provision SMTP, IMAP, and mailbox credentials directly from the dashboard."
      className="max-w-xl"
    >
      <div className="max-h-[calc(100vh-12rem)] space-y-4 overflow-y-auto pr-1">
        {!serverId && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">Default server</label>
            <select
              value={selectedServerId}
              onChange={(event) => {
                setSelectedServerId(event.target.value);
                setSelectedDomainId("");
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="">Select a server...</option>
              {servers?.map((server) => (
                <option key={server.id} value={server.id}>
                  {server.name} ({server.hostname})
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Each row can override this with a <code className="rounded bg-muted px-1 py-0.5">server</code> or <code className="rounded bg-muted px-1 py-0.5">serverId</code> column.
            </p>
          </div>
        )}

        {!domainId && (
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">Default domain</label>
            <select
              value={selectedDomainId}
              onChange={(event) => setSelectedDomainId(event.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="">Select a domain...</option>
              {domains?.map((domain) => (
                <option key={domain.id} value={domain.id}>
                  {domain.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Each row can override this with a <code className="rounded bg-muted px-1 py-0.5">domain</code> or <code className="rounded bg-muted px-1 py-0.5">domainId</code> column.
            </p>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">Default client (optional)</label>
          <select
            value={selectedClientId}
            onChange={(event) => setSelectedClientId(event.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="">Inherit from domain or server</option>
            {clients?.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">
            Each row can override this with a <code className="rounded bg-muted px-1 py-0.5">client</code>, <code className="rounded bg-muted px-1 py-0.5">clientSlug</code>, or <code className="rounded bg-muted px-1 py-0.5">clientId</code> column.
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-foreground">Address schema</label>
          <select
            value={localPartSchema}
            onChange={(event) => setLocalPartSchema(event.target.value as typeof localPartSchema)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="first.last">first.last → john.doe</option>
            <option value="firstlast">firstlast → johndoe</option>
            <option value="first">first → john</option>
            <option value="firstl">firstl → johnd</option>
            <option value="f.last">f.last → j.doe</option>
            <option value="first_last">first_last → john_doe</option>
          </select>
          <p className="text-xs text-muted-foreground">
            Used when a row has <code className="rounded bg-muted px-1 py-0.5">firstName</code> and <code className="rounded bg-muted px-1 py-0.5">lastName</code> instead of a full email.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-foreground">CSV content</label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted/50">
              <Upload className="h-4 w-4" />
              Upload CSV
              <input type="file" accept=".csv" className="hidden" onChange={handleFileChange} />
            </label>
          </div>

          <textarea
            value={csvContent}
            onChange={(event) => {
              setCsvContent(event.target.value);
              setResult(null);
            }}
            rows={5}
            placeholder={"firstName,lastName,domain\nAlice,Nguyen,example.com\nMarcus,Lee,example.com"}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm"
          />

          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">Supported columns</p>
            <p className="mt-0.5 leading-relaxed">
              <code className="rounded bg-muted px-1 py-0.5">email</code>, <code className="rounded bg-muted px-1 py-0.5">localPart</code>, or <code className="rounded bg-muted px-1 py-0.5">firstName</code> + <code className="rounded bg-muted px-1 py-0.5">lastName</code>, plus optional <code className="rounded bg-muted px-1 py-0.5">displayName</code>, <code className="rounded bg-muted px-1 py-0.5">domain</code>, <code className="rounded bg-muted px-1 py-0.5">serverId</code>, <code className="rounded bg-muted px-1 py-0.5">clientId</code>, <code className="rounded bg-muted px-1 py-0.5">smtpPassword</code>, <code className="rounded bg-muted px-1 py-0.5">dailyLimit</code>, <code className="rounded bg-muted px-1 py-0.5">hourlyLimit</code>.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
            <input
              type="checkbox"
              checked={skipExisting}
              onChange={(event) => setSkipExisting(event.target.checked)}
              className="mt-0.5 rounded border-border"
            />
            <span>
              <span className="font-medium text-foreground">Skip existing inboxes</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Existing mailboxes are reported as skipped instead of failing the batch.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
            <input
              type="checkbox"
              checked={waitForProvisioning}
              onChange={(event) => setWaitForProvisioning(event.target.checked)}
              className="mt-0.5 rounded border-border"
            />
            <span>
              <span className="font-medium text-foreground">Wait for mailbox provisioning</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Keep the import open until SMTP/IMAP credentials are provisioned for each row.
              </span>
            </span>
          </label>
        </div>

        {result && (
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">Created</p>
                <p className="text-2xl font-semibold text-foreground">{result.created}</p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">Skipped</p>
                <p className="text-2xl font-semibold text-foreground">{result.skipped}</p>
              </div>
              <div className="rounded-lg bg-muted/40 p-3">
                <p className="text-xs uppercase text-muted-foreground">Failed</p>
                <p className="text-2xl font-semibold text-foreground">{result.failed}</p>
              </div>
            </div>

            <div className="max-h-56 space-y-2 overflow-y-auto rounded-lg border border-border p-3">
              {result.results.map((row) => (
                <div key={`${row.rowNumber}-${row.email ?? row.status}`} className="flex items-start justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">
                      Row {row.rowNumber}
                      {row.email ? ` · ${row.email}` : ""}
                    </p>
                    <p className="text-muted-foreground">{row.detail}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.status === "created"
                        ? "bg-green-100 text-green-700"
                        : row.status === "skipped"
                          ? "bg-amber-100 text-amber-700"
                          : "bg-red-100 text-red-700"
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!canSubmit || importInboxes.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {importInboxes.isPending ? "Importing..." : "Import inboxes"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
