import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, LayoutList, Columns3 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import type { Lead, PipelineState } from '../types/index.ts';

const COLUMNS: Array<{ state: PipelineState; title: string; dotColor: string }> = [
  { state: 'NEW_LEAD', title: 'New Leads', dotColor: '#64748B' },
  { state: 'FOLLOW_UP', title: 'Follow Up', dotColor: '#F59E0B' },
  { state: 'REPLIED', title: 'Replied', dotColor: '#3B82F6' },
  { state: 'INTERESTED', title: 'Interested', dotColor: '#22C55E' },
];

export function PipelinePage() {
  const { leads, changeLeadState, notify } = useWorkspace();
  const [viewMode, setViewMode] = useState<'KANBAN' | 'LIST'>('KANBAN');
  const [tagFilter, setTagFilter] = useState<string>('ALL');
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'WHATSAPP' | 'GMAIL'>('ALL');
  const [listPage, setListPage] = useState(1);
  const [kanbanLimits, setKanbanLimits] = useState<Record<string, number>>({});

  const LIST_PAGE_SIZE = 500;

  const availableTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lead of leads) {
      for (const tag of lead.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tag]) => tag);
  }, [leads]);

  const filtered = useMemo(() => {
    return leads.filter((lead) => {
      if (tagFilter !== 'ALL' && !lead.tags.includes(tagFilter)) return false;
      if (channelFilter === 'WHATSAPP' && !lead.phoneE164) return false;
      if (channelFilter === 'GMAIL' && !lead.emailPrimary) return false;
      return true;
    });
  }, [channelFilter, leads, tagFilter]);

  const totalListPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE));
  const safeListPage = Math.min(listPage, totalListPages);
  const pagedListLeads = useMemo(() => {
    const start = (safeListPage - 1) * LIST_PAGE_SIZE;
    return filtered.slice(start, start + LIST_PAGE_SIZE);
  }, [filtered, safeListPage]);

  const handleMove = async (lead: Lead, nextState: PipelineState) => {
    await changeLeadState(lead.id, nextState);
    notify(`Moved ${lead.businessName} to ${nextState.replace('_', ' ')}`, 'success');
  };

  return (
    <div className="space-y-5">
      {/* Filter & View Bar */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={tagFilter}
            onChange={(e) => {
              setTagFilter(e.target.value);
              setListPage(1);
            }}
            className="h-9 px-3 rounded-xl border border-black/10 text-xs font-medium bg-white outline-none"
          >
            <option value="ALL">All Tags ({leads.length.toLocaleString()})</option>
            {availableTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl">
            {(['ALL', 'WHATSAPP', 'GMAIL'] as const).map((ch) => (
              <button
                key={ch}
                onClick={() => {
                  setChannelFilter(ch);
                  setListPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  channelFilter === ch ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
                }`}
              >
                {ch === 'ALL' ? 'All Channels' : ch === 'WHATSAPP' ? 'Has WhatsApp' : 'Has Gmail'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl">
          <button
            onClick={() => setViewMode('KANBAN')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'KANBAN' ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
            }`}
          >
            <Columns3 className="w-3.5 h-3.5" />
            Board
          </button>
          <button
            onClick={() => setViewMode('LIST')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'LIST' ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" />
            List
          </button>
        </div>
      </div>

      {viewMode === 'KANBAN' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {COLUMNS.map((col, colIdx) => {
            const items = filtered.filter((l) => l.pipelineState === col.state);
            const nextCol = COLUMNS[colIdx + 1];
            const visibleCap = kanbanLimits[col.state] || 60;
            const visibleItems = items.slice(0, visibleCap);
            return (
              <div
                key={col.state}
                className="bg-white rounded-[22px] border border-black/[0.06] p-4 min-h-[420px] flex flex-col"
              >
                <div className="flex items-center justify-between pb-3 border-b border-black/5">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: col.dotColor }}
                    />
                    <h3 className="text-sm font-bold text-[#18181B]">{col.title}</h3>
                  </div>
                  <span className="text-xs font-bold tabular-nums text-zinc-500">
                    {items.length.toLocaleString()}
                  </span>
                </div>

                <div className="mt-3 space-y-2.5 flex-1 max-h-[600px] overflow-y-auto pr-1">
                  {items.length === 0 ? (
                    <p className="text-xs text-zinc-400 py-8 text-center">No leads in {col.title}</p>
                  ) : (
                    <>
                      {visibleItems.map((lead) => (
                        <div
                          key={lead.id}
                          className="p-3.5 rounded-2xl bg-[#F8F9FB] border border-black/[0.04] hover:border-[#5B5CE6]/30 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-[#18181B] line-clamp-1">
                              {lead.businessName}
                            </p>
                            {lead.tags.includes('No Website') && (
                              <span className="text-[10px] font-semibold text-orange-700 shrink-0">
                                No Web
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-0.5 truncate">
                            {lead.category || 'Business'} · {lead.city || 'Local'}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-zinc-600 mt-1.5 truncate">
                            {lead.phoneE164 || lead.emailPrimary || 'No contact'}
                          </p>

                          <div className="mt-3 pt-2 border-t border-black/5 flex items-center justify-between">
                            {col.state === 'INTERESTED' ? (
                              <button
                                onClick={() => void handleMove(lead, 'WON')}
                                className="text-[11px] font-semibold text-emerald-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Promote to Client
                              </button>
                            ) : nextCol ? (
                              <button
                                onClick={() => void handleMove(lead, nextCol.state)}
                                className="text-[11px] font-semibold text-[#5B5CE6] hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                Move to {nextCol.title}
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ))}
                      {items.length > visibleCap && (
                        <button
                          type="button"
                          onClick={() =>
                            setKanbanLimits((prev) => ({
                              ...prev,
                              [col.state]: visibleCap + 100,
                            }))
                          }
                          className="w-full py-2 rounded-xl border border-black/10 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 cursor-pointer tabular-nums"
                        >
                          Show more ({(items.length - visibleCap).toLocaleString()} remaining)
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-[22px] border border-black/[0.06] overflow-hidden">
          {filtered.length > LIST_PAGE_SIZE && (
            <div className="px-4 py-3 border-b border-black/5 flex items-center justify-between text-xs">
              <span className="text-zinc-500 tabular-nums">
                Showing {((safeListPage - 1) * LIST_PAGE_SIZE + 1).toLocaleString()}–
                {Math.min(safeListPage * LIST_PAGE_SIZE, filtered.length).toLocaleString()} of{' '}
                {filtered.length.toLocaleString()} leads (500 per page)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeListPage <= 1}
                  onClick={() => setListPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-black/10 font-medium disabled:opacity-40 cursor-pointer"
                >
                  Prev 500
                </button>
                <span className="px-2 font-semibold tabular-nums">
                  {safeListPage} / {totalListPages}
                </span>
                <button
                  type="button"
                  disabled={safeListPage >= totalListPages}
                  onClick={() => setListPage((p) => Math.min(totalListPages, p + 1))}
                  className="px-3 py-1 rounded-lg border border-black/10 font-medium disabled:opacity-40 cursor-pointer"
                >
                  Next 500
                </button>
              </div>
            </div>
          )}
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#F8F9FB] border-b border-black/5 text-zinc-500">
                <th className="py-3 px-4">Business</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4">Tags</th>
                <th className="py-3 px-4">Stage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5">
              {pagedListLeads.map((lead) => (
                <tr key={lead.id} className="hover:bg-zinc-50">
                  <td className="py-3 px-4 font-semibold">{lead.businessName}</td>
                  <td className="py-3 px-4 font-mono-tabular">
                    {lead.phoneE164 || lead.emailPrimary || '—'}
                  </td>
                  <td className="py-3 px-4 text-zinc-500">{lead.tags.slice(0, 3).join(' · ')}</td>
                  <td className="py-3 px-4">
                    <select
                      value={lead.pipelineState}
                      onChange={(e) => void handleMove(lead, e.target.value as PipelineState)}
                      className="px-2.5 py-1 rounded-lg border border-black/10 bg-white font-medium"
                    >
                      {COLUMNS.map((c) => (
                        <option key={c.state} value={c.state}>
                          {c.title}
                        </option>
                      ))}
                      <option value="WON">Won / Client</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
