import { useEffect, useMemo, useState } from 'react';
import { Mail, MessageSquare, RefreshCw, Send, Sparkles, Star, CheckCircle2 } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext.tsx';
import {
  addConversationMessage,
  listConversationMessages,
  upsertConversation,
} from '../lib/firestore.ts';
import { getGmailTokenForEmail } from '../lib/firebase.ts';
import type { ChannelType, Conversation, ConversationMessage, PipelineState } from '../types/index.ts';

export function InboxPage() {
  const {
    user,
    conversations,
    senderAccounts,
    leads,
    changeLeadState,
    syncGmailInboxForAccount,
    notify,
  } = useWorkspace();

  const [channelTab, setChannelTab] = useState<ChannelType>('WHATSAPP');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNREAD' | 'REPLIED' | 'INTERESTED'>('ALL');
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [syncingGmail, setSyncingGmail] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<Array<{ label: string; text: string }>>([]);
  const [loadingAi, setLoadingAi] = useState(false);

  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (c.channel !== channelTab) return false;
      if (statusFilter === 'UNREAD' && c.unreadCount <= 0) return false;
      if (statusFilter === 'REPLIED' && c.pipelineState !== 'REPLIED') return false;
      if (statusFilter === 'INTERESTED' && c.pipelineState !== 'INTERESTED') return false;
      return true;
    });
  }, [channelTab, conversations, statusFilter]);

  const activeConv: Conversation | null = useMemo(
    () => filteredConversations.find((c) => c.id === selectedConvId) || filteredConversations[0] || null,
    [filteredConversations, selectedConvId]
  );

  useEffect(() => {
    if (!user || !activeConv) {
      setMessages([]);
      return;
    }
    setLoadingMessages(true);
    setAiSuggestions([]);
    listConversationMessages(user.uid, activeConv.id)
      .then((msgs) => setMessages(msgs))
      .catch((err) => notify(err instanceof Error ? err.message : 'Failed to load messages', 'error'))
      .finally(() => setLoadingMessages(false));

    if (activeConv.unreadCount > 0) {
      void upsertConversation(user.uid, activeConv.id, { ...activeConv, unreadCount: 0 }, true);
    }
  }, [activeConv?.id, user]);

  const handleSyncGmail = async () => {
    const gmailAccounts = senderAccounts.filter((a) => a.channel === 'GMAIL' && a.isActive);
    if (gmailAccounts.length === 0) {
      notify('Connect a Gmail account in Accounts first.', 'info');
      return;
    }
    setSyncingGmail(true);
    try {
      let total = 0;
      for (const acc of gmailAccounts) {
        total += await syncGmailInboxForAccount(acc);
      }
      notify(`Synced ${total} Gmail thread message(s)`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gmail sync failed', 'error');
    } finally {
      setSyncingGmail(false);
    }
  };

  const handleGenerateAiReplies = async () => {
    if (!activeConv) return;
    setLoadingAi(true);
    try {
      const res = await fetch('/api/ai/suggest-replies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadName: activeConv.leadName,
          leadCategory: activeConv.leadCategory,
          leadCity: activeConv.leadCity,
          channel: activeConv.channel,
          messages: messages.map((m) => ({ direction: m.direction, body: m.body })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI suggestion failed');
      setAiSuggestions(data.replies || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to generate suggestions', 'error');
    } finally {
      setLoadingAi(false);
    }
  };

  const handleSendReply = async () => {
    if (!user || !activeConv || !replyText.trim()) return;
    const senderAcc = senderAccounts.find(
      (a) => a.id === activeConv.senderAccountId || a.identifier === activeConv.senderIdentifier
    );
    if (!senderAcc) {
      notify('Sender account for this thread is no longer connected.', 'error');
      return;
    }

    setSending(true);
    try {
      let extId = '';
      let nextThreadId = activeConv.threadId;

      if (activeConv.channel === 'WHATSAPP') {
        const res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: senderAcc.sessionId,
            toPhoneE164: activeConv.recipientIdentifier,
            text: replyText.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'WhatsApp reply failed');
        extId = data.messageId || '';
      } else {
        const token = getGmailTokenForEmail(senderAcc.identifier);
        if (!token) {
          throw new Error(`Authorize ${senderAcc.identifier} in Accounts to send Gmail replies.`);
        }
        const lastSubject = messages.find((m) => m.subject)?.subject || `Re: ${activeConv.leadName}`;
        const res = await fetch('/api/gmail/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fromEmail: senderAcc.identifier,
            toEmail: activeConv.recipientIdentifier,
            subject: lastSubject.startsWith('Re:') ? lastSubject : `Re: ${lastSubject}`,
            body: replyText.trim(),
            threadId: activeConv.threadId || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gmail reply failed');
        extId = data.id || '';
        nextThreadId = data.threadId || nextThreadId;
      }

      const savedMsg = await addConversationMessage(user.uid, activeConv.id, {
        direction: 'OUTBOUND',
        channel: activeConv.channel,
        senderIdentifier: senderAcc.identifier,
        subject: '',
        body: replyText.trim(),
        externalMessageId: extId,
      });

      await upsertConversation(
        user.uid,
        activeConv.id,
        {
          ...activeConv,
          threadId: nextThreadId,
          lastMessagePreview: replyText.trim().slice(0, 140),
          unreadCount: 0,
        },
        true
      );

      setMessages((prev) => [...prev, savedMsg]);
      setReplyText('');
      notify('Reply sent', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to send reply', 'error');
    } finally {
      setSending(false);
    }
  };

  const matchedLead = activeConv?.leadId
    ? leads.find((l) => l.id === activeConv.leadId)
    : undefined;

  return (
    <div className="space-y-4">
      {/* Top Toggle Bar: WhatsApp Inbox vs Gmail Inbox */}
      <div className="bg-white rounded-[22px] border border-black/[0.06] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl">
          <button
            onClick={() => {
              setChannelTab('WHATSAPP');
              setSelectedConvId(null);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
              channelTab === 'WHATSAPP' ? 'bg-[#18181B] text-white' : 'text-zinc-600'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            WhatsApp Chats ({conversations.filter((c) => c.channel === 'WHATSAPP').length})
          </button>
          <button
            onClick={() => {
              setChannelTab('GMAIL');
              setSelectedConvId(null);
            }}
            className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 cursor-pointer ${
              channelTab === 'GMAIL' ? 'bg-[#5B5CE6] text-white' : 'text-zinc-600'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Gmail Threads ({conversations.filter((c) => c.channel === 'GMAIL').length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          {(['ALL', 'UNREAD', 'REPLIED', 'INTERESTED'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setStatusFilter(f)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                statusFilter === f
                  ? 'bg-[#18181B] text-white'
                  : 'bg-[#F5F5F7] text-zinc-600 hover:text-[#18181B]'
              }`}
            >
              {f === 'ALL' ? 'All' : f === 'UNREAD' ? 'Unread' : f === 'REPLIED' ? 'Replied' : 'Interested'}
            </button>
          ))}

          {channelTab === 'GMAIL' && (
            <button
              onClick={() => void handleSyncGmail()}
              disabled={syncingGmail}
              className="px-3.5 py-1.5 rounded-xl border border-black/10 text-xs font-semibold text-[#5B5CE6] hover:bg-[#5B5CE6]/5 cursor-pointer flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingGmail ? 'animate-spin' : ''}`} />
              Sync Gmail
            </button>
          )}
        </div>
      </div>

      {/* 3-Column Split Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[620px]">
        {/* Left: Thread List */}
        <div className="lg:col-span-3 bg-white rounded-[22px] border border-black/[0.06] p-3 overflow-y-auto max-h-[680px]">
          {filteredConversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-400">
              No {channelTab === 'WHATSAPP' ? 'WhatsApp chats' : 'Gmail threads'} yet.
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredConversations.map((conv) => {
                const isSelected = activeConv?.id === conv.id;
                return (
                  <button
                    key={conv.id}
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full text-left p-3 rounded-2xl transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#18181B] text-white' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">{conv.leadName}</span>
                      {conv.unreadCount > 0 && (
                        <span className="w-2 h-2 rounded-full bg-[#5B5CE6] shrink-0" />
                      )}
                    </div>
                    <p className={`text-[11px] truncate mt-0.5 ${isSelected ? 'text-zinc-300' : 'text-zinc-500'}`}>
                      {conv.lastMessagePreview}
                    </p>
                    <p className={`text-[10px] mt-1 truncate ${isSelected ? 'text-zinc-400' : 'text-zinc-400'}`}>
                      via {conv.senderIdentifier} · {conv.pipelineState.replace('_', ' ')}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Center: Message Thread + AI Suggested Replies + Composer */}
        <div className="lg:col-span-6 bg-white rounded-[22px] border border-black/[0.06] flex flex-col justify-between overflow-hidden max-h-[680px]">
          {!activeConv ? (
            <div className="flex-1 flex items-center justify-center p-10 text-xs text-zinc-400">
              Select a conversation to view messages and reply.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-black/5 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#18181B]">{activeConv.leadName}</h3>
                  <p className="text-[11px] text-zinc-500 font-mono-tabular">
                    {activeConv.recipientIdentifier} · via {activeConv.senderIdentifier}
                  </p>
                </div>
                <button
                  onClick={() => void handleGenerateAiReplies()}
                  disabled={loadingAi}
                  className="px-3 py-1.5 rounded-xl bg-[#5B5CE6]/10 text-[#5B5CE6] text-xs font-semibold hover:bg-[#5B5CE6]/20 cursor-pointer flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {loadingAi ? 'Thinking...' : 'AI Suggest Replies'}
                </button>
              </div>

              <div className="flex-1 p-5 space-y-3 overflow-y-auto bg-[#F8F9FB]">
                {loadingMessages ? (
                  <p className="text-xs text-zinc-400">Loading thread...</p>
                ) : messages.length === 0 ? (
                  <p className="text-xs text-zinc-400">No messages recorded in this thread yet.</p>
                ) : (
                  messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${m.direction === 'OUTBOUND' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[80%] rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                          m.direction === 'OUTBOUND'
                            ? activeConv.channel === 'WHATSAPP'
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#5B5CE6] text-white'
                            : 'bg-white border border-black/10 text-[#18181B]'
                        }`}
                      >
                        {m.subject && (
                          <p className="font-bold mb-1 text-[11px] opacity-90">{m.subject}</p>
                        )}
                        <p className="whitespace-pre-line">{m.body}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* AI Suggested Replies */}
              {aiSuggestions.length > 0 && (
                <div className="px-4 py-2.5 border-t border-black/5 bg-white flex flex-wrap gap-2">
                  {aiSuggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      onClick={() => setReplyText(sug.text)}
                      className="px-3 py-1.5 rounded-xl bg-[#F5F5F7] hover:bg-[#5B5CE6]/10 hover:text-[#5B5CE6] text-[11px] font-medium text-[#18181B] cursor-pointer text-left"
                    >
                      {sug.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Composer */}
              <div className="p-4 border-t border-black/5 bg-white flex items-end gap-2.5">
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply via ${activeConv.senderIdentifier}...`}
                  className="flex-1 p-3 rounded-xl bg-[#F5F5F7] text-xs outline-none focus:bg-white focus:ring-2 focus:ring-[#5B5CE6]/30 resize-none"
                />
                <button
                  onClick={() => void handleSendReply()}
                  disabled={sending || !replyText.trim()}
                  className="px-4 py-3 rounded-xl bg-[#18181B] text-white text-xs font-semibold hover:bg-zinc-800 disabled:opacity-40 cursor-pointer flex items-center gap-1.5 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending ? 'Sending...' : 'Send'}
                </button>
              </div>
            </>
          )}
        </div>

        {/* Right: Lead Context Card */}
        <div className="lg:col-span-3 bg-white rounded-[22px] border border-black/[0.06] p-5 space-y-5">
          {!activeConv ? (
            <p className="text-xs text-zinc-400">Lead profile details appear here.</p>
          ) : (
            <>
              <div>
                <h4 className="text-sm font-bold text-[#18181B]">{activeConv.leadName}</h4>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {activeConv.leadCategory} · {[activeConv.leadCity, activeConv.leadState].filter(Boolean).join(', ') || 'Local'}
                </p>
              </div>

              {(activeConv.leadRating > 0 || activeConv.leadReviews > 0) && (
                <div className="p-3 rounded-xl bg-[#F8F9FB] flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1 font-semibold">
                    <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                    {activeConv.leadRating.toFixed(1)}
                  </span>
                  <span className="text-zinc-500 tabular-nums">{activeConv.leadReviews} reviews</span>
                </div>
              )}

              {activeConv.leadHighlight && (
                <p className="text-xs text-zinc-600 italic bg-[#F8F9FB] p-3 rounded-xl">
                  "{activeConv.leadHighlight}"
                </p>
              )}

              {activeConv.leadTags.length > 0 && (
                <div className="text-xs text-zinc-500">
                  <p className="font-semibold text-[#18181B] mb-1">Tags</p>
                  <p>{activeConv.leadTags.join(' · ')}</p>
                </div>
              )}

              <div className="pt-3 border-t border-black/5 space-y-2">
                <p className="text-xs font-semibold text-[#18181B]">Lead State</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['FOLLOW_UP', 'REPLIED', 'INTERESTED'] as PipelineState[]).map((st) => (
                    <button
                      key={st}
                      disabled={!matchedLead}
                      onClick={() => matchedLead && void changeLeadState(matchedLead.id, st)}
                      className={`py-2 rounded-xl text-[11px] font-semibold cursor-pointer disabled:opacity-40 ${
                        activeConv.pipelineState === st
                          ? 'bg-[#18181B] text-white'
                          : 'bg-[#F5F5F7] text-zinc-600 hover:text-[#18181B]'
                      }`}
                    >
                      {st === 'FOLLOW_UP' ? 'Follow Up' : st === 'REPLIED' ? 'Replied' : 'Interested'}
                    </button>
                  ))}
                </div>
                {matchedLead && (
                  <button
                    onClick={() => void changeLeadState(matchedLead.id, 'WON')}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Promote to Client
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
