import { useMemo, useState } from 'react';
import { Building2, Mail, Phone, Globe, X } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import type { Lead } from '../types/index.ts';

export function ClientsPage() {
  const { leads, outreachLogs, updateLeadTagsAndNotes, changeLeadState, notify } = useWorkspace();
  const [selectedClient, setSelectedClient] = useState<Lead | null>(null);
  const [dealValueInput, setDealValueInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [page, setPage] = useState(1);

  const PAGE_SIZE = 500;

  const clients = useMemo(
    () => leads.filter((l) => l.pipelineState === 'INTERESTED' || l.pipelineState === 'WON'),
    [leads]
  );

  const totalPages = Math.max(1, Math.ceil(clients.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedClients = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return clients.slice(start, start + PAGE_SIZE);
  }, [clients, safePage]);

  const openInspector = (lead: Lead) => {
    setSelectedClient(lead);
    setDealValueInput(String(lead.dealValue || 0));
    setNotesInput(lead.notes || '');
  };

  const handleSaveDetails = async () => {
    if (!selectedClient) return;
    const val = Math.max(0, Number(dealValueInput) || 0);
    await updateLeadTagsAndNotes(selectedClient.id, {
      dealValue: val,
      notes: notesInput,
    });
    setSelectedClient({ ...selectedClient, dealValue: val, notes: notesInput });
    notify('Client record updated', 'success');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-6 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-[#18181B]">Interested & Won Clients</h2>
          <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">
            {clients.length.toLocaleString()} active opportunities and converted client accounts
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-zinc-400">Pipeline Value</p>
          <p className="text-xl font-bold tabular-nums text-[#18181B]">
            ${clients.reduce((sum, c) => sum + (c.dealValue || 0), 0).toLocaleString()}
          </p>
        </div>
      </div>

      {clients.length === 0 ? (
        <div className="bg-white rounded-[24px] border border-black/[0.06] p-12 text-center">
          <Building2 className="w-10 h-10 text-zinc-300 mx-auto" />
          <h3 className="mt-3 text-base font-semibold text-[#18181B]">No clients or interested leads yet</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Leads marked Interested or promoted from your Pipeline and Inbox appear here automatically.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-[22px] border border-black/[0.06] overflow-hidden">
          {clients.length > PAGE_SIZE && (
            <div className="px-4 py-3 border-b border-black/5 flex items-center justify-between text-xs">
              <span className="text-zinc-500 tabular-nums">
                Showing {((safePage - 1) * PAGE_SIZE + 1).toLocaleString()}–
                {Math.min(safePage * PAGE_SIZE, clients.length).toLocaleString()} of{' '}
                {clients.length.toLocaleString()} clients
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-lg border border-black/10 font-medium disabled:opacity-40 cursor-pointer"
                >
                  Prev 500
                </button>
                <span className="px-2 font-semibold tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 rounded-lg border border-black/10 font-medium disabled:opacity-40 cursor-pointer"
                >
                  Next 500
                </button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#F8F9FB] border-b border-black/5 text-zinc-500">
                  <th className="py-3 px-4">Business</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Web Presence</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Deal Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/5">
                {pagedClients.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => openInspector(c)}
                    className="hover:bg-zinc-50 cursor-pointer"
                  >
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#18181B]">{c.businessName}</p>
                      <p className="text-[11px] text-zinc-500">{c.category}</p>
                    </td>
                    <td className="py-3.5 px-4 text-zinc-600">
                      {[c.city, c.state].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      {!c.websiteClean ? (
                        <span className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 text-[11px] font-medium">
                          No Website
                        </span>
                      ) : (
                        <span className="text-zinc-600">{c.websiteClean}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono-tabular">
                      <div>{c.phoneE164 || '—'}</div>
                      <div className="text-[11px] text-zinc-500 font-sans">{c.emailPrimary || ''}</div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold">
                      {c.pipelineState === 'WON' ? (
                        <span className="text-emerald-600">Won Client</span>
                      ) : (
                        <span className="text-[#5B5CE6]">Interested</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold tabular-nums">
                      ${(c.dealValue || 0).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedClient && (
        <div className="fixed inset-0 z-50 bg-black/35 flex justify-end">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-[#18181B]">{selectedClient.businessName}</h3>
                <p className="text-xs text-zinc-500">{selectedClient.category}</p>
              </div>
              <button
                onClick={() => setSelectedClient(null)}
                className="p-2 rounded-xl hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-zinc-700 p-4 rounded-2xl bg-[#F8F9FB]">
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-zinc-400" />
                <span className="font-mono-tabular">{selectedClient.phoneE164 || 'No phone'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-zinc-400" />
                <span>{selectedClient.emailPrimary || 'No email'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-zinc-400" />
                <span>{selectedClient.websiteClean || 'No Website'}</span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Deal Value ($)</label>
                <input
                  type="number"
                  value={dealValueInput}
                  onChange={(e) => setDealValueInput(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-black/10 text-sm tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Deal Notes</label>
                <textarea
                  rows={4}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  className="w-full p-3 rounded-xl border border-black/10 text-xs outline-none"
                  placeholder="Meeting notes, pricing quoted, next steps..."
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => void handleSaveDetails()}
                  className="flex-1 py-2.5 rounded-xl bg-[#18181B] text-white text-xs font-semibold cursor-pointer"
                >
                  Save Notes & Value
                </button>
                {selectedClient.pipelineState !== 'WON' && (
                  <button
                    onClick={async () => {
                      await changeLeadState(selectedClient.id, 'WON');
                      setSelectedClient({ ...selectedClient, pipelineState: 'WON' });
                    }}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Mark Won
                  </button>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-black/5">
              <p className="text-xs font-semibold text-[#18181B] mb-2">Communication Timeline</p>
              {outreachLogs.filter((l) => l.leadId === selectedClient.id).length === 0 ? (
                <p className="text-xs text-zinc-400">No logged outreach messages yet.</p>
              ) : (
                <div className="space-y-2">
                  {outreachLogs
                    .filter((l) => l.leadId === selectedClient.id)
                    .map((log) => (
                      <div key={log.id} className="p-3 rounded-xl border border-black/5 text-xs">
                        <div className="flex justify-between font-semibold">
                          <span>{log.channel}</span>
                          <span className="text-zinc-500">{log.status}</span>
                        </div>
                        <p className="text-zinc-600 mt-1">{log.messageBody}</p>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
