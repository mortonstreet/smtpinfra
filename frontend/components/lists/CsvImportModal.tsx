"use client";

import { useState, useCallback } from "react";
import { useLists, useUploadCsv, usePreviewImport, useExecuteImport } from "@/hooks/api/useLists";
import { Modal } from '@/components/ui/modal';
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Upload, FileText, AlertCircle, Check, ChevronRight, ChevronLeft } from "lucide-react";
import { ColumnMapping, DeduplicationOptions, CsvParseResponse, ImportPreviewResponse } from "@shared/types/src";

interface CsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  listId?: string | null;
}

const LEAD_FIELDS = [
  { value: "email", label: "Email *", required: true },
  { value: "firstName", label: "First Name" },
  { value: "lastName", label: "Last Name" },
  { value: "company", label: "Company" },
  { value: "phone", label: "Phone" },
  { value: "website", label: "Website" },
  { value: "location", label: "Location" },
  { value: "skip", label: "Skip this column" },
];

type Step = "select-list" | "upload" | "mapping" | "preview" | "importing" | "complete";

export function CsvImportModal({ isOpen, onClose, listId: initialListId }: CsvImportModalProps) {
  const [step, setStep] = useState<Step>(initialListId ? "upload" : "select-list");
  const [selectedListId, setSelectedListId] = useState<string | null>(initialListId || null);
  const [file, setFile] = useState<File | null>(null);
  const [fileContent, setFileContent] = useState<string>("");
  const [parseResult, setParseResult] = useState<CsvParseResponse | null>(null);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});
  const [deduplicationOptions, setDeduplicationOptions] = useState<DeduplicationOptions>({
    skipDuplicatesWithinList: true,
    skipDuplicatesGlobally: false,
    skipBlockedEmails: true,
    skipUnsubscribedEmails: true,
  });
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    duplicateCount: number;
    errorCount: number;
  } | null>(null);

  const { data: listsData } = useLists({ limit: 100 });
  const uploadCsv = useUploadCsv(selectedListId || "");
  const previewImport = usePreviewImport(selectedListId || "");
  const executeImport = useExecuteImport(selectedListId || "");

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    if (!selectedFile.name.endsWith(".csv")) {
      toast.error("Please select a CSV file");
      return;
    }

    setFile(selectedFile);

    const reader = new FileReader();
    reader.onload = async (event) => {
      const content = event.target?.result as string;
      setFileContent(content);

      try {
        const result = await uploadCsv.mutateAsync({
          fileName: selectedFile.name,
          fileContent: content,
        });
        setParseResult(result);

        // Auto-map columns
        const mapping: ColumnMapping = {};
        result.headers.forEach((header) => {
          const lowerHeader = header.toLowerCase().replace(/[^a-z]/g, "");
          if (lowerHeader.includes("email")) mapping[header] = "email";
          else if (lowerHeader.includes("firstname") || lowerHeader === "first") mapping[header] = "firstName";
          else if (lowerHeader.includes("lastname") || lowerHeader === "last") mapping[header] = "lastName";
          else if (lowerHeader.includes("company") || lowerHeader.includes("organization")) mapping[header] = "company";
          else if (lowerHeader.includes("phone") || lowerHeader.includes("mobile")) mapping[header] = "phone";
          else if (lowerHeader.includes("website") || lowerHeader.includes("url")) mapping[header] = "website";
          else if (lowerHeader.includes("location") || lowerHeader.includes("city") || lowerHeader.includes("country")) mapping[header] = "location";
          else mapping[header] = "skip";
        });
        setColumnMapping(mapping);

        setStep("mapping");
      } catch {
        toast.error("Failed to parse CSV file");
      }
    };
    reader.readAsText(selectedFile);
  }, [uploadCsv]);

  const handlePreview = async () => {
    if (!columnMapping.email && !Object.values(columnMapping).includes("email")) {
      toast.error("Please map an email column");
      return;
    }

    try {
      const result = await previewImport.mutateAsync({
        fileName: file!.name,
        fileContent,
        columnMapping,
        deduplicationOptions,
      });
      setPreview(result);
      setStep("preview");
    } catch {
      toast.error("Failed to preview import");
    }
  };

  const handleImport = async () => {
    setStep("importing");

    try {
      const result = await executeImport.mutateAsync({
        fileName: file!.name,
        fileContent,
        columnMapping,
        deduplicationOptions,
      });
      setImportResult(result);
      setStep("complete");
    } catch {
      toast.error("Import failed");
      setStep("preview");
    }
  };

  const handleClose = () => {
    setStep(initialListId ? "upload" : "select-list");
    setSelectedListId(initialListId || null);
    setFile(null);
    setFileContent("");
    setParseResult(null);
    setColumnMapping({});
    setPreview(null);
    setImportResult(null);
    onClose();
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} title="Import Leads from CSV" className="max-w-2xl">
      <div className="space-y-6">
        {/* Progress Steps */}
        <div className="flex items-center gap-2 text-sm">
          {["select-list", "upload", "mapping", "preview", "complete"].map((s, i) => (
            <div key={s} className="flex items-center">
              <span
                className={`px-2 py-1 rounded ${
                  step === s
                    ? "bg-primary text-primary-foreground"
                    : ["complete"].includes(step) || i < ["select-list", "upload", "mapping", "preview", "complete"].indexOf(step)
                    ? "bg-green-100 text-green-700"
                    : "bg-secondary text-muted-foreground"
                }`}
              >
                {i + 1}. {s === "select-list" ? "List" : s.charAt(0).toUpperCase() + s.slice(1)}
              </span>
              {i < 4 && <ChevronRight className="w-4 h-4 text-muted-foreground mx-1" />}
            </div>
          ))}
        </div>

        {/* Step 1: Select List */}
        {step === "select-list" && (
          <div className="space-y-4">
            <p className="text-muted-foreground">Select a list to import leads into:</p>
            <div className="grid gap-2 max-h-64 overflow-y-auto">
              {listsData?.data?.map((list) => (
                <button
                  key={list.id}
                  onClick={() => {
                    setSelectedListId(list.id);
                    setStep("upload");
                  }}
                  className={`p-4 border rounded-lg text-left hover:bg-secondary/50 transition-colors ${
                    selectedListId === list.id ? "border-primary bg-primary/5" : ""
                  }`}
                >
                  <p className="font-medium">{list.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {list.leadCount.toLocaleString()} leads
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 2: Upload */}
        {step === "upload" && (
          <div className="space-y-4">
            <div className="border-2 border-dashed rounded-lg p-8 text-center">
              <input
                type="file"
                accept=".csv"
                onChange={handleFileSelect}
                className="hidden"
                id="csv-upload"
              />
              <label
                htmlFor="csv-upload"
                className="cursor-pointer flex flex-col items-center gap-3"
              >
                <Upload className="w-12 h-12 text-muted-foreground" />
                <div>
                  <p className="font-medium">Click to upload CSV</p>
                  <p className="text-sm text-muted-foreground">
                    or drag and drop your file here
                  </p>
                </div>
              </label>
            </div>
            {uploadCsv.isPending && (
              <div className="text-center text-muted-foreground">
                Parsing file...
              </div>
            )}
          </div>
        )}

        {/* Step 3: Column Mapping */}
        {step === "mapping" && parseResult && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <FileText className="w-4 h-4" />
              <span>{file?.name}</span>
              <span>•</span>
              <span>{parseResult.totalRows.toLocaleString()} rows</span>
            </div>

            <div className="space-y-3">
              <p className="font-medium">Map columns to lead fields:</p>
              <div className="grid gap-2 max-h-48 overflow-y-auto">
                {parseResult.headers.map((header) => (
                  <div key={header} className="flex items-center gap-4">
                    <span className="w-1/3 text-sm truncate">{header}</span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    <select
                      value={columnMapping[header] || "skip"}
                      onChange={(e) =>
                        setColumnMapping((prev) => ({
                          ...prev,
                          [header]: e.target.value,
                        }))
                      }
                      className="flex-1 px-3 py-1.5 border rounded-md text-sm"
                    >
                      {LEAD_FIELDS.map((field) => (
                        <option key={field.value} value={field.value}>
                          {field.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-4 border-t">
              <p className="font-medium">Deduplication options:</p>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={deduplicationOptions.skipDuplicatesWithinList}
                  onChange={(e) =>
                    setDeduplicationOptions((prev) => ({
                      ...prev,
                      skipDuplicatesWithinList: e.target.checked,
                    }))
                  }
                  className="rounded"
                />
                <span className="text-sm">Skip duplicates within this list</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={deduplicationOptions.skipDuplicatesGlobally}
                  onChange={(e) =>
                    setDeduplicationOptions((prev) => ({
                      ...prev,
                      skipDuplicatesGlobally: e.target.checked,
                    }))
                  }
                  className="rounded"
                />
                <span className="text-sm">Skip leads that exist in other lists</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={deduplicationOptions.skipBlockedEmails}
                  onChange={(e) =>
                    setDeduplicationOptions((prev) => ({
                      ...prev,
                      skipBlockedEmails: e.target.checked,
                    }))
                  }
                  className="rounded"
                />
                <span className="text-sm">Skip blocked emails</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={deduplicationOptions.skipUnsubscribedEmails}
                  onChange={(e) =>
                    setDeduplicationOptions((prev) => ({
                      ...prev,
                      skipUnsubscribedEmails: e.target.checked,
                    }))
                  }
                  className="rounded"
                />
                <span className="text-sm">Skip unsubscribed emails</span>
              </label>
            </div>

            <div className="flex justify-between pt-4">
              <Button variant="secondary" onClick={() => setStep("upload")}>
                <ChevronLeft className="w-4 h-4 mr-2" />
                Back
              </Button>
              <Button onClick={handlePreview} disabled={previewImport.isPending}>
                {previewImport.isPending ? "Previewing..." : "Preview Import"}
              </Button>
            </div>
          </div>
        )}

        {/* Step 4: Preview */}
        {step === "preview" && preview && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 border rounded-lg text-center">
                <p className="text-2xl font-bold text-green-600">{preview.toImport}</p>
                <p className="text-sm text-muted-foreground">Leads to import</p>
              </div>
              <div className="p-4 border rounded-lg text-center">
                <p className="text-2xl font-bold">{preview.totalRows}</p>
                <p className="text-sm text-muted-foreground">Total rows</p>
              </div>
              <div className="p-4 border rounded-lg text-center">
                <p className="text-2xl font-bold text-yellow-600">{preview.duplicates}</p>
                <p className="text-sm text-muted-foreground">Duplicates</p>
              </div>
              <div className="p-4 border rounded-lg text-center">
                <p className="text-2xl font-bold text-red-600">
                  {preview.blocked + preview.unsubscribed}
                </p>
                <p className="text-sm text-muted-foreground">Blocked/Unsubscribed</p>
              </div>
            </div>

            {preview.errors.length > 0 && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
                <div className="flex items-center gap-2 text-red-700 mb-2">
                  <AlertCircle className="w-4 h-4" />
                  <span className="font-medium">{preview.errors.length} errors found</span>
                </div>
                <div className="text-sm text-red-600 max-h-24 overflow-y-auto">
                  {preview.errors.slice(0, 5).map((error, i) => (
                    <p key={i}>Row {error.row}: {error.error}</p>
                  ))}
                  {preview.errors.length > 5 && (
                    <p>... and {preview.errors.length - 5} more</p>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-between pt-4">
              <Button variant="secondary" onClick={() => setStep("mapping")}>
                <ChevronLeft className="w-4 h-4 mr-2" />
                Back
              </Button>
              <Button onClick={handleImport} disabled={preview.toImport === 0}>
                Import {preview.toImport} Leads
              </Button>
            </div>
          </div>
        )}

        {/* Step 5: Importing */}
        {step === "importing" && (
          <div className="text-center py-8">
            <div className="animate-spin w-12 h-12 border-4 border-primary border-t-transparent rounded-full mx-auto mb-4" />
            <p className="font-medium">Importing leads...</p>
            <p className="text-sm text-muted-foreground">This may take a moment</p>
          </div>
        )}

        {/* Step 6: Complete */}
        {step === "complete" && importResult && (
          <div className="text-center py-8 space-y-4">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto">
              <Check className="w-8 h-8 text-green-600" />
            </div>
            <div>
              <p className="text-xl font-semibold">Import Complete!</p>
              <p className="text-muted-foreground">
                Successfully imported {importResult.importedCount.toLocaleString()} leads
              </p>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-4">
              <div className="p-3 bg-green-50 rounded-lg">
                <p className="text-lg font-bold text-green-600">{importResult.importedCount}</p>
                <p className="text-xs text-muted-foreground">Imported</p>
              </div>
              <div className="p-3 bg-yellow-50 rounded-lg">
                <p className="text-lg font-bold text-yellow-600">{importResult.duplicateCount}</p>
                <p className="text-xs text-muted-foreground">Duplicates</p>
              </div>
              <div className="p-3 bg-red-50 rounded-lg">
                <p className="text-lg font-bold text-red-600">{importResult.errorCount}</p>
                <p className="text-xs text-muted-foreground">Errors</p>
              </div>
            </div>
            <Button onClick={handleClose} className="mt-4">
              Done
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
