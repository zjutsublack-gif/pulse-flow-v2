import { useMemo, useState } from 'react';
import { ChevronRight, ArrowUpRight, MoreHorizontal } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import type { NavPage } from '../types/index.ts';

interface DashboardPageProps {
  onNavigate: (page: NavPage) => void;
  onOpenCsvModal: () => void;
}

export function DashboardPage({ onNavigate, onOpenCsvModal }: DashboardPageProps) {
  const { leadLists, leads, leadsSyncing, senderAccounts, outreachLogs, conversations } = useWorkspace();
  const [selectedStageIndex, setSelectedStageIndex] = useState<number>(1);

  const metrics = useMemo(() => {
    const totalImportedFromLists = leadLists.reduce((sum, l) => sum + (l.totalRows || 0), 0);
    const totalEligibleFromLists = leadLists.reduce((sum, l) => sum + (l.eligibleCount || 0), 0);
    const noWebsiteFromLists = leadLists.reduce((sum, l) => sum + (l.noWebsiteCount || 0), 0);
    const hasCompleteLeads = totalEligibleFromLists === 0 || leads.length >= totalEligibleFromLists;

    let loadedNewLeadsCount = 0;
    let followUpCount = 0;
    let repliedCount = 0;
    let interestedCount = 0;
    let noWebsiteTag = 0;
    let hasWebsiteTag = 0;
    let multiChannelTag = 0;
    let topRatedTag = 0;
    const cityCounts = new Map<string, number>();

    for (const lead of leads) {
      if (lead.pipelineState === 'NEW_LEAD') loadedNewLeadsCount++;
      else if (lead.pipelineState === 'FOLLOW_UP') followUpCount++;
      else if (lead.pipelineState === 'REPLIED') repliedCount++;
      else if (lead.pipelineState === 'INTERESTED' || lead.pipelineState === 'WON') interestedCount++;

      if (lead.tags.includes('No Website') || !lead.websiteClean) noWebsiteTag++;
      else hasWebsiteTag++;

      if (lead.tags.includes('Multi-Channel Ready') || (lead.phoneE164 && (lead.emailPrimary || lead.emailSecondary))) {
        multiChannelTag++;
      }
      if (lead.tags.includes('Top Rated (4.8+)') || lead.rating >= 4.8) {
        topRatedTag++;
      }

      const city = lead.city || lead.state || '';
      if (city) {
        cityCounts.set(city, (cityCounts.get(city) || 0) + 1);
      }
    }

    const newLeadsCount = hasCompleteLeads
      ? loadedNewLeadsCount
      : Math.max(loadedNewLeadsCount, totalEligibleFromLists - followUpCount - repliedCount - interestedCount);

    if (!hasCompleteLeads && noWebsiteFromLists > 0) {
      noWebsiteTag = noWebsiteFromLists;
      hasWebsiteTag = Math.max(0, totalEligibleFromLists - noWebsiteFromLists);
    }

    const totalActive = newLeadsCount + followUpCount + repliedCount + interestedCount;
    const contactedBase = followUpCount + repliedCount + interestedCount;
    const conversionPct =
      contactedBase > 0 ? Number(((interestedCount / contactedBase) * 100).toFixed(2)) : 0;
    const replyRatePct =
      contactedBase > 0 ? Number((((repliedCount + interestedCount) / contactedBase) * 100).toFixed(1)) : 0;

    // Channel split from real outreachLogs
    const waSent = outreachLogs.filter((o) => o.channel === 'WHATSAPP' && o.status !== 'SKIPPED_EXCLUDED').length;
    const gmailSent = outreachLogs.filter((o) => o.channel === 'GMAIL' && o.status !== 'SKIPPED_EXCLUDED').length;

    const topCities = Array.from(cityCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);

    const waAccounts = senderAccounts.filter((a) => a.channel === 'WHATSAPP');
    const gmailAccounts = senderAccounts.filter((a) => a.channel === 'GMAIL');
    const connectedWa = waAccounts.filter((a) => a.status === 'CONNECTED').length;
    const connectedGmail = gmailAccounts.filter((a) => a.status === 'CONNECTED').length;
    const totalDailyCap = senderAccounts
      .filter((a) => a.isActive)
      .reduce((sum, a) => sum + (a.dailyLimit || 0), 0);
    const totalSentToday = senderAccounts
      .filter((a) => a.isActive)
      .reduce((sum, a) => sum + (a.sentToday || 0), 0);

    return {
      totalImportedFromLists,
      totalEligibleFromLists,
      noWebsiteFromLists,
      hasCompleteLeads,
      newLeadsCount,
      followUpCount,
      repliedCount,
      interestedCount,
      totalActive,
      conversionPct,
      replyRatePct,
      noWebsiteTag,
      hasWebsiteTag,
      multiChannelTag,
      topRatedTag,
      waSent,
      gmailSent,
      topCities,
      waAccounts,
      gmailAccounts,
      connectedWa,
      connectedGmail,
      totalDailyCap,
      totalSentToday,
      unreadConversations: conversations.filter((c) => c.unreadCount > 0).length,
    };
  }, [conversations, leadLists, leads, outreachLogs, senderAccounts]);

  const funnelStages = [
    { label: 'Interested', value: metrics.interestedCount },
    { label: 'Replied', value: metrics.repliedCount },
    { label: 'Follow Up', value: metrics.followUpCount },
    { label: 'New Leads', value: metrics.newLeadsCount },
  ];

  // Semi-circular conversion arc math
  const gaugeRadius = 96;
  const halfCircumference = Math.PI * gaugeRadius;
  const clampedPct = Math.min(100, Math.max(0, metrics.conversionPct));
  const arcDashOffset = halfCircumference - (clampedPct / 100) * halfCircumference;

  // Donut chart segments
  const tagTotal = Math.max(
    1,
    metrics.noWebsiteTag + metrics.hasWebsiteTag + metrics.multiChannelTag + metrics.topRatedTag
  );
  const donutSegments = [
    { label: 'No Website', count: metrics.noWebsiteTag, color: '#FF7058' },
    { label: 'Has Website', count: metrics.hasWebsiteTag, color: '#5B5CE6' },
    { label: 'Multi-Channel', count: metrics.multiChannelTag, color: '#18181B' },
    { label: 'Top Rated 4.8+', count: metrics.topRatedTag, color: '#22C55E' },
  ];

  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let runningOffset = 0;

  return (
    <div className="space-y-5">
      {/* Top Row: Asymmetric Hero Bento Grid matching reference screenshot */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Dark Card: Sales Funnel */}
        <div className="lg:col-span-8 relative overflow-hidden rounded-[26px] bg-[#18181B] text-white p-6 flex flex-col justify-between min-h-[300px]">
          {/* Subtle coral-to-violet ambient corner glow */}
          <div
            className="pointer-events-none absolute -top-24 -right-20 w-80 h-80 rounded-full opacity-55 blur-3xl"
            style={{
              background: 'radial-gradient(circle, rgba(108,82,255,0.7) 0%, rgba(24,24,27,0) 70%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-semibold tracking-tight text-white">Sales Funnel</h2>
              {leadsSyncing && (
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  Syncing {leads.length.toLocaleString()} / {metrics.totalEligibleFromLists.toLocaleString()}...
                </span>
              )}
            </div>
            <button
              onClick={() => onNavigate('funnel')}
              className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="Open full Sales Funnel analytics"
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>
          </div>

          {/* Interactive 4-stage flow + Ribbon SVG */}
          <div className="relative z-10 mt-6 flex-1 flex flex-col justify-end">
            {/* Flowing multi-band coral-to-violet SVG ribbon behind columns */}
            <svg
              viewBox="0 0 800 180"
              preserveAspectRatio="none"
              className="w-full h-36 pointer-events-none select-none"
            >
              <defs>
                <linearGradient id="funnelRibbonGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FF7A59" />
                  <stop offset="45%" stopColor="#B85CE6" />
                  <stop offset="100%" stopColor="#5B46F6" />
                </linearGradient>
              </defs>
              <path
                d="M 0 72 C 130 72, 180 42, 320 42 C 460 42, 520 18, 800 18 L 800 162 C 520 162, 460 138, 320 138 C 180 138, 130 108, 0 108 Z"
                fill="url(#funnelRibbonGrad)"
                opacity="0.72"
              />
              <path
                d="M 0 80 C 130 80, 180 56, 320 56 C 460 56, 520 36, 800 36 L 800 144 C 520 144, 460 124, 320 124 C 180 124, 130 100, 0 100 Z"
                fill="url(#funnelRibbonGrad)"
                opacity="0.48"
              />
            </svg>

            {/* 4 Stage Columns overlaid cleanly matching reference */}
            <div className="grid grid-cols-4 gap-2 -mt-36 relative z-20 items-stretch min-h-[188px]">
              {funnelStages.map((stage, idx) => {
                const isSelected = selectedStageIndex === idx;
                return (
                  <button
                    key={stage.label}
                    onClick={() => setSelectedStageIndex(idx)}
                    className={`text-left p-4 rounded-2xl transition-all duration-150 flex flex-col justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-white text-[#18181B] shadow-xl'
                        : 'bg-transparent text-white hover:bg-white/[0.06] border-r border-white/10 last:border-r-0 rounded-none'
                    }`}
                  >
                    <div>
                      <p className={`text-xs font-medium ${isSelected ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {stage.label}
                      </p>
                      <p className="mt-1.5 text-2xl font-bold tabular-nums tracking-tight">
                        {stage.value.toLocaleString()}
                      </p>
                    </div>
                    {isSelected && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onNavigate('pipeline');
                        }}
                        className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-[#18181B] hover:text-[#5B5CE6]"
                      >
                        <span>Insight</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Dark Card: Conversion Arc Gauge */}
        <div className="lg:col-span-4 relative overflow-hidden rounded-[26px] bg-[#18181B] text-white p-6 flex flex-col justify-between min-h-[300px]">
          <div
            className="pointer-events-none absolute -top-20 -left-16 w-64 h-64 rounded-full opacity-40 blur-3xl"
            style={{
              background: 'radial-gradient(circle, rgba(255,107,87,0.5) 0%, rgba(24,24,27,0) 70%)',
            }}
          />

          <div className="relative z-10 flex items-center justify-between">
            <h2 className="text-xl font-semibold tracking-tight">Conversion</h2>
            <span className="text-xs text-zinc-400 tabular-nums">
              {metrics.interestedCount}/{metrics.followUpCount + metrics.repliedCount + metrics.interestedCount}
            </span>
          </div>

          <div className="relative z-10 flex flex-col items-center justify-center my-2">
            <svg viewBox="0 0 240 136" className="w-60 h-34 overflow-visible">
              <defs>
                <linearGradient id="gaugeArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#FF7A59" />
                  <stop offset="55%" stopColor="#C45CE6" />
                  <stop offset="100%" stopColor="#6D57FF" />
                </linearGradient>
              </defs>
              {/* Background Track */}
              <path
                d="M 24 120 A 96 96 0 0 1 216 120"
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="26"
                strokeLinecap="butt"
              />
              {/* Active Gradient Progress */}
              <path
                d="M 24 120 A 96 96 0 0 1 216 120"
                fill="none"
                stroke="url(#gaugeArcGrad)"
                strokeWidth="26"
                strokeLinecap="butt"
                strokeDasharray={halfCircumference}
                strokeDashoffset={arcDashOffset}
                className="transition-all duration-500"
              />
            </svg>
            <div className="-mt-12 text-center">
              <p className="text-3xl font-bold tabular-nums tracking-tight">
                {metrics.conversionPct.toFixed(2)}%
              </p>
              <p className="mt-1 text-xs font-medium text-emerald-400 tabular-nums">
                {metrics.replyRatePct}% reply rate
              </p>
            </div>
          </div>

          <div className="relative z-10">
            <p className="text-sm font-semibold text-white">
              {metrics.interestedCount > 0 ? 'Active conversion pipeline' : 'Ready for first campaign'}
            </p>
            <p className="text-xs text-zinc-400 mt-0.5">
              {metrics.totalImportedFromLists > 0
                ? `${metrics.totalEligibleFromLists.toLocaleString()} eligible leads across ${leadLists.length} list${leadLists.length === 1 ? '' : 's'}`
                : 'Import a Google Maps CSV list to start tracking live conversions'}
            </p>
          </div>
        </div>
      </div>

      {/* Middle Row: 3 Clean Light KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">New Leads Ready</p>
            <button
              onClick={() => onNavigate('leads')}
              className="text-xs font-medium text-[#5B5CE6] hover:underline cursor-pointer"
            >
              View lists
            </button>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums tracking-tight text-[#18181B]">
            {metrics.newLeadsCount.toLocaleString()}
          </p>
          <p className="mt-2 text-xs text-zinc-500 tabular-nums">
            <span className="font-semibold text-emerald-600">
              {metrics.noWebsiteFromLists.toLocaleString()} No Website
            </span>{' '}
            · {metrics.totalImportedFromLists.toLocaleString()} total imported
          </p>
        </div>

        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">Active Follow Ups</p>
            <button
              onClick={() => onNavigate('campaigns')}
              className="text-xs font-medium text-[#5B5CE6] hover:underline cursor-pointer"
            >
              Campaigns
            </button>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums tracking-tight text-[#18181B]">
            {metrics.followUpCount.toLocaleString()}
          </p>
          <p className="mt-2 text-xs text-zinc-500 tabular-nums">
            <span className="font-semibold text-[#18181B]">{metrics.totalSentToday} sent today</span> ·{' '}
            {outreachLogs.filter((l) => l.status !== 'SKIPPED_EXCLUDED').length} total logged
          </p>
        </div>

        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-zinc-500">Replied & Interested</p>
            <button
              onClick={() => onNavigate('inbox')}
              className="text-xs font-medium text-[#5B5CE6] hover:underline cursor-pointer"
            >
              Open inbox
            </button>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums tracking-tight text-[#18181B]">
            {(metrics.repliedCount + metrics.interestedCount).toLocaleString()}
          </p>
          <p className="mt-2 text-xs text-zinc-500 tabular-nums">
            <span className="font-semibold text-[#5B5CE6]">{metrics.repliedCount} replied</span> ·{' '}
            <span className="font-semibold text-emerald-600">{metrics.interestedCount} interested</span>
          </p>
        </div>
      </div>

      {/* Bottom Row: 3 Analytical & Operational Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Card 1: Lead Categories & Tags Donut */}
        <div className="lg:col-span-4 bg-white rounded-[22px] border border-black/[0.06] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#18181B]">Lead Categories</h3>
            <button
              onClick={onOpenCsvModal}
              className="text-xs font-medium text-[#5B5CE6] hover:underline cursor-pointer"
            >
              + Import CSV
            </button>
          </div>

          <div className="mt-4 flex items-center gap-6">
            <svg viewBox="0 0 120 120" className="w-28 h-28 shrink-0 -rotate-90">
              <circle
                cx="60"
                cy="60"
                r={donutRadius}
                fill="none"
                stroke="#F1F5F9"
                strokeWidth="16"
              />
              {donutSegments.map((seg) => {
                const segLength = (seg.count / tagTotal) * donutCircumference;
                const dashArray = `${segLength} ${donutCircumference - segLength}`;
                const dashOffset = -runningOffset;
                runningOffset += segLength;
                if (seg.count === 0) return null;
                return (
                  <circle
                    key={seg.label}
                    cx="60"
                    cy="60"
                    r={donutRadius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="16"
                    strokeDasharray={dashArray}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
            </svg>

            <div className="flex-1 space-y-2.5">
              {donutSegments.map((seg) => (
                <div key={seg.label} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="text-zinc-600 truncate">{seg.label}</span>
                  </div>
                  <span className="font-semibold tabular-nums text-[#18181B]">
                    {seg.count.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Card 2: Channel & Geographic Distribution */}
        <div className="lg:col-span-4 bg-white rounded-[22px] border border-black/[0.06] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#18181B]">Channels & Markets</h3>
            <span className="text-xs text-zinc-400 tabular-nums">
              {metrics.waSent + metrics.gmailSent} sends
            </span>
          </div>

          <div className="mt-4 space-y-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-zinc-700">WhatsApp Pool</span>
                <span className="tabular-nums font-semibold">{metrics.waSent.toLocaleString()}</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all"
                  style={{
                    width: `${
                      metrics.waSent + metrics.gmailSent > 0
                        ? (metrics.waSent / (metrics.waSent + metrics.gmailSent)) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-medium text-zinc-700">Gmail Pool</span>
                <span className="tabular-nums font-semibold">{metrics.gmailSent.toLocaleString()}</span>
              </div>
              <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#5B5CE6] transition-all"
                  style={{
                    width: `${
                      metrics.waSent + metrics.gmailSent > 0
                        ? (metrics.gmailSent / (metrics.waSent + metrics.gmailSent)) * 100
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-black/5">
              <p className="text-[11px] font-medium text-zinc-400 mb-1.5">Top Lead Markets</p>
              {metrics.topCities.length === 0 ? (
                <p className="text-xs text-zinc-500">No city data imported yet</p>
              ) : (
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  {metrics.topCities.map(([city, count]) => (
                    <div key={city} className="flex items-center justify-between">
                      <span className="text-zinc-600 truncate">{city}</span>
                      <span className="font-semibold tabular-nums">{count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Card 3: Active Sender Pool (Dark-Purple Accent Card matching reference bottom-right) */}
        <div
          className="lg:col-span-4 rounded-[22px] p-6 text-white flex flex-col justify-between relative overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #27224C 0%, #3E2F92 55%, #18181B 100%)',
          }}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Active Sender Pool</h3>
            <button
              onClick={() => onNavigate('accounts')}
              className="text-xs font-medium text-white/80 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              Manage
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="my-4">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums">
                {metrics.connectedWa + metrics.connectedGmail}
              </span>
              <span className="text-xs text-white/70">connected senders</span>
            </div>
            <p className="text-xs text-white/75 mt-1 tabular-nums">
              {metrics.connectedWa} WhatsApp · {metrics.connectedGmail} Gmail · {metrics.totalSentToday}/
              {metrics.totalDailyCap} daily cap used
            </p>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex -space-x-2">
              {senderAccounts.slice(0, 5).map((acc) => (
                <div
                  key={acc.id}
                  title={`${acc.displayName} (${acc.identifier})`}
                  className="w-8 h-8 rounded-full border-2 border-[#27224C] bg-white/15 text-[11px] font-semibold flex items-center justify-center overflow-hidden"
                >
                  {acc.photoUrl ? (
                    <img
                      src={acc.photoUrl}
                      alt={acc.displayName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    acc.channel === 'WHATSAPP' ? 'WA' : 'GM'
                  )}
                </div>
              ))}
              {senderAccounts.length > 5 && (
                <div className="w-8 h-8 rounded-full border-2 border-[#27224C] bg-black text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
                  +{senderAccounts.length - 5}
                </div>
              )}
              {senderAccounts.length === 0 && (
                <span className="text-xs text-white/60">No sender accounts linked yet</span>
              )}
            </div>

            <button
              onClick={() => onNavigate('accounts')}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              Connect Account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
