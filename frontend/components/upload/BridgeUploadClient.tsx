"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  SkipForward,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

const STEP_ORDER = [
  { key: "schema_check", title: "1. Schema Check" },
  { key: "leakage_guard", title: "2. Leakage Guard" },
  { key: "imputation", title: "3. Imputation" },
  { key: "prediction", title: "4. Fleet Model Prediction" },
  { key: "baseline", title: "5. Age-Only Baseline" },
  { key: "validation", title: "6. Optional Validation" },
] as const;

type StepKey = (typeof STEP_ORDER)[number]["key"];

interface StepResult {
  status: "ok" | "skipped" | "error" | string;
  message: string;
  counts?: Record<string, number>;
  present_columns?: string[];
  missing_columns?: string[];
  dropped_columns?: string[];
  filled_per_column?: Record<string, number>;
  age_formula?: string;
  label?: string;
  label_source?: string;
  accuracy?: number;
  f1_macro?: number;
  baseline_accuracy?: number;
  baseline_f1_macro?: number;
}

interface PredictionRow {
  bridge_id: string;
  bridge_age: number;
  p_good: number;
  p_fair: number;
  p_poor: number;
  predicted_class: string;
  age_only_class: string;
  recorded_class?: string;
}

interface ApiResponse {
  status: "ok" | "error";
  error?: string;
  data_label: string;
  input_data_label?: string;
  disclaimer: string;
  reference_year: number;
  input_summary?: {
    filename: string;
    size_bytes: number;
    parsed_rows: number;
    bad_lines_skipped: number;
    data_label: string;
  };
  steps: Partial<Record<StepKey, StepResult>>;
  predictions?: PredictionRow[];
}

function statusBadgeClass(status: string): string {
  if (status === "ok") {
    return "bg-slate-50 text-slate-800 border border-slate-200";
  }
  if (status === "skipped") {
    return "bg-slate-100 text-slate-700 border border-slate-300";
  }
  return "bg-slate-50 text-orange-700 border border-slate-200";
}

function classBadgeClass(cls: string): string {
  if (cls === "Good") {
    return "bg-slate-50 text-slate-800 border border-slate-200";
  }
  if (cls === "Fair") {
    return "bg-slate-50 text-orange-700 border border-slate-200";
  }
  return "bg-slate-50 text-orange-700 border border-slate-200";
}

interface BridgeUploadClientProps {
  minYear?: number;
  maxYear?: number;
}

export function BridgeUploadClient({
  minYear = 2011,
  maxYear = 2025,
}: BridgeUploadClientProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [referenceYear, setReferenceYear] = useState<string>(String(maxYear));
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [response, setResponse] = useState<ApiResponse | null>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const sortedPredictions = useMemo(() => {
    if (!response?.predictions) return [];
    const counts = new Map<string, number>();
    return [...response.predictions]
      .sort((a, b) => b.p_poor - a.p_poor)
      .map((row) => {
        const seen = counts.get(row.bridge_id) ?? 0;
        counts.set(row.bridge_id, seen + 1);
        return {
          ...row,
          rowKey: seen === 0 ? row.bridge_id : `${row.bridge_id}#${seen}`,
        };
      });
  }, [response]);

  async function submitFile(file: File) {
    const yearNum = Number(referenceYear);
    if (!Number.isInteger(yearNum) || yearNum < minYear || yearNum > maxYear) {
      setNetworkError(
        `reference_year must be an integer between ${minYear} and ${maxYear}.`
      );
      setResponse(null);
      return;
    }

    setSelectedFile(file);
    setLoading(true);
    setNetworkError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("reference_year", String(yearNum));

      const res = await fetch(`${API_BASE}/api/predict/bridges`, {
        method: "POST",
        body: formData,
      });

      const data = (await res.json()) as ApiResponse;
      setResponse(data);
    } catch (err) {
      setResponse(null);
      setNetworkError(
        err instanceof Error ? err.message : "Failed to connect to the prediction API."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleLoadSample() {
    setLoading(true);
    setNetworkError(null);
    try {
      const sampleRes = await fetch("/samples/sample_pa_bridges.csv");
      if (!sampleRes.ok) {
        throw new Error(`Failed to fetch sample CSV (HTTP ${sampleRes.status})`);
      }
      const blob = await sampleRes.blob();
      const sampleFile = new File([blob], "sample_pa_bridges.csv", {
        type: "text/csv",
      });
      await submitFile(sampleFile);
    } catch (err) {
      setLoading(false);
      setNetworkError(
        err instanceof Error ? err.message : "Unable to load sample CSV."
      );
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void submitFile(file);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void submitFile(file);
    }
  }

  function toggleStep(key: string) {
    setExpandedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const validationStep = response?.steps?.validation;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            Upload Pennsylvania NBI Bridge CSV
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
              dragActive
                ? "border-orange-600 bg-orange-50"
                : "border-slate-300 bg-slate-50"
            }`}
          >
            <Upload className="mx-auto mb-3 h-8 w-8 text-slate-500" />
            <p className="text-sm font-medium text-slate-900">
              Drag and drop an NBI CSV file here, or choose a file from disk
            </p>
            <p className="mt-1 text-xs text-slate-600">
              Processed strictly in memory (max 5 MB, max 5,000 rows).
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt,text/csv"
              onChange={handleFileChange}
              aria-label="Choose NBI bridge CSV file"
              className="hidden"
            />

            <div className="mt-4 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button
                type="button"
                variant="default"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                {loading ? "Processing..." : "Choose CSV File"}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={loading}
                onClick={() => void handleLoadSample()}
              >
                Load sample file
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-3 text-sm">
              <span className="font-medium text-slate-900">
                Reference Year ({minYear}–{maxYear}):
              </span>
              <input
                type="number"
                min={minYear}
                max={maxYear}
                value={referenceYear}
                onChange={(e) => setReferenceYear(e.target.value)}
                className="w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm text-slate-900"
              />
            </label>

            {selectedFile && (
              <p className="font-mono text-xs text-slate-600">
                Selected: {selectedFile.name} ({selectedFile.size.toLocaleString("en-US")} bytes)
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {(networkError || response?.status === "error") && (
        <Card className="border-slate-200 bg-slate-50">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-orange-700">
              <AlertCircle className="h-5 w-5" />
              Upload Processing Error
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-orange-700">
            <p>{networkError || response?.error}</p>
            {response?.steps?.schema_check?.missing_columns &&
              response.steps.schema_check.missing_columns.length > 0 && (
                <p className="font-mono text-xs">
                  Missing columns:{" "}
                  {response.steps.schema_check.missing_columns.join(", ")}
                </p>
              )}
            {response?.disclaimer && (
              <p className="text-xs text-slate-600">{response.disclaimer}</p>
            )}
          </CardContent>
        </Card>
      )}

      {response && (
        <div className="space-y-6">
          {/* Six Processing Step Cards */}
          <div className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">
              Pipeline Processing Steps
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {STEP_ORDER.map(({ key, title }) => {
                const step = response.steps?.[key];
                if (!step) return null;
                const isOpen = !!expandedSteps[key];
                return (
                  <Card key={key} className="flex flex-col">
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <CardTitle className="text-sm font-semibold">
                          {title}
                        </CardTitle>
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-xs font-medium ${statusBadgeClass(
                            step.status
                          )}`}
                        >
                          {step.status === "ok" && (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          {step.status === "skipped" && (
                            <SkipForward className="h-3 w-3" />
                          )}
                          {step.status === "error" && (
                            <AlertCircle className="h-3 w-3" />
                          )}
                          {step.status}
                        </span>
                      </div>
                    </CardHeader>
                    <CardContent className="flex-1 space-y-3 text-xs">
                      <p className="text-muted-foreground">{step.message}</p>

                      {step.counts && (
                        <div className="flex flex-wrap gap-2">
                          {Object.entries(step.counts).map(([k, v]) => (
                            <span
                              key={k}
                              className="rounded border border-border bg-muted/40 px-2 py-0.5 font-mono text-[11px] text-foreground"
                            >
                              {k}: {v}
                            </span>
                          ))}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleStep(key)}
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        {isOpen ? "Hide detail" : "Show detail"}
                      </button>

                      {isOpen && (
                        <pre className="max-h-44 overflow-auto rounded border border-border bg-muted/30 p-2 font-mono text-[11px] text-muted-foreground">
                          {JSON.stringify(step, null, 2)}
                        </pre>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Results Panel */}
          {response.status === "ok" && response.predictions && (
            <Card>
                  <CardHeader className="space-y-3 border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <CardTitle className="text-lg font-semibold text-slate-900">
                    Condition Predictions ({sortedPredictions.length} bridges)
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-orange-200 bg-orange-50 px-2.5 py-1 font-mono text-xs font-medium text-orange-700">
                      {response.data_label}
                    </span>
                    <span className="rounded border border-slate-300 bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-700">
                      {response.input_data_label || "USER_UPLOADED_UNVERIFIED"}
                    </span>
                    {validationStep?.status === "ok" && (
                      <span className="rounded border border-orange-200 bg-orange-50 px-2.5 py-1 font-mono text-xs font-medium text-orange-700">
                        VALIDATION_ONLY
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-slate-600">
                  {response.disclaimer}
                </p>

                {response.input_summary && (
                  <div className="flex flex-wrap gap-4 font-mono text-xs text-slate-600">
                    <span>file: {response.input_summary.filename}</span>
                    <span>rows: {response.input_summary.parsed_rows}</span>
                    <span>
                      bad_lines_skipped: {response.input_summary.bad_lines_skipped}
                    </span>
                    <span>reference_year: {response.reference_year}</span>
                  </div>
                )}

                {validationStep?.status === "ok" && (
                  <div className="flex flex-wrap items-center gap-4 rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-xs">
                    <span className="font-mono font-semibold text-orange-700">
                      {validationStep.label}
                    </span>
                    <span className="font-mono text-slate-900">
                      Fleet Accuracy: {validationStep.accuracy}
                    </span>
                    <span className="font-mono text-slate-900">
                      Fleet Macro F1: {validationStep.f1_macro}
                    </span>
                    <span className="font-mono text-slate-600">
                      Age-Only Accuracy: {validationStep.baseline_accuracy}
                    </span>
                    <span className="font-mono text-slate-600">
                      Age-Only Macro F1: {validationStep.baseline_f1_macro}
                    </span>
                  </div>
                )}
              </CardHeader>

              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40 font-mono text-xs text-muted-foreground">
                        <th className="px-4 py-3">bridge_id</th>
                        <th className="px-4 py-3 text-right">P(Good)</th>
                        <th className="px-4 py-3 text-right">P(Fair)</th>
                        <th className="px-4 py-3 text-right">P(Poor)</th>
                        <th className="px-4 py-3">Predicted Class</th>
                        <th className="px-4 py-3">Age-Only Class</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {sortedPredictions.map((row) => (
                        <tr
                          key={row.rowKey}
                          className="hover:bg-muted/20"
                        >
                          <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                            {row.bridge_id}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs">
                            {row.p_good.toFixed(4)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs">
                            {row.p_fair.toFixed(4)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-foreground">
                            {row.p_poor.toFixed(4)}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded px-2 py-0.5 font-mono text-xs ${classBadgeClass(
                                row.predicted_class
                              )}`}
                            >
                              {row.predicted_class}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded px-2 py-0.5 font-mono text-xs ${classBadgeClass(
                                row.age_only_class
                              )}`}
                            >
                              {row.age_only_class}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
