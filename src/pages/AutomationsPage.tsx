import { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Clock,
  Database,
  Filter,
  GitFork,
  Mail,
  MessageSquare,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import { renderTemplateForLead } from '../utils/spintax.ts';
import type { Pipeline, PipelineEdge, PipelineNode, PipelineNodeType } from '../types/index.ts';

const DEFAULT_NODES: PipelineNode[] = [
  {
    id: 'n_trigger',
    type: 'trigger_leads',
    title: 'Lead Source & Tag Filter',
    subtitle: 'Select list & target tags',
    x: 60,
    y: 170,
    config: { listId: 'ALL', tag: 'No Website' },
  },
  {
    id: 'n_guard',
    type: 'guard_exclusion',
    title: 'Exclusion & Dedupe Guard',
    subtitle: 'Check OutreachLog ledger',
    x: 270,
    y: 170,
    config: { excludeContacted: true },
  },
  {
    id: 'n_ai',
    type: 'ai_personalizer',
    title: 'AI Brain / Personalizer',
    subtitle: 'Gemini 1-of-1 copy & channel',
    x: 480,
    y: 170,
    config: {
      templateBody:
        'Hi {{firstName}}, saw {{businessName}} has {{rating}} stars in {{city}} without a website. Would love to share a quick mockup!',
      templateSubject: 'Quick idea for {{businessName}}',
    },
  },
  {
    id: 'n_router',
    type: 'router_split',
    title: 'Channel Router',
    subtitle: 'Split WhatsApp vs Gmail',
    x: 690,
    y: 170,
    config: { strategy: 'WHATSAPP_FIRST' },
  },
  {
    id: 'n_wa',
    type: 'whatsapp_sender',
    title: 'WhatsApp Rotation Pool',
    subtitle: 'Multi-device QR rotation',
    x: 910,
    y: 75,
    config: { delayMinSec: 45, delayMaxSec: 120 },
  },
  {
    id: 'n_gmail',
    type: 'gmail_sender',
    title: 'Gmail Rotation Pool',
    subtitle: 'Multi-account OAuth rotation',
    x: 910,
    y: 265,
    config: { delayMinSec: 30, delayMaxSec: 90 },
  },
  {
    id: 'n_wait',
    type: 'wait_followup',
    title: 'Wait & Follow-Up',
    subtitle: 'Halt automatically on reply',
    x: 1130,
    y: 170,
    config: { waitDays: 3 },
  },
  {
    id: 'n_crm',
    type: 'crm_sync',
    title: 'CRM & Inbox Sync',
    subtitle: 'Update state & OutreachLog',
    x: 1340,
    y: 170,
    config: { nextState: 'FOLLOW_UP' },
  },
];

const DEFAULT_EDGES: PipelineEdge[] = [
  { id: 'e1', source: 'n_trigger', target: 'n_guard' },
  { id: 'e2', source: 'n_guard', target: 'n_ai' },
  { id: 'e3', source: 'n_ai', target: 'n_router' },
  { id: 'e4', source: 'n_router', target: 'n_wa', label: 'Has Phone' },
  { id: 'e5', source: 'n_router', target: 'n_gmail', label: 'Has Email' },
  { id: 'e6', source: 'n_wa', target: 'n_wait' },
  { id: 'e7', source: 'n_gmail', target: 'n_wait' },
  { id: 'e8', source: 'n_wait', target: 'n_crm' },
];

const NODE_COLORS: Record<PipelineNodeType, { bg: string; ring: string; icon: React.ComponentType<{ className?: string }> }> = {
  trigger_leads: { bg: '#5B5CE6', ring: 'rgba(91,92,230,0.2)', icon: Filter },
  guard_exclusion: { bg: '#F59E0B', ring: 'rgba(245,158,11,0.2)', icon: ShieldCheck },
  ai_personalizer: { bg: '#9333EA', ring: 'rgba(147,51,234,0.25)', icon: Bot },
  router_split: { bg: '#18181B', ring: 'rgba(24,24,27,0.18)', icon: GitFork },
  whatsapp_sender: { bg: '#22C55E', ring: 'rgba(34,197,94,0.22)', icon: MessageSquare },
  gmail_sender: { bg: '#4F46E5', ring: 'rgba(79,70,229,0.22)', icon: Mail },
  wait_followup: { bg: '#FF7058', ring: 'rgba(255,112,88,0.22)', icon: Clock },
  crm_sync: { bg: '#18181B', ring: 'rgba(24,24,27,0.18)', icon: Database },
};

export function AutomationsPage() {
  const {
    pipelines,
    leadLists,
    leads,
    senderAccounts,
    contactedIdentifiersSet,
    savePipeline,
    removePipeline,
    sendDirectMessage,
    notify,
  } = useWorkspace();

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null);
  const [name, setName] = useState('Local No-Website Outreach Pipeline');
  const [mode, setMode] = useState<'MANUAL' | 'AI_AUTONOMOUS'>('AI_AUTONOMOUS');
  const [status, setStatus] = useState<'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED'>('DRAFT');
  const [aiMissionPrompt, setAiMissionPrompt] = useState(
    'Reach out to open local businesses that have strong Google reviews but no website. Offer a fast, modern website build + local SEO audit and invite them to a quick 10-minute call.'
  );
  const [targetListId, setTargetListId] = useState('ALL');
  const [targetTag, setTargetTag] = useState('No Website');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [excludeContacted, setExcludeContacted] = useState(true);
  const [delayMinSec, setDelayMinSec] = useState(45);
  const [delayMaxSec, setDelayMaxSec] = useState(140);
  const [nodes, setNodes] = useState<PipelineNode[]>(DEFAULT_NODES);
  const [edges] = useState<PipelineEdge[]>(DEFAULT_EDGES);

  const [zoom, setZoom] = useState(0.88);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [dryRunResults, setDryRunResults] = useState<
    Array<{ leadName: string; channel: string; subject: string; body: string; reasoning: string }>
  >([]);

  useEffect(() => {
    if (!selectedPipelineId && pipelines.length > 0) {
      const first = pipelines[0];
      loadPipelineIntoEditor(first);
    }
  }, [pipelines, selectedPipelineId]);

  const loadPipelineIntoEditor = (p: Pipeline) => {
    setSelectedPipelineId(p.id);
    setName(p.name);
    setMode(p.mode);
    setStatus(p.status);
    setAiMissionPrompt(p.aiMissionPrompt);
    setTargetListId(p.targetListId || 'ALL');
    setTargetTag(p.targetTag || 'No Website');
    setSelectedAccountIds(p.selectedAccountIds || []);
    setExcludeContacted(p.excludeContacted);
    setDelayMinSec(p.delayMinSec);
    setDelayMaxSec(p.delayMaxSec);
    setNodes(p.nodes?.length ? p.nodes : DEFAULT_NODES);
    setDryRunResults([]);
  };

  const resetNewPipeline = () => {
    setSelectedPipelineId(null);
    setName(`Pipeline ${pipelines.length + 1}`);
    setMode('AI_AUTONOMOUS');
    setStatus('DRAFT');
    setNodes(DEFAULT_NODES);
    setDryRunResults([]);
  };

  const matchedLeads = useMemo(() => {
    return leads.filter((l) => {
      if (targetListId !== 'ALL' && l.listId !== targetListId) return false;
      if (targetTag !== 'ALL' && !l.tags.includes(targetTag)) return false;
      return true;
    });
  }, [leads, targetListId, targetTag]);

  const eligibleLeads = useMemo(() => {
    if (!excludeContacted) return matchedLeads.filter((l) => !l.doNotContact);
    return matchedLeads.filter((l) => {
      if (l.doNotContact) return false;
      const hasContactedPhone = l.phoneE164 && contactedIdentifiersSet.has(l.phoneE164.toLowerCase());
      const hasContactedEmail = l.emailPrimary && contactedIdentifiersSet.has(l.emailPrimary.toLowerCase());
      return !hasContactedPhone && !hasContactedEmail;
    });
  }, [contactedIdentifiersSet, excludeContacted, matchedLeads]);

  const activeWaAccounts = useMemo(
    () =>
      senderAccounts.filter(
        (a) =>
          a.channel === 'WHATSAPP' &&
          a.isActive &&
          (selectedAccountIds.length === 0 || selectedAccountIds.includes(a.id))
      ),
    [selectedAccountIds, senderAccounts]
  );

  const activeGmailAccounts = useMemo(
    () =>
      senderAccounts.filter(
        (a) =>
          a.channel === 'GMAIL' &&
          a.isActive &&
          (selectedAccountIds.length === 0 || selectedAccountIds.includes(a.id))
      ),
    [selectedAccountIds, senderAccounts]
  );

  const availableTags = useMemo(() => {
    const s = new Set<string>(['ALL', 'No Website', 'Top Rated (4.8+)', 'Open', 'Multi-Channel Ready']);
    leads.forEach((l) => l.tags.forEach((t) => s.add(t)));
    return Array.from(s);
  }, [leads]);

  const handleSave = async (overrideStatus?: 'DRAFT' | 'ACTIVE' | 'PAUSED') => {
    setSaving(true);
    try {
      const nextStatus = overrideStatus || status;
      const saved = await savePipeline(
        {
          name: name.trim() || 'Untitled Pipeline',
          mode,
          status: nextStatus,
          aiMissionPrompt,
          delayMinSec,
          delayMaxSec,
          excludeContacted,
          targetListId,
          targetTag,
          selectedAccountIds,
          nodes,
          edges,
          runsCount: pipelines.find((p) => p.id === selectedPipelineId)?.runsCount || 0,
        },
        selectedPipelineId || undefined
      );
      setSelectedPipelineId(saved.id);
      setStatus(nextStatus);
      notify(`Pipeline "${saved.name}" saved`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save pipeline', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDryRun = async () => {
    const sample = eligibleLeads.slice(0, 3);
    if (sample.length === 0) {
      notify('No eligible leads found for dry-run preview.', 'info');
      return;
    }
    setRunning(true);
    setDryRunResults([]);
    try {
      const aiNode = nodes.find((n) => n.type === 'ai_personalizer');
      const results: typeof dryRunResults = [];

      for (const lead of sample) {
        if (mode === 'AI_AUTONOMOUS') {
          const res = await fetch('/api/ai/personalize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lead,
              missionPrompt: aiMissionPrompt,
              preferredChannel: 'AUTO',
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'AI dry-run failed');
          results.push({
            leadName: lead.businessName,
            channel: data.recommendedChannel,
            subject: data.subject,
            body: data.body,
            reasoning: data.reasoning,
          });
        } else {
          const tplBody = String(aiNode?.config?.templateBody || '');
          const tplSubj = String(aiNode?.config?.templateSubject || '');
          results.push({
            leadName: lead.businessName,
            channel: lead.phoneE164 ? 'WHATSAPP' : 'GMAIL',
            subject: renderTemplateForLead(tplSubj, lead),
            body: renderTemplateForLead(tplBody, lead),
            reasoning: 'Manual deterministic template + spintax rendering',
          });
        }
      }
      setDryRunResults(results);
      notify(`Dry-run completed for ${results.length} real lead(s)`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Dry-run failed', 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleExecutePipelineBatch = async () => {
    if (eligibleLeads.length === 0) {
      notify('No eligible leads to process in this pipeline.', 'info');
      return;
    }
    if (activeWaAccounts.length === 0 && activeGmailAccounts.length === 0) {
      notify('Connect at least one WhatsApp or Gmail account in Accounts first.', 'error');
      return;
    }

    setRunning(true);
    let sent = 0;
    let failed = 0;
    const batch = eligibleLeads.slice(0, 10);
    const aiNode = nodes.find((n) => n.type === 'ai_personalizer');

    try {
      for (let i = 0; i < batch.length; i++) {
        const lead = batch[i];
        let channel: 'WHATSAPP' | 'GMAIL' =
          lead.phoneE164 && activeWaAccounts.length > 0 ? 'WHATSAPP' : 'GMAIL';
        let subject = renderTemplateForLead(String(aiNode?.config?.templateSubject || ''), lead);
        let body = renderTemplateForLead(String(aiNode?.config?.templateBody || ''), lead);

        if (mode === 'AI_AUTONOMOUS') {
          const res = await fetch('/api/ai/personalize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lead,
              missionPrompt: aiMissionPrompt,
              preferredChannel:
                activeWaAccounts.length > 0 && activeGmailAccounts.length > 0
                  ? 'AUTO'
                  : activeWaAccounts.length > 0
                    ? 'WHATSAPP'
                    : 'GMAIL',
            }),
          });
          if (res.ok) {
            const data = await res.json();
            channel = data.recommendedChannel;
            subject = data.subject || subject;
            body = data.body || body;
          }
        }

        const pool = channel === 'WHATSAPP' ? activeWaAccounts : activeGmailAccounts;
        const account = pool[i % pool.length];
        if (!account) {
          failed++;
          continue;
        }

        const result = await sendDirectMessage({
          lead,
          channel,
          account,
          subject,
          body,
          pipelineId: selectedPipelineId || 'manual_run',
        });
        if (result.ok) sent++;
        else failed++;
      }

      await handleSave('ACTIVE');
      notify(`Pipeline executed: ${sent} sent, ${failed} skipped/failed`, sent > 0 ? 'success' : 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Pipeline execution error', 'error');
    } finally {
      setRunning(false);
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const getNodeBadge = (node: PipelineNode): string => {
    if (node.type === 'trigger_leads') return `${matchedLeads.length.toLocaleString()} matched`;
    if (node.type === 'guard_exclusion') return `${eligibleLeads.length.toLocaleString()} clean`;
    if (node.type === 'ai_personalizer') return mode === 'AI_AUTONOMOUS' ? 'Gemini AI' : 'Template';
    if (node.type === 'whatsapp_sender') return `${activeWaAccounts.length} WA`;
    if (node.type === 'gmail_sender') return `${activeGmailAccounts.length} Gmail`;
    if (node.type === 'wait_followup') return `${node.config.waitDays || 3}d wait`;
    return 'Synced';
  };

  return (
    <div className="space-y-4">
      {/* Top Mode & Control Bar */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Switcher */}
          <div className="flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl">
            <button
              onClick={() => setMode('MANUAL')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'MANUAL' ? 'bg-[#18181B] text-white' : 'text-zinc-600'
              }`}
            >
              Manual Mode
            </button>
            <button
              onClick={() => setMode('AI_AUTONOMOUS')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                mode === 'AI_AUTONOMOUS'
                  ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white'
                  : 'text-zinc-600'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              AI Autonomous Mode
            </button>
          </div>

          {/* Pipeline Selector */}
          <select
            value={selectedPipelineId || ''}
            onChange={(e) => {
              const found = pipelines.find((p) => p.id === e.target.value);
              if (found) loadPipelineIntoEditor(found);
            }}
            className="h-9 px-3 rounded-xl border border-black/10 text-xs font-medium bg-white"
          >
            <option value="" disabled>
              Saved Scenarios ({pipelines.length})
            </option>
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.status})
              </option>
            ))}
          </select>

          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-9 px-3 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#18181B] outline-none"
          />

          <button
            onClick={resetNewPipeline}
            className="p-2 rounded-xl border border-black/10 hover:bg-zinc-50 text-zinc-600 cursor-pointer"
            title="New Pipeline"
          >
            <Plus className="w-4 h-4" />
          </button>
          {selectedPipelineId && (
            <button
              onClick={async () => {
                await removePipeline(selectedPipelineId);
                resetNewPipeline();
                notify('Pipeline deleted', 'info');
              }}
              className="p-2 rounded-xl border border-black/10 hover:bg-red-50 text-zinc-400 hover:text-red-600 cursor-pointer"
              title="Delete Pipeline"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleDryRun()}
            disabled={running}
            className="px-3.5 py-2 rounded-xl border border-black/10 text-xs font-semibold text-[#18181B] hover:bg-zinc-50 cursor-pointer disabled:opacity-40"
          >
            Dry-Run Preview
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-3.5 py-2 rounded-xl border border-black/10 text-xs font-semibold text-[#18181B] hover:bg-zinc-50 cursor-pointer flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            onClick={() => void handleExecutePipelineBatch()}
            disabled={running}
            className="px-4 py-2 rounded-xl bg-[#5B5CE6] hover:bg-[#494AD5] text-white text-xs font-semibold cursor-pointer flex items-center gap-1.5 disabled:opacity-40"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {running ? 'Running...' : 'Run Pipeline'}
          </button>
        </div>
      </div>

      {/* Make.com-Style Interactive Dotted Canvas */}
      <div className="relative bg-white rounded-[24px] border border-black/[0.06] overflow-hidden h-[500px]">
        {/* Zoom Controls */}
        <div className="absolute top-4 right-4 z-20 flex items-center gap-1 bg-white/90 backdrop-blur-sm border border-black/10 rounded-xl p-1 shadow-xs">
          <button
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.1).toFixed(2))))}
            className="p-1.5 rounded-lg hover:bg-zinc-100 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4 text-zinc-600" />
          </button>
          <span className="px-2 text-[11px] font-semibold tabular-nums text-zinc-600">
            {Math.round(zoom * 100)}%
          </span>
          <button
            onClick={() => setZoom((z) => Math.min(1.2, Number((z + 0.1).toFixed(2))))}
            className="p-1.5 rounded-lg hover:bg-zinc-100 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4 text-zinc-600" />
          </button>
          <button
            onClick={() => setZoom(0.88)}
            className="p-1.5 rounded-lg hover:bg-zinc-100 cursor-pointer"
            title="Fit View"
          >
            <Maximize2 className="w-3.5 h-3.5 text-zinc-600" />
          </button>
        </div>

        {/* Canvas Scroll Area */}
        <div className="w-full h-full canvas-dots overflow-auto relative">
          <div
            className="relative min-w-[1520px] min-h-[460px] origin-top-left transition-transform duration-150"
            style={{ transform: `scale(${zoom})` }}
          >
            {/* Smooth Bezier Connector Paths */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none">
              {edges.map((edge) => {
                const src = nodes.find((n) => n.id === edge.source);
                const tgt = nodes.find((n) => n.id === edge.target);
                if (!src || !tgt) return null;
                const x1 = src.x + 88;
                const y1 = src.y + 44;
                const x2 = tgt.x;
                const y2 = tgt.y + 44;
                const dx = Math.abs(x2 - x1) * 0.5;
                const pathD = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                return (
                  <g key={edge.id}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke="#CBD5E1"
                      strokeWidth="2.5"
                    />
                    <circle cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} r="4" fill="#5B5CE6" />
                  </g>
                );
              })}
            </svg>

            {/* Make.com Circular-Style Modules */}
            {nodes.map((node) => {
              const meta = NODE_COLORS[node.type];
              const Icon = meta.icon;
              const isSelected = selectedNodeId === node.id;
              return (
                <button
                  key={node.id}
                  onClick={() => setSelectedNodeId(node.id)}
                  style={{ left: node.x, top: node.y }}
                  className="absolute w-36 flex flex-col items-center text-center group cursor-pointer"
                >
                  <div
                    className={`w-[88px] h-[88px] rounded-full flex items-center justify-center text-white shadow-lg transition-transform group-hover:scale-105 ${
                      isSelected ? 'ring-4 ring-[#5B5CE6]' : ''
                    }`}
                    style={{
                      backgroundColor: meta.bg,
                      boxShadow: `0 12px 28px ${meta.ring}`,
                    }}
                  >
                    <Icon className="w-8 h-8" />
                  </div>
                  <span className="mt-2 px-2 py-0.5 rounded-md bg-white border border-black/10 text-[10px] font-bold tabular-nums text-[#18181B] shadow-2xs">
                    {getNodeBadge(node)}
                  </span>
                  <p className="mt-1.5 text-xs font-bold text-[#18181B] leading-tight">
                    {node.title}
                  </p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">{node.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Dry-Run Preview Results */}
      {dryRunResults.length > 0 && (
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#18181B]">
              Dry-Run Preview ({mode === 'AI_AUTONOMOUS' ? 'Gemini AI Output' : 'Manual Template Output'})
            </h3>
            <button
              onClick={() => setDryRunResults([])}
              className="text-xs text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {dryRunResults.map((res, idx) => (
              <div key={idx} className="p-4 rounded-2xl bg-[#F8F9FB] border border-black/5 text-xs space-y-2">
                <div className="flex items-center justify-between font-bold text-[#18181B]">
                  <span className="truncate">{res.leadName}</span>
                  <span className="text-[#5B5CE6] shrink-0">{res.channel}</span>
                </div>
                {res.subject && <p className="font-semibold text-zinc-700">Subj: {res.subject}</p>}
                <p className="text-zinc-600 whitespace-pre-line">{res.body}</p>
                <p className="text-[11px] text-zinc-400 italic">{res.reasoning}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Right-Hand Slide-Over Node Inspector Drawer */}
      {selectedNode && (
        <div className="fixed inset-0 z-50 bg-black/35 flex justify-end">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-black/5 pb-4">
              <div>
                <h3 className="text-base font-bold text-[#18181B]">{selectedNode.title}</h3>
                <p className="text-xs text-zinc-500">{selectedNode.subtitle}</p>
              </div>
              <button
                onClick={() => setSelectedNodeId(null)}
                className="p-2 rounded-xl hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedNode.type === 'trigger_leads' && (
              <div className="space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Source Lead List</label>
                  <select
                    value={targetListId}
                    onChange={(e) => setTargetListId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-black/10 bg-white"
                  >
                    <option value="ALL">
                      All Lists ({(leads.length || leadLists.reduce((s, l) => s + (l.eligibleCount || 0), 0)).toLocaleString()})
                    </option>
                    {leadLists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.eligibleCount.toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">Required Tag Filter</label>
                  <select
                    value={targetTag}
                    onChange={(e) => setTargetTag(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-black/10 bg-white"
                  >
                    {availableTags.map((t) => (
                      <option key={t} value={t}>
                        {t === 'ALL' ? 'All Tags' : t}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="p-3 rounded-xl bg-[#F8F9FB] text-zinc-600 tabular-nums">
                  Currently matching <strong>{matchedLeads.length.toLocaleString()}</strong> leads.
                </p>
              </div>
            )}

            {selectedNode.type === 'guard_exclusion' && (
              <div className="space-y-3 text-xs">
                <button
                  onClick={() => setExcludeContacted(!excludeContacted)}
                  className="w-full p-4 rounded-2xl border border-black/10 flex items-center justify-between font-semibold cursor-pointer"
                >
                  <span>Exclude Previously Contacted (OutreachLog)</span>
                  <span className={excludeContacted ? 'text-emerald-600' : 'text-zinc-400'}>
                    {excludeContacted ? 'ON' : 'OFF'}
                  </span>
                </button>
                <p className="text-zinc-500 tabular-nums">
                  {eligibleLeads.length.toLocaleString()} eligible after stripping{' '}
                  {(matchedLeads.length - eligibleLeads.length).toLocaleString()} already-contacted or DNC leads.
                </p>
              </div>
            )}

            {selectedNode.type === 'ai_personalizer' && (
              <div className="space-y-4 text-xs">
                {mode === 'AI_AUTONOMOUS' ? (
                  <div>
                    <label className="block font-semibold text-zinc-700 mb-1">
                      AI Autonomous Mission & Offer Prompt
                    </label>
                    <textarea
                      rows={5}
                      value={aiMissionPrompt}
                      onChange={(e) => setAiMissionPrompt(e.target.value)}
                      className="w-full p-3 rounded-xl border border-black/10 outline-none focus:border-[#5B5CE6]"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1">
                        Manual Email Subject Template
                      </label>
                      <input
                        type="text"
                        value={String(selectedNode.config.templateSubject || '')}
                        onChange={(e) =>
                          setNodes((prev) =>
                            prev.map((n) =>
                              n.id === selectedNode.id
                                ? { ...n, config: { ...n.config, templateSubject: e.target.value } }
                                : n
                            )
                          )
                        }
                        className="w-full h-10 px-3 rounded-xl border border-black/10"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-zinc-700 mb-1">
                        Manual Body Template (Variables + Spintax)
                      </label>
                      <textarea
                        rows={5}
                        value={String(selectedNode.config.templateBody || '')}
                        onChange={(e) =>
                          setNodes((prev) =>
                            prev.map((n) =>
                              n.id === selectedNode.id
                                ? { ...n, config: { ...n.config, templateBody: e.target.value } }
                                : n
                            )
                          )
                        }
                        className="w-full p-3 rounded-xl border border-black/10"
                      />
                    </div>
                  </>
                )}
              </div>
            )}

            {(selectedNode.type === 'whatsapp_sender' || selectedNode.type === 'gmail_sender') && (
              <div className="space-y-3 text-xs">
                <p className="font-semibold text-zinc-700">
                  Select {selectedNode.type === 'whatsapp_sender' ? 'WhatsApp' : 'Gmail'} Accounts for Rotation
                </p>
                {senderAccounts
                  .filter((a) =>
                    selectedNode.type === 'whatsapp_sender'
                      ? a.channel === 'WHATSAPP'
                      : a.channel === 'GMAIL'
                  )
                  .map((acc) => {
                    const checked =
                      selectedAccountIds.length === 0 || selectedAccountIds.includes(acc.id);
                    return (
                      <label
                        key={acc.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-[#F8F9FB] cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const base =
                                selectedAccountIds.length === 0
                                  ? senderAccounts.map((s) => s.id)
                                  : selectedAccountIds;
                              const next = e.target.checked
                                ? Array.from(new Set([...base, acc.id]))
                                : base.filter((id) => id !== acc.id);
                              setSelectedAccountIds(next);
                            }}
                          />
                          <span className="font-medium">{acc.identifier}</span>
                        </div>
                        <span className="tabular-nums text-zinc-500">
                          {acc.sentToday}/{acc.dailyLimit}
                        </span>
                      </label>
                    );
                  })}
              </div>
            )}

            {selectedNode.type === 'wait_followup' && (
              <div className="space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    Wait Days Before Follow-Up
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={Number(selectedNode.config.waitDays || 3)}
                    onChange={(e) =>
                      setNodes((prev) =>
                        prev.map((n) =>
                          n.id === selectedNode.id
                            ? { ...n, config: { ...n.config, waitDays: Number(e.target.value) || 3 } }
                            : n
                        )
                      )
                    }
                    className="w-full h-10 px-3 rounded-xl border border-black/10 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 mb-1">
                    Delay Range Between Sends (sec)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      value={delayMinSec}
                      onChange={(e) => setDelayMinSec(Math.max(5, Number(e.target.value) || 30))}
                      className="w-full h-10 px-3 rounded-xl border border-black/10 tabular-nums"
                    />
                    <span>to</span>
                    <input
                      type="number"
                      value={delayMaxSec}
                      onChange={(e) => setDelayMaxSec(Math.max(delayMinSec, Number(e.target.value) || 120))}
                      className="w-full h-10 px-3 rounded-xl border border-black/10 tabular-nums"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={() => {
                void handleSave();
                setSelectedNodeId(null);
              }}
              className="w-full py-2.5 rounded-xl bg-[#18181B] text-white text-xs font-semibold cursor-pointer"
            >
              Apply & Save Pipeline
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
