import { useMemo, useState } from 'react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

export function SalesFunnelPage() {
  const { leadLists, leads, outreachLogs, senderAccounts } = useWorkspace();
  const [selectedTag, setSelectedTag] = useState('ALL');
  const [selectedChannel, setSelectedChannel] = useState<'ALL' | 'WHATSAPP' | 'GMAIL'>('ALL');

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((l) => l.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [leads]);

  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (selectedTag !== 'ALL' && !l.tags.includes(selectedTag)) return false;
      if (selectedChannel === 'WHATSAPP' && !l.phoneE164) return false;
      if (selectedChannel === 'GMAIL' && !l.emailPrimary) return false;
      return true;
    });
  }, [leads, selectedChannel, selectedTag]);

  const stages = useMemo(() => {
    const totalEligibleFromLists = leadLists.reduce((s, l) => s + (l.eligibleCount || 0), 0);
    const totalImported =
      selectedTag === 'ALL' && selectedChannel === 'ALL'
        ? leadLists.reduce((s, l) => s + l.totalRows, 0) || leads.length
        : filteredLeads.length;
    const eligible =
      selectedTag === 'ALL' && selectedChannel === 'ALL'
        ? totalEligibleFromLists || leads.length
        : filteredLeads.length;
    const loadedNewLeads = filteredLeads.filter((l) => l.pipelineState === 'NEW_LEAD').length;
    const followUp = filteredLeads.filter((l) => l.pipelineState === 'FOLLOW_UP').length;
    const replied = filteredLeads.filter((l) => l.pipelineState === 'REPLIED').length;
    const interested = filteredLeads.filter((l) => l.pipelineState === 'INTERESTED').length;
    const won = filteredLeads.filter((l) => l.pipelineState === 'WON').length;

    const newLeads =
      selectedTag === 'ALL' && selectedChannel === 'ALL' && leads.length < totalEligibleFromLists
        ? Math.max(loadedNewLeads, totalEligibleFromLists - followUp - replied - interested - won)
        : loadedNewLeads;

    return [
      { label: 'Total Imported', count: totalImported },
      { label: 'Clean & Eligible', count: eligible },
      { label: 'New Leads', count: newLeads },
      { label: 'Follow Up', count: followUp },
      { label: 'Replied', count: replied },
      { label: 'Interested', count: interested },
      { label: 'Clients Won', count: won },
    ];
  }, [filteredLeads, leadLists, leads.length, selectedChannel, selectedTag]);

  const tagPerformance = useMemo(() => {
    const trackedTags = ['No Website', 'Has Website', 'Top Rated (4.8+)', 'Multi-Channel Ready'];
    return trackedTags.map((tag) => {
      const subset = leads.filter((l) => l.tags.includes(tag));
      const contacted = subset.filter((l) => l.pipelineState !== 'NEW_LEAD').length;
      const warm = subset.filter(
        (l) => l.pipelineState === 'REPLIED' || l.pipelineState === 'INTERESTED' || l.pipelineState === 'WON'
      ).length;
      const rate = contacted > 0 ? ((warm / contacted) * 100).toFixed(1) : '0.0';
      return { tag, total: subset.length, contacted, warm, rate };
    });
  }, [leads]);

  const senderPerformance = useMemo(() => {
    return senderAccounts.map((acc) => {
      const sends = outreachLogs.filter((l) => l.senderAccountId === acc.id && l.status !== 'SKIPPED_EXCLUDED').length;
      const replies = outreachLogs.filter((l) => l.senderAccountId === acc.id && l.status === 'REPLIED').length;
      return {
        id: acc.id,
        name: acc.displayName,
        identifier: acc.identifier,
        channel: acc.channel,
        sends,
        replies,
        rate: sends > 0 ? ((replies / sends) * 100).toFixed(1) : '0.0',
      };
    });
  }, [outreachLogs, senderAccounts]);

  const maxCount = Math.max(1, ...stages.map((s) => s.count));

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedTag}
            onChange={(e) => setSelectedTag(e.target.value)}
            className="h-9 px-3 rounded-xl border border-black/10 text-xs font-medium bg-white outline-none"
          >
            <option value="ALL">Compare All Tags</option>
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
                onClick={() => setSelectedChannel(ch)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  selectedChannel === ch ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
                }`}
              >
                {ch === 'ALL' ? 'All Channels' : ch === 'WHATSAPP' ? 'WhatsApp' : 'Gmail'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Dark Multi-Band Sales Funnel Card matching reference aesthetic */}
      <div className="rounded-[26px] bg-[#18181B] text-white p-6 md:p-8 relative overflow-hidden">
        <div
          className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full opacity-50 blur-3xl"
          style={{
            background: 'radial-gradient(circle, rgba(91,92,230,0.7) 0%, rgba(24,24,27,0) 70%)',
          }}
        />
        <div className="relative z-10 flex items-center justify-between mb-6">
          <div>
            <h2 className="text-xl font-bold">End-to-End Conversion Funnel</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Real conversion progression from CSV import through Won Clients
            </p>
          </div>
        </div>

        <div className="relative z-10 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {stages.map((stage, i) => {
            const prev = i > 0 ? stages[i - 1].count : stage.count;
            const stepPct = prev > 0 ? ((stage.count / prev) * 100).toFixed(1) : '0.0';
            const barHeightPct = Math.max(12, Math.round((stage.count / maxCount) * 100));
            return (
              <div
                key={stage.label}
                className="rounded-2xl bg-white/[0.05] border border-white/10 p-4 flex flex-col justify-between min-h-[180px]"
              >
                <div>
                  <p className="text-[11px] text-zinc-400">{stage.label}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums">{stage.count.toLocaleString()}</p>
                  {i > 0 && (
                    <p className="text-[11px] text-emerald-400 tabular-nums mt-0.5">
                      {stepPct}% from prev
                    </p>
                  )}
                </div>
                <div className="mt-4 h-16 flex items-end">
                  <div
                    className="w-full rounded-xl transition-all"
                    style={{
                      height: `${barHeightPct}%`,
                      background: 'linear-gradient(180deg, #FF7A59 0%, #6D57FF 100%)',
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Comparison Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6">
          <h3 className="text-base font-bold text-[#18181B] mb-4">Performance by Lead Category Tag</h3>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-black/5 text-zinc-400">
                <th className="py-2">Tag</th>
                <th className="py-2 text-right">Leads</th>
                <th className="py-2 text-right">Contacted</th>
                <th className="py-2 text-right">Warm</th>
                <th className="py-2 text-right">Reply Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5 tabular-nums">
              {tagPerformance.map((row) => (
                <tr key={row.tag}>
                  <td className="py-2.5 font-semibold text-[#18181B]">{row.tag}</td>
                  <td className="py-2.5 text-right">{row.total}</td>
                  <td className="py-2.5 text-right">{row.contacted}</td>
                  <td className="py-2.5 text-right">{row.warm}</td>
                  <td className="py-2.5 text-right font-semibold text-[#5B5CE6]">{row.rate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6">
          <h3 className="text-base font-bold text-[#18181B] mb-4">Sender Account Output</h3>
          {senderPerformance.length === 0 ? (
            <p className="text-xs text-zinc-400 py-6">Connect WhatsApp or Gmail accounts to compare sender performance.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-black/5 text-zinc-400">
                  <th className="py-2">Sender</th>
                  <th className="py-2">Channel</th>
                  <th className="py-2 text-right">Sent</th>
                  <th className="py-2 text-right">Replies</th>
                  <th className="py-2 text-right">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5 tabular-nums">
                {senderPerformance.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 font-semibold text-[#18181B] truncate max-w-[160px]">
                      {row.identifier}
                    </td>
                    <td className="py-2.5 text-zinc-500">{row.channel}</td>
                    <td className="py-2.5 text-right">{row.sends}</td>
                    <td className="py-2.5 text-right">{row.replies}</td>
                    <td className="py-2.5 text-right font-semibold text-emerald-600">{row.rate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
