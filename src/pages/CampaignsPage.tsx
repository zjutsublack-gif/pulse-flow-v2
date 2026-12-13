import { useMemo, useState } from 'react';
import {
  Mail,
  MessageSquare,
  Play,
  Pause,
  Square,
  Plus,
  Send,
  Sparkles,
  Upload,
  Check,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import { renderTemplateForLead } from '../utils/spintax.ts';
import type { ChannelType, NavPage } from '../types/index.ts';

interface CampaignsPageProps {
  onNavigate: (page: NavPage) => void;
  onOpenCsvModal: () => void;
}

export function CampaignsPage({ onNavigate, onOpenCsvModal }: CampaignsPageProps) {
  const {
    leadLists,
    leads,
    senderAccounts,
    campaigns,
    contactedIdentifiersSet,
    launchLiveCampaign,
    toggleCampaignStatus,
    stopCampaign,
    sendDirectMessage,
    notify,
  } = useWorkspace();

  const [channel, setChannel] = useState<ChannelType>('GMAIL');
  const [subTab, setSubTab] = useState<'START' | 'LIVE' | 'DIRECT'>('START');

  // Start Campaign state
  const [campaignName, setCampaignName] = useState('No-Website Local Outreach');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [targetListId, setTargetListId] = useState<string>('ALL');
  const [targetTag, setTargetTag] = useState<string>('No Website');
  const [editorMode, setEditorMode] = useState<'SUBJECT' | 'BODY' | 'FOLLOWUP'>('BODY');
  const [subjectTemplate, setSubjectTemplate] = useState(
    'Quick question about {{businessName}} in {{city}}'
  );
  const [bodyTemplate, setBodyTemplate] = useState(
    '{Hi|Hello|Hey} {{firstName}} team,\n\nI noticed {{businessName}} has a {{rating}}-star rating on Google Maps in {{city}} with {{reviews}} reviews — especially "{{reviewHighlight}}".\n\nI noticed you currently do not have a website listed on Google Maps. Would you be open to a quick 3-minute walkthrough of how local {{category}} businesses convert more calls with a clean site?\n\nBest regards'
  );
  const [followUpTemplate, setFollowUpTemplate] = useState(
    'Just bumping this up in case it got buried — happy to send over a quick mockup for {{businessName}}.'
  );
  const [emailsPerHour, setEmailsPerHour] = useState(25);
  const [delayMinSec, setDelayMinSec] = useState(45);
  const [delayMaxSec, setDelayMaxSec] = useState(140);
  const [launching, setLaunching] = useState(false);

  // Direct Send state
  const [directLeadQuery, setDirectLeadQuery] = useState('');
  const [directLeadId, setDirectLeadId] = useState('');
  const [directAccountId, setDirectAccountId] = useState('');
  const [directSubject, setDirectSubject] = useState('');
  const [directBody, setDirectBody] = useState('');
  const [draftingAi, setDraftingAi] = useState(false);
  const [sendingDirect, setSendingDirect] = useState(false);

  const channelAccounts = useMemo(
    () => senderAccounts.filter((a) => a.channel === channel && a.isActive),
    [channel, senderAccounts]
  );

  const effectiveAccountIds = useMemo(() => {
    if (selectedAccountIds.length > 0) {
      return selectedAccountIds.filter((id) => channelAccounts.some((a) => a.id === id));
    }
    return channelAccounts.map((a) => a.id);
  }, [channelAccounts, selectedAccountIds]);

  const availableTags = useMemo(() => {
    const set = new Set<string>(['ALL', 'No Website', 'Top Rated (4.8+)', 'Open', 'Multi-Channel Ready']);
    leads.forEach((l) => l.tags.forEach((t) => set.add(t)));
    return Array.from(set);
  }, [leads]);

  const totalEligibleFromLists = useMemo(
    () => leadLists.reduce((sum, l) => sum + (l.eligibleCount || 0), 0),
    [leadLists]
  );

  const audienceStats = useMemo(() => {
    const base = leads.filter((l) => {
      if (targetListId !== 'ALL' && l.listId !== targetListId) return false;
      if (targetTag !== 'ALL' && !l.tags.includes(targetTag)) return false;
      if (channel === 'GMAIL' && !l.emailPrimary) return false;
      if (channel === 'WHATSAPP' && !l.phoneE164) return false;
      return true;
    });

    const excluded = base.filter((l) => {
      const id = channel === 'GMAIL' ? l.emailPrimary : l.phoneE164;
      return l.doNotContact || contactedIdentifiersSet.has(id.toLowerCase());
    });
    const eligible = base.filter((l) => {
      const id = channel === 'GMAIL' ? l.emailPrimary : l.phoneE164;
      return !l.doNotContact && !contactedIdentifiersSet.has(id.toLowerCase());
    });

    return { totalMatched: base.length, eligible, excludedCount: excluded.length };
  }, [channel, contactedIdentifiersSet, leads, targetListId, targetTag]);

  const previewLead = audienceStats.eligible[0] || leads[0];
  const liveCount = useMemo(
    () => campaigns.filter((c) => c.status === 'LIVE' && c.channel === channel).length,
    [campaigns, channel]
  );
  const channelCampaigns = useMemo(
    () => campaigns.filter((c) => c.channel === channel),
    [campaigns, channel]
  );

  const poolDailyCapacity = useMemo(
    () =>
      channelAccounts
        .filter((a) => effectiveAccountIds.includes(a.id))
        .reduce((s, a) => s + a.dailyLimit, 0),
    [channelAccounts, effectiveAccountIds]
  );

  const cycleHours = useMemo(() => {
    const perHourTotal = Math.max(1, emailsPerHour * Math.max(1, effectiveAccountIds.length));
    return (audienceStats.eligible.length / perHourTotal).toFixed(1);
  }, [audienceStats.eligible.length, effectiveAccountIds.length, emailsPerHour]);

  const handleLaunch = async () => {
    if (effectiveAccountIds.length === 0) {
      notify(`Connect at least one ${channel} account in Accounts first.`, 'error');
      return;
    }
    if (audienceStats.eligible.length === 0) {
      notify('No eligible leads match the selected list/tag with valid contact info.', 'error');
      return;
    }
    setLaunching(true);
    try {
      await launchLiveCampaign({
        name: campaignName.trim() || `${channel} Outreach`,
        channel,
        targetListId,
        targetTag,
        selectedAccountIds: effectiveAccountIds,
        subjectTemplate,
        bodyTemplate,
        followUpTemplate,
        emailsPerHour,
        delayMinSec,
        delayMaxSec,
        eligibleLeads: audienceStats.eligible,
        excludedCount: audienceStats.excludedCount,
      });
      setSubTab('LIVE');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to launch campaign', 'error');
    } finally {
      setLaunching(false);
    }
  };

  const handleAiDraftDirect = async () => {
    const lead = leads.find((l) => l.id === directLeadId);
    if (!lead) {
      notify('Select a lead first', 'info');
      return;
    }
    setDraftingAi(true);
    try {
      const res = await fetch('/api/ai/personalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead,
          missionPrompt: 'Offer website design, Google Maps visibility, and lead generation services.',
          preferredChannel: channel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI draft failed');
      setDirectSubject(data.subject || '');
      setDirectBody(data.body || '');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI draft failed', 'error');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleDirectSend = async () => {
    const lead = leads.find((l) => l.id === directLeadId);
    const account = channelAccounts.find((a) => a.id === directAccountId) || channelAccounts[0];
    if (!lead || !account || !directBody.trim()) {
      notify('Select a lead, sender account, and enter message text.', 'error');
      return;
    }
    setSendingDirect(true);
    try {
      const res = await sendDirectMessage({
        lead,
        channel,
        account,
        subject: directSubject,
        body: directBody,
      });
      if (!res.ok) {
        notify(res.error || 'Send failed', 'error');
      } else {
        notify(`Sent via ${account.identifier} to ${lead.businessName}`, 'success');
        setDirectBody('');
      }
    } finally {
      setSendingDirect(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Channel Switcher & Sub-Navigation Tabs */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] px-5 pt-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-6 overflow-x-auto">
          {[
            { id: 'START' as const, label: 'Start Campaign' },
            { id: 'LIVE' as const, label: `Live Campaigns (${liveCount})` },
            { id: 'DIRECT' as const, label: 'Direct Send' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`pb-3.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                subTab === tab.id
                  ? 'border-[#5B5CE6] text-[#5B5CE6]'
                  : 'border-transparent text-zinc-500 hover:text-[#18181B]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Toggle Switch between Gmail & WhatsApp Campaigns */}
        <div className="pb-3 flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl self-start md:self-auto">
          <button
            onClick={() => {
              setChannel('GMAIL');
              setSelectedAccountIds([]);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              channel === 'GMAIL' ? 'bg-[#5B5CE6] text-white' : 'text-zinc-600'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email (Gmail)
          </button>
          <button
            onClick={() => {
              setChannel('WHATSAPP');
              setSelectedAccountIds([]);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              channel === 'WHATSAPP' ? 'bg-[#18181B] text-white' : 'text-zinc-600'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            WhatsApp
          </button>
        </div>
      </div>

      {/* TAB 1: START CAMPAIGN */}
      {subTab === 'START' && (
        <div className="space-y-5">
          {/* Header Bar */}
          <div className="bg-white rounded-[22px] border border-black/[0.06] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-extrabold tracking-tight text-[#18181B]">
                START {channel === 'GMAIL' ? 'EMAIL' : 'WHATSAPP'} CAMPAIGN
              </h2>
              <input
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                className="h-9 px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#18181B] outline-none focus:bg-white focus:ring-2 focus:ring-[#5B5CE6]/30"
              />
            </div>

            <button
              onClick={() => void handleLaunch()}
              disabled={launching}
              className="px-5 py-2.5 rounded-xl bg-[#5B5CE6] hover:bg-[#494AD5] text-white text-xs font-semibold transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50 self-start sm:self-auto"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {launching ? 'Launching...' : 'Launch Live'}
            </button>
          </div>

          {/* Row 1: Account Stack + Contact List */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left: Account Stack */}
            <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold text-zinc-400">AUTO-ROTATION LOGIC</p>
                  <h3 className="text-base font-bold text-[#18181B]">Account Stack</h3>
                </div>
                <button
                  onClick={() => onNavigate('accounts')}
                  className="px-3 py-1.5 rounded-xl border border-black/10 text-xs font-semibold text-[#5B5CE6] hover:bg-[#5B5CE6]/5 cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add / Rotate Accounts
                </button>
              </div>

              {channelAccounts.length === 0 ? (
                <div className="p-4 rounded-2xl bg-[#F8F9FB] text-xs text-zinc-500">
                  No active {channel} accounts found. Connect accounts in the Accounts page first.
                </div>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {channelAccounts.map((acc) => {
                    const checked = effectiveAccountIds.includes(acc.id);
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          const current = new Set(effectiveAccountIds);
                          if (current.has(acc.id)) current.delete(acc.id);
                          else current.add(acc.id);
                          setSelectedAccountIds(Array.from(current));
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between text-xs cursor-pointer ${
                          checked ? 'border-[#5B5CE6]/40 bg-[#5B5CE6]/[0.04]' : 'border-black/5 bg-[#F8F9FB]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-4 h-4 rounded-md flex items-center justify-center ${
                              checked ? 'bg-[#5B5CE6] text-white' : 'border border-zinc-300 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className="font-semibold text-[#18181B] truncate">{acc.identifier}</span>
                        </div>
                        <span className="tabular-nums text-zinc-500 shrink-0">
                          {acc.sentToday}/{acc.dailyLimit}/day
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-xs text-zinc-500 tabular-nums pt-1">
                {effectiveAccountIds.length} Connected {channel === 'GMAIL' ? 'Gmails' : 'WhatsApp Numbers'} ·{' '}
                <strong className="text-[#18181B]">{poolDailyCapacity}/day capacity</strong>
              </p>
            </div>

            {/* Right: Contact List */}
            <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold text-zinc-400">AUDIENCE SEGMENT</p>
                  <h3 className="text-base font-bold text-[#18181B]">Contact List</h3>
                </div>
                <button
                  onClick={onOpenCsvModal}
                  className="px-3 py-1.5 rounded-xl border border-black/10 text-xs font-semibold text-[#18181B] hover:bg-zinc-50 cursor-pointer flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Lead List</label>
                  <select
                    value={targetListId}
                    onChange={(e) => setTargetListId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-black/10 text-xs font-medium bg-white"
                  >
                    <option value="ALL">
                      All Lists ({(leads.length || totalEligibleFromLists).toLocaleString()})
                    </option>
                    {leadLists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.name} ({list.eligibleCount.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Category Tag</label>
                  <select
                    value={targetTag}
                    onChange={(e) => setTargetTag(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-black/10 text-xs font-medium bg-white"
                  >
                    {availableTags.map((t) => (
                      <option key={t} value={t}>
                        {t === 'ALL' ? 'All Tags' : t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#F8F9FB] grid grid-cols-3 gap-3 text-xs tabular-nums">
                <div>
                  <p className="text-zinc-400">Matched</p>
                  <p className="text-base font-bold text-[#18181B]">
                    {audienceStats.totalMatched.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">Eligible</p>
                  <p className="text-base font-bold text-emerald-600">
                    {audienceStats.eligible.length.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-400">Excluded</p>
                  <p className="text-base font-bold text-orange-600">
                    {audienceStats.excludedCount.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2: Text Template */}
          <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#18181B]">Text Template</h3>
              <div className="flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl">
                {channel === 'GMAIL' && (
                  <button
                    onClick={() => setEditorMode('SUBJECT')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      editorMode === 'SUBJECT' ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
                    }`}
                  >
                    SUBJECT
                  </button>
                )}
                <button
                  onClick={() => setEditorMode('BODY')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    editorMode === 'BODY' ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
                  }`}
                >
                  BODY
                </button>
                <button
                  onClick={() => setEditorMode('FOLLOWUP')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    editorMode === 'FOLLOWUP' ? 'bg-white text-[#18181B] shadow-xs' : 'text-zinc-500'
                  }`}
                >
                  FOLLOW-UP
                </button>
              </div>
            </div>

            {editorMode === 'SUBJECT' && channel === 'GMAIL' ? (
              <input
                type="text"
                value={subjectTemplate}
                onChange={(e) => setSubjectTemplate(e.target.value)}
                className="w-full h-11 px-4 rounded-xl border border-black/10 text-sm outline-none focus:border-[#5B5CE6]"
              />
            ) : editorMode === 'BODY' ? (
              <textarea
                rows={6}
                value={bodyTemplate}
                onChange={(e) => setBodyTemplate(e.target.value)}
                className="w-full p-4 rounded-xl border border-black/10 text-sm outline-none focus:border-[#5B5CE6]"
              />
            ) : (
              <textarea
                rows={5}
                value={followUpTemplate}
                onChange={(e) => setFollowUpTemplate(e.target.value)}
                className="w-full p-4 rounded-xl border border-black/10 text-sm outline-none focus:border-[#5B5CE6]"
              />
            )}

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs text-zinc-500">
              <span>
                Variables: <code className="font-mono-tabular">{'{{firstName}}'}</code>,{' '}
                <code className="font-mono-tabular">{'{{businessName}}'}</code>,{' '}
                <code className="font-mono-tabular">{'{{category}}'}</code>,{' '}
                <code className="font-mono-tabular">{'{{city}}'}</code>,{' '}
                <code className="font-mono-tabular">{'{{rating}}'}</code>,{' '}
                <code className="font-mono-tabular">{'{{reviewHighlight}}'}</code>, spintax{' '}
                <code className="font-mono-tabular">{'{Hi|Hello}'}</code>
              </span>
            </div>

            {previewLead && (
              <div className="p-4 rounded-2xl bg-[#F8F9FB] border border-black/5 text-xs space-y-1">
                <p className="font-semibold text-zinc-400">
                  Live Preview ({previewLead.businessName})
                </p>
                {channel === 'GMAIL' && (
                  <p className="font-semibold text-[#18181B]">
                    Subject: {renderTemplateForLead(subjectTemplate, previewLead)}
                  </p>
                )}
                <p className="text-zinc-700 whitespace-pre-line">
                  {renderTemplateForLead(
                    editorMode === 'FOLLOWUP' ? followUpTemplate : bodyTemplate,
                    previewLead
                  )}
                </p>
              </div>
            )}
          </div>

          {/* Row 3: Velocity Limits & Iteration Stats */}
          <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-5">
            <h3 className="text-base font-bold text-[#18181B]">VELOCITY LIMITS & ITERATION STATS</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <div className="flex justify-between text-xs font-semibold mb-2">
                  <span className="text-zinc-600">
                    {channel === 'GMAIL' ? 'Emails' : 'Messages'} per hour / account
                  </span>
                  <span className="tabular-nums text-[#5B5CE6]">{emailsPerHour}/hr</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  value={emailsPerHour}
                  onChange={(e) => setEmailsPerHour(Number(e.target.value))}
                  className="w-full accent-[#5B5CE6]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-2">
                  Randomized Delay Window (seconds)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={5}
                    value={delayMinSec}
                    onChange={(e) => setDelayMinSec(Math.max(5, Number(e.target.value) || 15))}
                    className="w-full h-10 px-3 rounded-xl border border-black/10 text-xs tabular-nums"
                  />
                  <span className="text-xs text-zinc-400">to</span>
                  <input
                    type="number"
                    min={delayMinSec}
                    value={delayMaxSec}
                    onChange={(e) => setDelayMaxSec(Math.max(delayMinSec, Number(e.target.value) || 60))}
                    className="w-full h-10 px-3 rounded-xl border border-black/10 text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-black/5">
              <div>
                <p className="text-[11px] font-semibold text-zinc-400">CYCLE TIME</p>
                <p className="text-xl font-bold tabular-nums text-[#18181B]">{cycleHours} hrs</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-zinc-400">DAILY POOL LIMIT</p>
                <p className="text-xl font-bold tabular-nums text-[#18181B]">
                  {poolDailyCapacity.toLocaleString()} sends/day
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F8F9FB] text-xs text-zinc-600">
              <strong>NOTE:</strong> Rotating across{' '}
              <strong className="text-[#18181B]">{effectiveAccountIds.length}</strong> active{' '}
              {channel === 'GMAIL' ? 'Gmail' : 'WhatsApp'} accounts for{' '}
              <strong className="text-[#18181B]">{audienceStats.eligible.length}</strong> eligible contacts.{' '}
              <strong className="text-orange-600">{audienceStats.excludedCount}</strong> previously contacted or DNC leads were automatically excluded.
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE CAMPAIGNS */}
      {subTab === 'LIVE' && (
        <div className="space-y-4">
          {channelCampaigns.length === 0 ? (
            <div className="bg-white rounded-[24px] border border-black/[0.06] p-12 text-center">
              <p className="text-base font-semibold text-[#18181B]">
                No {channel === 'GMAIL' ? 'Email' : 'WhatsApp'} campaigns launched yet
              </p>
              <p className="text-xs text-zinc-500 mt-1">
                Configure your Account Stack, Contact List, and Template in Start Campaign, then click Launch Live.
              </p>
              <button
                onClick={() => setSubTab('START')}
                className="mt-4 px-4 py-2 rounded-xl bg-[#5B5CE6] text-white text-xs font-semibold cursor-pointer"
              >
                Create Campaign
              </button>
            </div>
          ) : (
            channelCampaigns.map((camp) => {
              const pct =
                camp.totalEligible > 0
                  ? Math.min(100, Math.round((camp.sentCount / camp.totalEligible) * 100))
                  : 0;
              return (
                <div
                  key={camp.id}
                  className="bg-white rounded-[22px] border border-black/[0.06] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-base font-bold text-[#18181B]">{camp.name}</h3>
                        <span
                          className={`text-xs font-semibold ${
                            camp.status === 'LIVE'
                              ? 'text-emerald-600'
                              : camp.status === 'PAUSED'
                                ? 'text-amber-600'
                                : camp.status === 'COMPLETED'
                                  ? 'text-[#5B5CE6]'
                                  : 'text-zinc-400'
                          }`}
                        >
                          · {camp.status === 'LIVE' ? 'Live · Rotating' : camp.status}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
                        {camp.selectedAccountIds.length} rotated {camp.channel} accounts · Tag: {camp.targetTag} ·{' '}
                        {camp.excludedCount} skipped previously contacted
                      </p>
                    </div>

                    {camp.status !== 'STOPPED' && camp.status !== 'COMPLETED' && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => void toggleCampaignStatus(camp)}
                          className="px-3.5 py-1.5 rounded-xl border border-black/10 text-xs font-semibold hover:bg-zinc-50 cursor-pointer flex items-center gap-1.5"
                        >
                          {camp.status === 'LIVE' ? (
                            <>
                              <Pause className="w-3.5 h-3.5" /> Pause
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" /> Resume
                            </>
                          )}
                        </button>
                        <button
                          onClick={() => void stopCampaign(camp)}
                          className="px-3.5 py-1.5 rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer flex items-center gap-1.5"
                        >
                          <Square className="w-3.5 h-3.5" /> Stop
                        </button>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1.5 tabular-nums">
                      <span className="text-zinc-500">Delivery Progress</span>
                      <span className="font-semibold text-[#18181B]">
                        {camp.sentCount} / {camp.totalEligible} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className="h-full bg-[#5B5CE6] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: DIRECT SEND */}
      {subTab === 'DIRECT' && (
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4 max-w-2xl">
          <h3 className="text-base font-bold text-[#18181B]">
            Direct {channel === 'GMAIL' ? 'Gmail' : 'WhatsApp'} Send
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Recipient Lead</label>
              <input
                type="text"
                value={directLeadQuery}
                onChange={(e) => setDirectLeadQuery(e.target.value)}
                placeholder={`Filter ${leads.length.toLocaleString()} leads by name, phone, email...`}
                className="w-full h-9 px-3 rounded-xl border border-black/10 text-xs mb-1.5 outline-none focus:border-[#5B5CE6]"
              />
              <select
                value={directLeadId}
                onChange={(e) => setDirectLeadId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-black/10 text-xs bg-white"
              >
                <option value="">Select lead...</option>
                {leads
                  .filter((l) => {
                    if (channel === 'GMAIL' ? !l.emailPrimary : !l.phoneE164) return false;
                    const q = directLeadQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      l.businessName.toLowerCase().includes(q) ||
                      l.emailPrimary.toLowerCase().includes(q) ||
                      l.phoneE164.toLowerCase().includes(q) ||
                      l.city.toLowerCase().includes(q)
                    );
                  })
                  .slice(0, 100)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.businessName} ({channel === 'GMAIL' ? l.emailPrimary : l.phoneE164})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Sender Account</label>
              <select
                value={directAccountId}
                onChange={(e) => setDirectAccountId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-black/10 text-xs bg-white"
              >
                <option value="">Auto-select active account</option>
                {channelAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.identifier}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {channel === 'GMAIL' && (
            <input
              type="text"
              value={directSubject}
              onChange={(e) => setDirectSubject(e.target.value)}
              placeholder="Email subject..."
              className="w-full h-10 px-3.5 rounded-xl border border-black/10 text-xs outline-none focus:border-[#5B5CE6]"
            />
          )}

          <textarea
            rows={5}
            value={directBody}
            onChange={(e) => setDirectBody(e.target.value)}
            placeholder={`Write your ${channel === 'GMAIL' ? 'email' : 'WhatsApp'} message...`}
            className="w-full p-3.5 rounded-xl border border-black/10 text-xs outline-none focus:border-[#5B5CE6]"
          />

          <div className="flex items-center justify-between">
            <button
              onClick={() => void handleAiDraftDirect()}
              disabled={draftingAi || !directLeadId}
              className="px-4 py-2 rounded-xl border border-black/10 text-xs font-semibold text-[#5B5CE6] hover:bg-[#5B5CE6]/5 disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {draftingAi ? 'Drafting...' : 'AI Draft for Lead'}
            </button>

            <button
              onClick={() => void handleDirectSend()}
              disabled={sendingDirect || !directLeadId || !directBody.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#18181B] text-white text-xs font-semibold hover:bg-zinc-800 disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingDirect ? 'Sending...' : 'Send Now'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
