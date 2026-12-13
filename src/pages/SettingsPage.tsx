import { useMemo, useState } from 'react';
import { Download, Search, ShieldAlert, Plus } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

export function SettingsPage() {
  const { outreachLogs, settings, saveSettings, leads, updateLeadTagsAndNotes, notify } =
    useWorkspace();

  const [ledgerSearch, setLedgerSearch] = useState('');
  const [newRuleTag, setNewRuleTag] = useState('');
  const [newRuleField, setNewRuleField] = useState<'websiteClean' | 'rating' | 'reviewCount'>('rating');
  const [newRuleValue, setNewRuleValue] = useState('4.5');

  const filteredLogs = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    if (!q) return outreachLogs;
    return outreachLogs.filter(
      (l) =>
        l.recipientIdentifier.toLowerCase().includes(q) ||
        l.leadName.toLowerCase().includes(q) ||
        l.senderIdentifier.toLowerCase().includes(q) ||
        l.channel.toLowerCase().includes(q)
    );
  }, [ledgerSearch, outreachLogs]);

  const handleExportLedger = () => {
    const header = 'Channel,Recipient,Business,Sender,Status,Subject,Message';
    const rows = filteredLogs.map((l) =>
      [
        l.channel,
        `"${l.recipientIdentifier}"`,
        `"${l.leadName.replace(/"/g, '""')}"`,
        `"${l.senderIdentifier}"`,
        l.status,
        `"${(l.subject || '').replace(/"/g, '""')}"`,
        `"${(l.messageBody || '').replace(/"/g, '""')}"`,
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `outreach_exclusion_ledger_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleMarkDnc = async (leadId: string) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    await updateLeadTagsAndNotes(leadId, { doNotContact: true });
    notify(`${lead.businessName} added to Do-Not-Contact`, 'info');
  };

  return (
    <div className="space-y-6">
      {/* Global Limits */}
      {settings && (
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#18181B]">Global Sending & Anti-Ban Limits</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-zinc-600 mb-1">Default WhatsApp Daily Cap</label>
              <input
                type="number"
                defaultValue={settings.waDailyCap}
                onBlur={(e) => {
                  const val = Math.max(1, Math.min(500, Number(e.target.value) || 45));
                  if (val !== settings.waDailyCap) {
                    void saveSettings({ waDailyCap: val });
                  }
                }}
                className="w-full h-10 px-3 rounded-xl border border-black/10 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-600 mb-1">Default Gmail Daily Cap</label>
              <input
                type="number"
                defaultValue={settings.gmailDailyCap}
                onBlur={(e) => {
                  const val = Math.max(1, Math.min(2000, Number(e.target.value) || 50));
                  if (val !== settings.gmailDailyCap) {
                    void saveSettings({ gmailDailyCap: val });
                  }
                }}
                className="w-full h-10 px-3 rounded-xl border border-black/10 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-zinc-600 mb-1">Sticky-Sender Enforcement</label>
              <button
                onClick={() => void saveSettings({ stickySenderEnabled: !settings.stickySenderEnabled })}
                className="w-full h-10 px-3 rounded-xl border border-black/10 font-semibold text-left flex items-center justify-between cursor-pointer"
              >
                <span>Sticky Sender</span>
                <span className={settings.stickySenderEnabled ? 'text-emerald-600' : 'text-zinc-400'}>
                  {settings.stickySenderEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
            <div>
              <label className="block font-semibold text-zinc-600 mb-1">Quiet Hours</label>
              <button
                onClick={() => void saveSettings({ quietHoursEnabled: !settings.quietHoursEnabled })}
                className="w-full h-10 px-3 rounded-xl border border-black/10 font-semibold text-left flex items-center justify-between cursor-pointer"
              >
                <span>Pause Overnight</span>
                <span className={settings.quietHoursEnabled ? 'text-[#5B5CE6]' : 'text-zinc-400'}>
                  {settings.quietHoursEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto-Tagging Rules Builder */}
      {settings && (
        <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#18181B]">Auto-Tagging Rules</h2>
          <div className="space-y-2">
            {settings.autoTagRules.map((rule) => (
              <div
                key={rule.id}
                className="p-3.5 rounded-xl bg-[#F8F9FB] flex items-center justify-between text-xs"
              >
                <span>
                  If <strong>{rule.field}</strong> {rule.operator} <strong>{rule.value || 'empty'}</strong> →
                  Apply tag <strong>{rule.tagName}</strong>
                </span>
                <button
                  onClick={() => {
                    const updated = settings.autoTagRules.map((r) =>
                      r.id === rule.id ? { ...r, enabled: !r.enabled } : r
                    );
                    void saveSettings({ autoTagRules: updated });
                  }}
                  className={`font-semibold cursor-pointer ${
                    rule.enabled ? 'text-emerald-600' : 'text-zinc-400'
                  }`}
                >
                  {rule.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <select
              value={newRuleField}
              onChange={(e) => setNewRuleField(e.target.value as any)}
              className="h-9 px-3 rounded-xl border border-black/10 text-xs bg-white"
            >
              <option value="rating">Rating ≥</option>
              <option value="reviewCount">Reviews ≥</option>
              <option value="websiteClean">Website is empty</option>
            </select>
            {newRuleField !== 'websiteClean' && (
              <input
                type="text"
                value={newRuleValue}
                onChange={(e) => setNewRuleValue(e.target.value)}
                className="w-24 h-9 px-3 rounded-xl border border-black/10 text-xs tabular-nums"
              />
            )}
            <input
              type="text"
              value={newRuleTag}
              onChange={(e) => setNewRuleTag(e.target.value)}
              placeholder="Tag name..."
              className="h-9 px-3 rounded-xl border border-black/10 text-xs"
            />
            <button
              onClick={() => {
                if (!newRuleTag.trim()) return;
                const next = [
                  ...settings.autoTagRules,
                  {
                    id: `rule_${Date.now()}`,
                    field: newRuleField,
                    operator: newRuleField === 'websiteClean' ? ('empty' as const) : ('gte' as const),
                    value: newRuleField === 'websiteClean' ? '' : newRuleValue,
                    tagName: newRuleTag.trim(),
                    enabled: true,
                  },
                ];
                void saveSettings({ autoTagRules: next });
                setNewRuleTag('');
              }}
              className="px-3.5 h-9 rounded-xl bg-[#18181B] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Rule
            </button>
          </div>
        </div>
      )}

      {/* Permanent Exclusion Ledger */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#18181B]">
              Permanent Contact History & Exclusion Ledger
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
              {outreachLogs.length} contact record(s) logged to prevent duplicate outreach across campaigns
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search phone, email, business..."
                className="h-9 pl-8 pr-3 rounded-xl border border-black/10 text-xs outline-none"
              />
            </div>
            <button
              onClick={handleExportLedger}
              className="px-3.5 h-9 rounded-xl border border-black/10 text-xs font-semibold hover:bg-zinc-50 cursor-pointer inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#F8F9FB] border-b border-black/5 text-zinc-500">
                <th className="py-2.5 px-3">Recipient</th>
                <th className="py-2.5 px-3">Business</th>
                <th className="py-2.5 px-3">Channel</th>
                <th className="py-2.5 px-3">Sender Account</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-zinc-400">
                    No outreach history recorded yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.slice(0, 100).map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-50">
                    <td className="py-2.5 px-3 font-mono-tabular">{log.recipientIdentifier}</td>
                    <td className="py-2.5 px-3 font-semibold text-[#18181B]">{log.leadName}</td>
                    <td className="py-2.5 px-3">{log.channel}</td>
                    <td className="py-2.5 px-3 text-zinc-500">{log.senderIdentifier}</td>
                    <td className="py-2.5 px-3 font-medium">{log.status}</td>
                    <td className="py-2.5 px-3 text-right">
                      {log.leadId && (
                        <button
                          onClick={() => void handleMarkDnc(log.leadId)}
                          className="text-red-600 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ShieldAlert className="w-3 h-3" />
                          Do Not Contact
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
