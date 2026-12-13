import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Loader2,
  Mail,
  Phone,
  Plus,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import {
  deleteLeadListAndLeads,
  deleteLeadsBatch,
  fetchLeadsByListPage,
  LEADS_PAGE_SIZE,
} from '../lib/firestore.ts';
import type { Lead, LeadList, PipelineState } from '../types/index.ts';

interface LeadsPageProps {
  onOpenCsvModal: () => void;
  globalSearch: string;
}

const STATE_LABELS: Record<PipelineState, string> = {
  NEW_LEAD: 'New Leads',
  FOLLOW_UP: 'Follow Up',
  REPLIED: 'Replied',
  INTERESTED: 'Interested',
  WON: 'Won',
  ARCHIVED: 'Archived',
};

export function LeadsPage({ onOpenCsvModal, globalSearch }: LeadsPageProps) {
  const {
    user,
    leadLists,
    leads: workspaceLeads,
    outreachLogs,
    removeLeadListFromState,
    removeLeadsFromState,
    changeLeadState,
    updateLeadTagsAndNotes,
    notify,
  } = useWorkspace();

  const [selectedList, setSelectedList] = useState<LeadList | null>(null);
  const [pageLeads, setPageLeads] = useState<Lead[]>([]);
  const [pageNumber, setPageNumber] = useState(1);
  const [cursorStack, setCursorStack] = useState<Array<QueryDocumentSnapshot<DocumentData> | null>>([null]);
  const [nextCursor, setNextCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingPage, setLoadingPage] = useState(false);

  const [activeFilter, setActiveFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [inspectedLead, setInspectedLead] = useState<Lead | null>(null);
  const [newTagInput, setNewTagInput] = useState('');
  const [deletingListId, setDeletingListId] = useState<string | null>(null);
  const [deletingLeads, setDeletingLeads] = useState(false);

  const cachedListLeads = useMemo(() => {
    if (!selectedList) return null;
    const listItems = workspaceLeads.filter((l) => l.listId === selectedList.id);
    if (selectedList.eligibleCount === 0 || listItems.length >= selectedList.eligibleCount) {
      return listItems;
    }
    return null;
  }, [selectedList, workspaceLeads]);

  const loadListPage = useCallback(
    async (list: LeadList, pageIdx: number, cursor: QueryDocumentSnapshot<DocumentData> | null) => {
      const memItems = workspaceLeads.filter((l) => l.listId === list.id);
      if (list.eligibleCount === 0 || memItems.length >= list.eligibleCount) {
        const start = (pageIdx - 1) * LEADS_PAGE_SIZE;
        const end = start + LEADS_PAGE_SIZE;
        setPageLeads(memItems.slice(start, end));
        setNextCursor(null);
        setHasMore(end < memItems.length);
        setPageNumber(pageIdx);
        setSelectedIds(new Set());
        return;
      }

      if (!user) return;
      setLoadingPage(true);
      try {
        const res = await fetchLeadsByListPage({
          uid: user.uid,
          listId: list.id,
          cursor,
          pageSize: LEADS_PAGE_SIZE,
        });
        setPageLeads(res.leads);
        setNextCursor(res.lastDoc);
        setHasMore(res.hasMore);
        setPageNumber(pageIdx);
        setSelectedIds(new Set());
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load leads page', 'error');
      } finally {
        setLoadingPage(false);
      }
    },
    [notify, user, workspaceLeads]
  );

  const handleOpenList = (list: LeadList) => {
    setSelectedList(list);
    setCursorStack([null]);
    setActiveFilter('ALL');
    void loadListPage(list, 1, null);
  };

  const handleNextPage = () => {
    if (!selectedList || !hasMore) return;
    const nextIdx = pageNumber + 1;
    if (cachedListLeads) {
      const start = (nextIdx - 1) * LEADS_PAGE_SIZE;
      const end = start + LEADS_PAGE_SIZE;
      setPageLeads(cachedListLeads.slice(start, end));
      setHasMore(end < cachedListLeads.length);
      setPageNumber(nextIdx);
      setSelectedIds(new Set());
      return;
    }
    if (!nextCursor) return;
    setCursorStack((prev) => [...prev, nextCursor]);
    void loadListPage(selectedList, nextIdx, nextCursor);
  };

  const handlePrevPage = () => {
    if (!selectedList || pageNumber <= 1) return;
    const prevIdx = pageNumber - 1;
    if (cachedListLeads) {
      const start = (prevIdx - 1) * LEADS_PAGE_SIZE;
      const end = start + LEADS_PAGE_SIZE;
      setPageLeads(cachedListLeads.slice(start, end));
      setHasMore(end < cachedListLeads.length);
      setPageNumber(prevIdx);
      setSelectedIds(new Set());
      return;
    }
    const prevCursor = cursorStack[prevIdx - 1] ?? null;
    setCursorStack((prev) => prev.slice(0, prevIdx));
    void loadListPage(selectedList, prevIdx, prevCursor);
  };

  useEffect(() => {
    if (selectedList && !leadLists.some((l) => l.id === selectedList.id)) {
      setSelectedList(null);
      setPageLeads([]);
    }
  }, [leadLists, selectedList]);

  const filteredLeads = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return pageLeads.filter((lead) => {
      if (q) {
        const matchesSearch =
          lead.businessName.toLowerCase().includes(q) ||
          lead.phoneE164.toLowerCase().includes(q) ||
          lead.emailPrimary.toLowerCase().includes(q) ||
          lead.city.toLowerCase().includes(q) ||
          lead.category.toLowerCase().includes(q) ||
          lead.tags.some((t) => t.toLowerCase().includes(q));
        if (!matchesSearch) return false;
      }

      if (activeFilter === 'NEW_LEAD') return lead.pipelineState === 'NEW_LEAD';
      if (activeFilter === 'FOLLOW_UP') return lead.pipelineState === 'FOLLOW_UP';
      if (activeFilter === 'REPLIED') return lead.pipelineState === 'REPLIED';
      if (activeFilter === 'INTERESTED') return lead.pipelineState === 'INTERESTED';
      if (activeFilter === 'NO_WEBSITE') return lead.tags.includes('No Website');
      if (activeFilter === 'HAS_EMAIL') return Boolean(lead.emailPrimary || lead.emailSecondary);
      if (activeFilter === 'HAS_PHONE') return Boolean(lead.phoneE164);
      if (activeFilter === 'OPEN_ONLY') return lead.businessStatus === 'Open';
      return true;
    });
  }, [activeFilter, globalSearch, pageLeads]);

  const handleBulkAddTag = async () => {
    const tag = bulkTagInput.trim();
    if (!tag || selectedIds.size === 0) return;
    const targets = pageLeads.filter((l) => selectedIds.has(l.id));
    for (const lead of targets) {
      if (!lead.tags.includes(tag)) {
        const nextTags = [...lead.tags, tag].slice(0, 20);
        await updateLeadTagsAndNotes(lead.id, { tags: nextTags });
        setPageLeads((prev) => prev.map((l) => (l.id === lead.id ? { ...l, tags: nextTags } : l)));
      }
    }
    setBulkTagInput('');
    notify(`Added tag "${tag}" to ${targets.length} leads`, 'success');
  };

  const handleBulkMoveState = async (state: PipelineState) => {
    if (selectedIds.size === 0) return;
    const targets = pageLeads.filter((l) => selectedIds.has(l.id));
    for (const lead of targets) {
      await changeLeadState(lead.id, state);
      setPageLeads((prev) => prev.map((l) => (l.id === lead.id ? { ...l, pipelineState: state } : l)));
    }
    notify(`Moved ${targets.length} leads to ${STATE_LABELS[state]}`, 'success');
  };

  const handleExportCsv = () => {
    const rows = (selectedIds.size > 0
      ? filteredLeads.filter((l) => selectedIds.has(l.id))
      : filteredLeads
    ).map((l) => [
      `"${l.businessName.replace(/"/g, '""')}"`,
      `"${l.category.replace(/"/g, '""')}"`,
      l.businessStatus,
      l.rating,
      l.reviewCount,
      l.phoneE164,
      l.emailPrimary,
      l.websiteClean,
      `"${l.city}"`,
      `"${l.state}"`,
      l.pipelineState,
      `"${l.tags.join('; ')}"`,
    ]);
    const header = 'Name,Category,Status,Rating,Reviews,Phone,Email,Website,City,State,PipelineState,Tags';
    const csv = [header, ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedList?.name || 'leads'}_page_${pageNumber}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteList = async (list: LeadList) => {
    if (!user || deletingListId) return;
    setDeletingListId(list.id);
    try {
      await deleteLeadListAndLeads(user.uid, list.id);
      removeLeadListFromState(list.id);
      if (selectedList?.id === list.id) {
        setSelectedList(null);
        setPageLeads([]);
        setSelectedIds(new Set());
        setInspectedLead(null);
      }
      notify(`Deleted list "${list.name}"`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete list', 'error');
    } finally {
      setDeletingListId(null);
    }
  };

  const handleDeleteLeads = async (leadIdsToDelete: string[]) => {
    if (!selectedList || leadIdsToDelete.length === 0 || deletingLeads) return;
    setDeletingLeads(true);
    try {
      const nextEligibleCount = Math.max(0, selectedList.eligibleCount - leadIdsToDelete.length);
      await deleteLeadsBatch({
        listId: selectedList.id,
        leadIds: leadIdsToDelete,
        nextEligibleCount,
      });
      const idSet = new Set(leadIdsToDelete);
      setPageLeads((prev) => prev.filter((l) => !idSet.has(l.id)));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        leadIdsToDelete.forEach((id) => next.delete(id));
        return next;
      });
      if (inspectedLead && idSet.has(inspectedLead.id)) {
        setInspectedLead(null);
      }
      setSelectedList((prev) =>
        prev ? { ...prev, eligibleCount: nextEligibleCount } : prev
      );
      removeLeadsFromState(selectedList.id, leadIdsToDelete, nextEligibleCount);
      notify(
        `Deleted ${leadIdsToDelete.length} lead${leadIdsToDelete.length === 1 ? '' : 's'}`,
        'info'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete leads', 'error');
    } finally {
      setDeletingLeads(false);
    }
  };

  // STEP 1: Uploaded Lists View (prevents loading all leads at once!)
  if (!selectedList) {
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#18181B]">Lead Lists</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Click any uploaded list to open its leads with 500-row pagination.
            </p>
          </div>
          <button
            onClick={onOpenCsvModal}
            className="px-4 py-2.5 rounded-xl bg-[#5B5CE6] text-white text-xs font-semibold hover:bg-[#494AD5] transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <Upload className="w-4 h-4" />
            Upload Google Maps CSV
          </button>
        </div>

        {leadLists.length === 0 ? (
          <div className="bg-white rounded-[24px] border border-black/[0.06] p-12 text-center">
            <FileSpreadsheet className="w-10 h-10 text-zinc-300 mx-auto" />
            <h3 className="mt-3 text-base font-semibold text-[#18181B]">No lead lists uploaded yet</h3>
            <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">
              Upload your 52-column Google Maps CSV file to automatically tag No Website prospects, filter out closed businesses, and prevent duplicate outreach.
            </p>
            <button
              onClick={onOpenCsvModal}
              className="mt-5 px-5 py-2.5 rounded-xl bg-[#18181B] text-white text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Import First CSV List
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {leadLists.map((list) => (
              <div
                key={list.id}
                onClick={() => handleOpenList(list)}
                className="bg-white rounded-[22px] border border-black/[0.06] p-5 hover:border-[#5B5CE6]/40 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-[#18181B] truncate group-hover:text-[#5B5CE6] transition-colors">
                        {list.name}
                      </h3>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">{list.fileName}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteList(list);
                      }}
                      disabled={deletingListId === list.id}
                      className="p-2 rounded-xl text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-60"
                      title="Delete list and its leads"
                    >
                      {deletingListId === list.id ? (
                        <Loader2 className="w-4 h-4 animate-spin text-red-600" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="mt-5 grid grid-cols-3 gap-3 pt-4 border-t border-black/5">
                    <div>
                      <p className="text-[11px] text-zinc-400">Eligible</p>
                      <p className="text-lg font-bold tabular-nums text-[#18181B]">
                        {list.eligibleCount.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-zinc-400">No Website</p>
                      <p className="text-lg font-bold tabular-nums text-orange-600">
                        {list.noWebsiteCount.toLocaleString()}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-zinc-400">Open</p>
                      <p className="text-lg font-bold tabular-nums text-emerald-600">
                        {list.openCount.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-black/5 flex items-center justify-between text-xs text-zinc-500 tabular-nums">
                  <span>
                    {list.hasPhoneCount.toLocaleString()} phones · {list.hasEmailCount.toLocaleString()} emails
                  </span>
                  <span className="font-semibold text-[#5B5CE6] inline-flex items-center gap-1">
                    Open Leads <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  const inspectedLogs = inspectedLead
    ? outreachLogs.filter((o) => o.leadId === inspectedLead.id)
    : [];

  // STEP 2: Clicked List -> Paginated 500-per-page Leads Table
  return (
    <div className="space-y-4">
      {/* Header & Pagination Controls */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setSelectedList(null)}
            className="p-2 rounded-xl border border-black/10 hover:bg-zinc-50 text-zinc-700 cursor-pointer shrink-0"
            title="Back to lists"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[#18181B] truncate">{selectedList.name}</h2>
            <p className="text-xs text-zinc-500 tabular-nums">
              Showing {filteredLeads.length.toLocaleString()} of {pageLeads.length.toLocaleString()} loaded on Page {pageNumber} (500 per page · {selectedList.eligibleCount.toLocaleString()} total in list)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1 bg-[#F5F5F7] rounded-xl p-1">
            <button
              onClick={handlePrevPage}
              disabled={pageNumber <= 1 || loadingPage}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-700 hover:bg-white disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev 500
            </button>
            <span className="px-2.5 text-xs font-semibold tabular-nums text-[#18181B]">
              Page {pageNumber}
            </span>
            <button
              onClick={handleNextPage}
              disabled={!hasMore || loadingPage}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-700 hover:bg-white disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
            >
              Next 500
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl border border-black/10 text-xs font-medium text-[#18181B] hover:bg-zinc-50 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => void handleDeleteList(selectedList)}
            disabled={deletingListId === selectedList.id}
            className="px-3.5 py-2 rounded-xl border border-red-200 text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {deletingListId === selectedList.id ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            {deletingListId === selectedList.id ? 'Deleting...' : 'Delete List'}
          </button>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'ALL', label: `All Loaded (${pageLeads.length})` },
          { id: 'NEW_LEAD', label: 'New Leads' },
          { id: 'FOLLOW_UP', label: 'Follow Up' },
          { id: 'REPLIED', label: 'Replied' },
          { id: 'INTERESTED', label: 'Interested' },
          { id: 'NO_WEBSITE', label: 'No Website' },
          { id: 'HAS_EMAIL', label: 'Has Email' },
          { id: 'HAS_PHONE', label: 'Has Phone' },
          { id: 'OPEN_ONLY', label: 'Open Only' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setActiveFilter(f.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              activeFilter === f.id
                ? 'bg-[#18181B] text-white'
                : 'bg-white border border-black/[0.06] text-zinc-600 hover:text-[#18181B]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Bulk Toolbar */}
      {selectedIds.size > 0 && (
        <div className="bg-[#18181B] text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold tabular-nums">
            {selectedIds.size} lead{selectedIds.size === 1 ? '' : 's'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={bulkTagInput}
              onChange={(e) => setBulkTagInput(e.target.value)}
              placeholder="Tag name..."
              className="h-8 px-2.5 rounded-lg bg-white/10 text-xs text-white placeholder:text-zinc-400 outline-none"
            />
            <button
              onClick={() => void handleBulkAddTag()}
              className="px-3 py-1.5 rounded-lg bg-[#5B5CE6] text-xs font-medium cursor-pointer"
            >
              Add Tag
            </button>
            <button
              onClick={() => void handleBulkMoveState('FOLLOW_UP')}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
            >
              Move to Follow Up
            </button>
            <button
              onClick={() => void handleBulkMoveState('INTERESTED')}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium cursor-pointer"
            >
              Mark Interested
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteLeads(Array.from(selectedIds))}
              disabled={deletingLeads}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {deletingLeads ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              Delete Selected
            </button>
          </div>
        </div>
      )}

      {/* Leads Data Table */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] overflow-hidden">
        {loadingPage ? (
          <div className="p-10 text-center text-xs text-zinc-500">Loading 500 leads page...</div>
        ) : filteredLeads.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            No leads match the current filter on Page {pageNumber}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-black/[0.06] text-[11px] font-semibold text-zinc-400 bg-[#F8F9FB]">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.size === filteredLeads.length && filteredLeads.length > 0}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(new Set(filteredLeads.map((l) => l.id)));
                        } else {
                          setSelectedIds(new Set());
                        }
                      }}
                    />
                  </th>
                  <th className="py-3 px-4">Business</th>
                  <th className="py-3 px-4">Rating</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Web Presence</th>
                  <th className="py-3 px-4">Tags</th>
                  <th className="py-3 px-4">State</th>
                  <th className="py-3 px-4 text-right w-12"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] text-xs">
                {filteredLeads.map((lead) => {
                  const hasNoWeb = lead.tags.includes('No Website') || !lead.websiteClean;
                  return (
                    <tr
                      key={lead.id}
                      onClick={() => setInspectedLead(lead)}
                      className="hover:bg-zinc-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead.id)}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(lead.id);
                            else next.delete(lead.id);
                            setSelectedIds(next);
                          }}
                        />
                      </td>
                      <td className="py-3 px-4 max-w-[260px]">
                        <p className="font-semibold text-[#18181B] truncate">{lead.businessName}</p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {lead.category || 'Local Business'} · {[lead.city, lead.state].filter(Boolean).join(', ') || 'Location N/A'}
                        </p>
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-[#18181B]">
                          {lead.rating ? lead.rating.toFixed(1) : '—'}
                        </span>{' '}
                        <span className="text-zinc-400">({lead.reviewCount})</span>
                      </td>
                      <td className="py-3 px-4 max-w-[220px]">
                        <p className="font-mono-tabular text-[11px] text-[#18181B] truncate">
                          {lead.phoneE164 || 'No phone'}
                        </p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {lead.emailPrimary || 'No email'}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {hasNoWeb ? (
                          <span className="inline-block px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-medium">
                            No Website
                          </span>
                        ) : (
                          <span className="text-zinc-600 truncate max-w-[160px] inline-block align-bottom">
                            {lead.websiteClean.replace(/^https?:\/\//, '')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-[200px]">
                        <span className="text-[11px] text-zinc-500 line-clamp-1">
                          {lead.tags.filter((t) => t !== 'No Website').slice(0, 3).join(' · ') || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-medium text-[#18181B]">
                        {STATE_LABELS[lead.pipelineState]}
                      </td>
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => void handleDeleteLeads([lead.id])}
                          disabled={deletingLeads}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-40"
                          title="Delete lead"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Right-Hand Lead Inspector Drawer */}
      {inspectedLead && (
        <div className="fixed inset-0 z-50 bg-black/35 flex justify-end">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-2xl border-l border-black/10 flex flex-col justify-between">
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-[#18181B]">{inspectedLead.businessName}</h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {inspectedLead.category} · {inspectedLead.businessStatus}
                  </p>
                </div>
                <button
                  onClick={() => setInspectedLead(null)}
                  className="p-2 rounded-xl hover:bg-zinc-100 text-zinc-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Google Maps Stats */}
              <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-[#F8F9FB]">
                <div>
                  <p className="text-[11px] text-zinc-400">Rating</p>
                  <p className="text-base font-bold tabular-nums flex items-center gap-1">
                    <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                    {inspectedLead.rating ? inspectedLead.rating.toFixed(1) : 'N/A'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-400">Reviews</p>
                  <p className="text-base font-bold tabular-nums">{inspectedLead.reviewCount}</p>
                </div>
                <div>
                  <p className="text-[11px] text-zinc-400">State</p>
                  <select
                    value={inspectedLead.pipelineState}
                    onChange={async (e) => {
                      const next = e.target.value as PipelineState;
                      await changeLeadState(inspectedLead.id, next);
                      setInspectedLead({ ...inspectedLead, pipelineState: next });
                      setPageLeads((prev) =>
                        prev.map((l) => (l.id === inspectedLead.id ? { ...l, pipelineState: next } : l))
                      );
                    }}
                    className="mt-0.5 text-xs font-semibold bg-white border border-black/10 rounded-lg px-2 py-1"
                  >
                    {Object.entries(STATE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Contact Fields */}
              <div className="space-y-2 text-xs">
                <div className="flex items-center gap-2 text-zinc-700">
                  <Phone className="w-4 h-4 text-zinc-400" />
                  <span className="font-mono-tabular">{inspectedLead.phoneE164 || 'No phone number'}</span>
                </div>
                <div className="flex items-center gap-2 text-zinc-700">
                  <Mail className="w-4 h-4 text-zinc-400" />
                  <span>{inspectedLead.emailPrimary || 'No primary email'}</span>
                </div>
                <div className="flex items-center gap-2 text-zinc-700">
                  <Globe className="w-4 h-4 text-zinc-400" />
                  {inspectedLead.websiteClean ? (
                    <a
                      href={inspectedLead.websiteClean.startsWith('http') ? inspectedLead.websiteClean : `https://${inspectedLead.websiteClean}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#5B5CE6] hover:underline inline-flex items-center gap-1"
                    >
                      {inspectedLead.websiteClean}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-orange-600 font-semibold">No Website Listed</span>
                  )}
                </div>
              </div>

              {inspectedLead.reviewHighlight && (
                <div className="p-3.5 rounded-2xl bg-[#F8F9FB] text-xs text-zinc-600 italic">
                  "{inspectedLead.reviewHighlight}"
                </div>
              )}

              {/* Tags Editor */}
              <div>
                <p className="text-xs font-semibold text-[#18181B] mb-2 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5" /> Tags
                </p>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {inspectedLead.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5F5F7] text-[11px] font-medium text-[#18181B]"
                    >
                      {tag}
                      <button
                        onClick={async () => {
                          const nextTags = inspectedLead.tags.filter((t) => t !== tag);
                          await updateLeadTagsAndNotes(inspectedLead.id, { tags: nextTags });
                          setInspectedLead({ ...inspectedLead, tags: nextTags });
                          setPageLeads((prev) =>
                            prev.map((l) => (l.id === inspectedLead.id ? { ...l, tags: nextTags } : l))
                          );
                        }}
                        className="text-zinc-400 hover:text-red-500 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    placeholder="Add custom tag..."
                    className="flex-1 h-9 px-3 rounded-xl border border-black/10 text-xs outline-none focus:border-[#5B5CE6]"
                  />
                  <button
                    onClick={async () => {
                      const val = newTagInput.trim();
                      if (!val || inspectedLead.tags.includes(val)) return;
                      const nextTags = [...inspectedLead.tags, val].slice(0, 20);
                      await updateLeadTagsAndNotes(inspectedLead.id, { tags: nextTags });
                      setInspectedLead({ ...inspectedLead, tags: nextTags });
                      setPageLeads((prev) =>
                        prev.map((l) => (l.id === inspectedLead.id ? { ...l, tags: nextTags } : l))
                      );
                      setNewTagInput('');
                    }}
                    className="px-3 rounded-xl bg-[#18181B] text-white text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Permanent Outreach History */}
              <div>
                <p className="text-xs font-semibold text-[#18181B] mb-2">
                  Outreach Audit History ({inspectedLogs.length})
                </p>
                {inspectedLogs.length === 0 ? (
                  <p className="text-xs text-zinc-400">No outreach logged for this lead yet.</p>
                ) : (
                  <div className="space-y-2">
                    {inspectedLogs.map((log) => (
                      <div key={log.id} className="p-3 rounded-xl border border-black/5 text-xs">
                        <div className="flex items-center justify-between font-semibold">
                          <span>{log.channel}</span>
                          <span className="text-zinc-500">{log.status}</span>
                        </div>
                        <p className="text-zinc-600 mt-1 line-clamp-2">{log.messageBody}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-5 mt-5 border-t border-black/5">
              <button
                type="button"
                onClick={() => void handleDeleteLeads([inspectedLead.id])}
                disabled={deletingLeads}
                className="w-full py-2.5 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {deletingLeads ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                Delete Lead
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
