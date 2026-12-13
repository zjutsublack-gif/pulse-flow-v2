import React, { useCallback, useRef, useState } from 'react';
import {
  Upload,
  X,
  CheckCircle2,
  FileSpreadsheet,
  AlertCircle,
  Loader2,
  Minus,
  Maximize2,
} from 'lucide-react';
import { parseGoogleMapsCsv, type ParsedCsvSummary } from '../utils/csvParser.ts';
import { createLeadListWithLeads, deleteLeadListAndLeads } from '../lib/firestore.ts';
import { FIRESTORE_UPGRADE_URL } from '../lib/firebase.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

interface CsvImporterModalProps {
  isOpen: boolean;
  minimized?: boolean;
  onMinimizedChange?: (minimized: boolean) => void;
  onClose: () => void;
  onImported?: (listId: string, wasMinimized?: boolean) => void;
}

export function CsvImporterModal({
  isOpen,
  minimized = false,
  onMinimizedChange,
  onClose,
  onImported,
}: CsvImporterModalProps) {
  const { user, settings, leads, contactedIdentifiersSet, registerImportedList, notify } = useWorkspace();

  const [file, setFile] = useState<File | null>(null);
  const [listName, setListName] = useState('');
  const [autoTag, setAutoTag] = useState(true);
  const [excludeClosed, setExcludeClosed] = useState(true);
  const [deduplicate, setDeduplicate] = useState(true);
  const [excludePreviouslyContacted, setExcludePreviouslyContacted] = useState(true);

  const [parsing, setParsing] = useState(false);
  const [summary, setSummary] = useState<ParsedCsvSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ saved: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const partialListIdRef = useRef<string | null>(null);

  const runParse = useCallback(
    async (
      targetFile: File,
      opts: {
        autoTag: boolean;
        excludeClosed: boolean;
        deduplicate: boolean;
        excludePreviouslyContacted: boolean;
      }
    ) => {
      setParsing(true);
      setError(null);
      try {
        const existingPlaceIdsSet = new Set(
          leads.map((l) => l.googlePlaceId).filter(Boolean)
        );
        const parsed = await parseGoogleMapsCsv(targetFile, {
          ...opts,
          existingContactedSet: contactedIdentifiersSet,
          existingPlaceIdsSet,
          customAutoTagRules: settings?.autoTagRules,
        });
        setSummary(parsed);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to parse CSV file');
      } finally {
        setParsing(false);
      }
    },
    [contactedIdentifiersSet, leads, settings?.autoTagRules]
  );

  const handleFileSelect = (selected: File) => {
    setFile(selected);
    setListName(selected.name.replace(/\.csv$/i, ''));
    void runParse(selected, {
      autoTag,
      excludeClosed,
      deduplicate,
      excludePreviouslyContacted,
    });
  };

  const handleToggleChange = (
    key: 'autoTag' | 'excludeClosed' | 'deduplicate' | 'excludePreviouslyContacted',
    nextVal: boolean
  ) => {
    const nextOpts = {
      autoTag,
      excludeClosed,
      deduplicate,
      excludePreviouslyContacted,
      [key]: nextVal,
    };
    if (key === 'autoTag') setAutoTag(nextVal);
    if (key === 'excludeClosed') setExcludeClosed(nextVal);
    if (key === 'deduplicate') setDeduplicate(nextVal);
    if (key === 'excludePreviouslyContacted') setExcludePreviouslyContacted(nextVal);

    if (file) {
      void runParse(file, nextOpts);
    }
  };

  const handleCancelOrClose = useCallback(() => {
    if (importing) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      const partialId = partialListIdRef.current;
      partialListIdRef.current = null;
      if (partialId && user) {
        void deleteLeadListAndLeads(user.uid, partialId).catch(() => undefined);
      }
      setImporting(false);
      setProgress({ saved: 0, total: 0 });
      notify('CSV import cancelled', 'info');
    }
    setError(null);
    setFile(null);
    setSummary(null);
    setListName('');
    onClose();
  }, [importing, notify, onClose, user]);

  const handleConfirmImport = async () => {
    if (!user || !file || !summary) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    partialListIdRef.current = null;

    setImporting(true);
    setError(null);
    setProgress({ saved: 0, total: summary.eligibleLeads.length });
    try {
      const result = await createLeadListWithLeads({
        uid: user.uid,
        listMeta: {
          name: listName.trim() || file.name,
          fileName: file.name,
          totalRows: summary.totalRows,
          eligibleCount: summary.eligibleLeads.length,
          noWebsiteCount: summary.noWebsiteCount,
          openCount: summary.openCount,
          closedCount: summary.closedCount,
          hasEmailCount: summary.hasEmailCount,
          hasPhoneCount: summary.hasPhoneCount,
          excludedDuplicates: summary.excludedDuplicates,
          excludedPreviouslyContacted: summary.excludedPreviouslyContacted,
        },
        leads: summary.eligibleLeads,
        onProgress: (saved, total) => setProgress({ saved, total }),
        onListCreated: (listId) => {
          partialListIdRef.current = listId;
        },
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      partialListIdRef.current = null;
      abortControllerRef.current = null;
      registerImportedList(result.list, result.leads, result.chunkMap);
      notify(
        `Imported ${summary.eligibleLeads.length.toLocaleString()} leads into "${result.list.name}"`,
        'success'
      );
      onImported?.(result.list.id, minimized);
      setFile(null);
      setSummary(null);
      setListName('');
      onMinimizedChange?.(false);
      onClose();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      onMinimizedChange?.(false);
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setImporting(false);
      }
    }
  };

  if (!isOpen) return null;

  const pct = progress.total > 0 ? Math.round((progress.saved / progress.total) * 100) : 0;

  if (minimized) {
    return (
      <div className="fixed bottom-20 md:bottom-5 left-4 md:left-[96px] z-40 w-80 bg-white rounded-2xl border border-black/10 shadow-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {importing ? (
              <Loader2 className="w-4 h-4 text-[#5B5CE6] animate-spin shrink-0" />
            ) : (
              <FileSpreadsheet className="w-4 h-4 text-[#5B5CE6] shrink-0" />
            )}
            <p className="text-xs font-bold text-[#18181B] truncate">
              {listName || file?.name || 'CSV Lead Import'}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onMinimizedChange?.(false)}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-[#18181B] hover:bg-zinc-100 cursor-pointer"
              title="Restore upload popup"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCancelOrClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
              title={importing ? 'Cancel background upload' : 'Close'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {importing ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-600 tabular-nums">
              <span>Uploading in background...</span>
              <span className="font-semibold">
                {progress.saved.toLocaleString()} / {progress.total.toLocaleString()} ({pct}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden">
              <div
                className="h-full bg-[#5B5CE6] transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-zinc-500">
            {summary
              ? `${summary.eligibleLeads.length.toLocaleString()} leads ready to import`
              : 'Click expand to select a CSV file'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-[24px] border border-black/10 shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
        <div className="flex items-center justify-between pb-4 border-b border-black/5">
          <div>
            <h2 className="text-lg font-bold text-[#18181B]">Import Google Maps CSV Leads</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Supports 52-column Google Maps datasets and custom contact CSVs with automatic tagging & exclusion checks.
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onMinimizedChange?.(true)}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              title="Minimize to run in background"
            >
              <Minus className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleCancelOrClose}
              className="p-2 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              title={importing ? 'Cancel upload and close' : 'Close'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          {/* Dropzone */}
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (importing) return;
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) handleFileSelect(dropped);
            }}
            className={`block border-2 border-dashed border-zinc-200 rounded-2xl p-6 text-center transition-colors bg-[#F8F9FB] ${
              importing ? 'opacity-60 cursor-not-allowed' : 'hover:border-[#5B5CE6] cursor-pointer'
            }`}
          >
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={importing}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelect(f);
              }}
            />
            {file ? (
              <div className="flex items-center justify-center gap-3">
                <FileSpreadsheet className="w-8 h-8 text-[#5B5CE6]" />
                <div className="text-left">
                  <p className="text-sm font-semibold text-[#18181B]">{file.name}</p>
                  <p className="text-xs text-zinc-500 tabular-nums">
                    {(file.size / 1024).toFixed(1)} KB · Click or drop another CSV to replace
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <Upload className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="mt-2 text-sm font-semibold text-[#18181B]">
                  Drop your Google Maps CSV here or click to browse
                </p>
                <p className="mt-1 text-xs text-zinc-500">
                  Auto-maps Name, Category, Status, Rating, Reviews, Highlight, Phone Standard Format, Email 1/2, Website & Clean URL
                </p>
              </div>
            )}
          </label>

          {/* List Name */}
          <div>
            <label className="block text-xs font-semibold text-zinc-700 mb-1.5">List Name</label>
            <input
              type="text"
              value={listName}
              disabled={importing}
              onChange={(e) => setListName(e.target.value)}
              placeholder="e.g. Austin & Orlando Roofing Leads"
              className="w-full h-10 px-3.5 rounded-xl border border-black/10 text-sm outline-none focus:border-[#5B5CE6] disabled:opacity-60"
            />
          </div>

          {/* Hygiene & Auto-Tag Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                key: 'autoTag' as const,
                val: autoTag,
                title: 'Auto-Tag Leads',
                desc: 'Applies No Website, Has Email/Phone, Open/Closed & Top Rated 4.8+',
              },
              {
                key: 'excludeClosed' as const,
                val: excludeClosed,
                title: 'Exclude Closed Businesses',
                desc: 'Skips rows where Status is Closed',
              },
              {
                key: 'deduplicate' as const,
                val: deduplicate,
                title: 'Deduplicate Records',
                desc: 'Merges duplicate Place ID, E.164 phone, or Email',
              },
              {
                key: 'excludePreviouslyContacted' as const,
                val: excludePreviouslyContacted,
                title: 'Exclude Previously Contacted',
                desc: 'Checks permanent OutreachLog ledger',
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={importing}
                onClick={() => handleToggleChange(item.key, !item.val)}
                className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer disabled:opacity-60 ${
                  item.val ? 'border-[#5B5CE6]/40 bg-[#5B5CE6]/[0.04]' : 'border-black/10 bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#18181B]">{item.title}</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      item.val ? 'text-[#5B5CE6]' : 'text-zinc-400'
                    }`}
                  >
                    {item.val ? 'ON' : 'OFF'}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">{item.desc}</p>
              </button>
            ))}
          </div>

          {/* Summary Breakdown */}
          {parsing && (
            <div className="p-4 rounded-2xl bg-[#F8F9FB] text-xs text-zinc-600">
              Parsing CSV columns and running exclusion checks...
            </div>
          )}

          {summary && !parsing && (
            <div className="rounded-2xl bg-[#18181B] text-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">Pre-Import Hygiene Summary</span>
                <span className="text-xs font-medium text-emerald-400 tabular-nums">
                  {summary.detectedColumns.length} columns detected
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <p className="text-[11px] text-zinc-400">Total CSV Rows</p>
                  <p className="text-lg font-bold tabular-nums">{summary.totalRows.toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-400">Eligible Import</p>
                  <p className="text-lg font-bold tabular-nums text-emerald-400">
                    {summary.eligibleLeads.length.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-400">No Website</p>
                  <p className="text-lg font-bold tabular-nums text-orange-400">
                    {summary.noWebsiteCount.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-400">Open / Closed</p>
                  <p className="text-sm font-semibold tabular-nums mt-1">
                    {summary.openCount.toLocaleString()} / {summary.closedCount.toLocaleString()}
                  </p>
                </div>
              </div>
              <div className="pt-2 border-t border-white/10 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-zinc-400 tabular-nums">
                <span>Has Email: {summary.hasEmailCount.toLocaleString()}</span>
                <span>Has Phone: {summary.hasPhoneCount.toLocaleString()}</span>
                <span>Skipped Closed: {summary.excludedClosed.toLocaleString()}</span>
                <span>Skipped Duplicates: {summary.excludedDuplicates.toLocaleString()}</span>
                <span>Skipped Contacted: {summary.excludedPreviouslyContacted.toLocaleString()}</span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {error.toLowerCase().includes('quota') && (
                <a
                  href={FIRESTORE_UPGRADE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block pl-6 font-semibold text-[#5B5CE6] underline hover:text-[#494AD5]"
                >
                  Open Firestore Database &amp; Upgrade Plan →
                </a>
              )}
            </div>
          )}

          {importing && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium text-zinc-600 tabular-nums">
                <span>Saving leads to Firestore...</span>
                <span>
                  {progress.saved.toLocaleString()} / {progress.total.toLocaleString()}
                </span>
              </div>
              <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className="h-full bg-[#5B5CE6] transition-all"
                  style={{
                    width: `${progress.total > 0 ? (progress.saved / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleCancelOrClose}
              className="px-4 py-2 rounded-xl border border-black/10 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
            >
              {importing ? 'Cancel Upload' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!summary || summary.eligibleLeads.length === 0 || importing || parsing}
              onClick={handleConfirmImport}
              className="px-5 py-2.5 rounded-xl bg-[#5B5CE6] text-white text-xs font-semibold hover:bg-[#494AD5] disabled:opacity-40 transition-colors flex items-center gap-2 cursor-pointer"
            >
              {importing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              {importing
                ? `Uploading (${progress.total > 0 ? Math.round((progress.saved / progress.total) * 100) : 0}%)...`
                : `Import ${summary ? summary.eligibleLeads.length.toLocaleString() : 0} Leads`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
