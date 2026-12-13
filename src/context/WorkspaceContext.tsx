import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  auth,
  onAuthStateChanged,
  signInWorkspaceWithGoogle,
  signOutWorkspace,
  testFirestoreConnection,
  getGmailTokenForEmail,
  connectAdditionalGmailAccount,
} from '../lib/firebase.ts';
import {
  ensureUserAndSettings,
  updateWorkspaceSettings,
  listLeadLists,
  fetchAllWorkspaceLeads,
  getListUpdatedMs,
  listSenderAccounts,
  createSenderAccount,
  updateSenderAccount,
  deleteSenderAccount,
  listCampaigns,
  createCampaign,
  updateCampaign,
  listPipelines,
  createPipeline,
  updatePipeline,
  deletePipeline,
  listOutreachLogs,
  createOutreachLog,
  listConversations,
  upsertConversation,
  addConversationMessage,
  updateLeadFields,
  makeId,
} from '../lib/firestore.ts';
import { deleteCachedList, saveCachedList } from '../lib/leadCache.ts';
import { renderTemplateForLead } from '../utils/spintax.ts';
import type {
  Campaign,
  ChannelType,
  Conversation,
  Lead,
  LeadList,
  OutreachLog,
  Pipeline,
  PipelineState,
  SenderAccount,
  WorkspaceSettings,
} from '../types/index.ts';

export interface WhatsAppLiveSession {
  sessionId: string;
  status: 'INITIALIZING' | 'QR_REQUIRED' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  qrDataUrl: string | null;
  phoneNumber: string | null;
  pushName: string | null;
  errorMessage: string | null;
  updatedAt: string;
}

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface WorkspaceContextValue {
  user: User | null;
  authReady: boolean;
  loadingData: boolean;
  leadsSyncing: boolean;
  settings: WorkspaceSettings | null;
  leadLists: LeadList[];
  leads: Lead[];
  senderAccounts: SenderAccount[];
  campaigns: Campaign[];
  pipelines: Pipeline[];
  outreachLogs: OutreachLog[];
  conversations: Conversation[];
  waSessions: Record<string, WhatsAppLiveSession>;
  wsConnected: boolean;
  whatsappSupported: boolean;
  toasts: ToastMessage[];
  notify: (text: string, type?: 'success' | 'error' | 'info') => void;
  dismissToast: (id: string) => void;
  handleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  saveSettings: (patch: Partial<WorkspaceSettings>) => Promise<void>;
  connectGmailSender: (loginHint?: string) => Promise<SenderAccount | null>;
  removeSenderAccount: (accountId: string) => Promise<void>;
  toggleSenderActive: (accountId: string, isActive: boolean) => Promise<void>;
  updateSenderDailyLimit: (accountId: string, dailyLimit: number) => Promise<void>;
  startWhatsAppQrSession: (existingAccountId?: string) => Promise<{ sessionId: string; accountId: string }>;
  disconnectWhatsAppSession: (accountId: string, sessionId: string) => Promise<void>;
  changeLeadState: (leadId: string, nextState: PipelineState, dealValue?: number) => Promise<void>;
  updateLeadTagsAndNotes: (leadId: string, patch: { tags?: string[]; notes?: string; doNotContact?: boolean; dealValue?: number }) => Promise<void>;
  sendDirectMessage: (params: {
    lead: Lead;
    channel: ChannelType;
    account: SenderAccount;
    subject?: string;
    body: string;
    campaignId?: string;
    pipelineId?: string;
    threadId?: string;
    skipExclusionCheck?: boolean;
  }) => Promise<{ ok: boolean; skipped?: boolean; error?: string; conversationId?: string }>;
  launchLiveCampaign: (input: {
    name: string;
    channel: ChannelType;
    targetListId: string;
    targetTag: string;
    selectedAccountIds: string[];
    subjectTemplate: string;
    bodyTemplate: string;
    followUpTemplate: string;
    emailsPerHour: number;
    delayMinSec: number;
    delayMaxSec: number;
    eligibleLeads: Lead[];
    excludedCount: number;
  }) => Promise<Campaign>;
  toggleCampaignStatus: (campaign: Campaign) => Promise<void>;
  stopCampaign: (campaign: Campaign) => Promise<void>;
  savePipeline: (pipeline: Omit<Pipeline, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<Pipeline>;
  removePipeline: (pipelineId: string) => Promise<void>;
  syncGmailInboxForAccount: (account: SenderAccount) => Promise<number>;
  registerImportedList: (list: LeadList, importedLeads: Lead[], chunkMap?: Record<string, string>) => void;
  removeLeadListFromState: (listId: string) => void;
  removeLeadsFromState: (listId: string, leadIds: string[], nextEligibleCount: number) => void;
  contactedIdentifiersSet: Set<string>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [leadsSyncing, setLeadsSyncing] = useState(false);

  const [settings, setSettings] = useState<WorkspaceSettings | null>(null);
  const [leadLists, setLeadLists] = useState<LeadList[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [senderAccounts, setSenderAccounts] = useState<SenderAccount[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [outreachLogs, setOutreachLogs] = useState<OutreachLog[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);

  const [waSessions, setWaSessions] = useState<Record<string, WhatsAppLiveSession>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [whatsappSupported, setWhatsappSupported] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const leadsRef = useRef<Lead[]>([]);
  leadsRef.current = leads;
  const leadListsRef = useRef<LeadList[]>([]);
  leadListsRef.current = leadLists;
  const senderAccountsRef = useRef<SenderAccount[]>([]);
  senderAccountsRef.current = senderAccounts;
  const conversationsRef = useRef<Conversation[]>([]);
  conversationsRef.current = conversations;

  const rotationIndexRef = useRef<Record<ChannelType, number>>({ WHATSAPP: 0, GMAIL: 0 });
  const activeCampaignWorkersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const notify = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const contactedIdentifiersSet = useMemo(() => {
    const set = new Set<string>();
    for (const log of outreachLogs) {
      if (log.status !== 'SKIPPED_EXCLUDED' && log.recipientIdentifier) {
        set.add(log.recipientIdentifier.toLowerCase());
      }
    }
    return set;
  }, [outreachLogs]);

  const syncCacheForList = useCallback((uid: string, listId: string, updatedAllLeads: Lead[], explicitList?: LeadList) => {
    const listObj = explicitList || leadListsRef.current.find((l) => l.id === listId);
    if (!listObj) return;
    const listLeads = updatedAllLeads.filter((l) => l.listId === listId);
    if (listLeads.length === listObj.eligibleCount || listObj.eligibleCount === 0) {
      void saveCachedList({
        uid,
        listId,
        eligibleCount: listObj.eligibleCount,
        updatedAtMs: Math.max(getListUpdatedMs(listObj), Date.now()),
        leads: listLeads,
      });
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    setLoadingData(true);
    try {
      const uid = currentUser.uid;
      const [wsSettings, lists, accts, camps, pipes, logs, convs] = await Promise.all([
        ensureUserAndSettings({
          uid,
          email: currentUser.email || '',
          displayName: currentUser.displayName || '',
          photoURL: currentUser.photoURL || '',
        }),
        listLeadLists(uid),
        listSenderAccounts(uid),
        listCampaigns(uid),
        listPipelines(uid),
        listOutreachLogs(uid, 5000),
        listConversations(uid),
      ]);
      setSettings(wsSettings);
      setLeadLists(lists);
      setSenderAccounts(accts);
      setCampaigns(camps);
      setPipelines(pipes);
      setOutreachLogs(logs);
      setConversations(convs);
      setLoadingData(false);

      setLeadsSyncing(true);
      try {
        const res = await fetchAllWorkspaceLeads({
          uid,
          lists,
          onProgress: (leadsSoFar) => {
            setLeads(leadsSoFar);
          },
        });
        setLeads(res.leads);
        if (res.quotaHit) {
          notify('Firestore daily read quota reached while syncing older lists; showing cached/loaded leads.', 'info');
        }
      } finally {
        setLeadsSyncing(false);
      }
    } catch (err) {
      setLoadingData(false);
      setLeadsSyncing(false);
      notify(err instanceof Error ? err.message : 'Failed to load workspace data', 'error');
    }
  }, [notify]);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    void refreshWorkspace();
  }, [authReady, user, refreshWorkspace]);

  // Live WebSocket connection for WhatsApp QR codes, session status, and inbound messages
  useEffect(() => {
    const externalWsBase = ((import.meta.env.VITE_WHATSAPP_WS_URL as string | undefined) || '')
      .trim()
      .replace(/\/+$/, '');
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closedByUnmount = false;

    const resolveWsUrl = () => {
      if (externalWsBase) {
        const normalized = externalWsBase.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
        return normalized.endsWith('/ws/whatsapp') ? normalized : `${normalized}/ws/whatsapp`;
      }
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${protocol}//${window.location.host}/ws/whatsapp`;
    };

    const connect = () => {
      if (closedByUnmount) return;
      ws = new WebSocket(resolveWsUrl());
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUnmount) {
          reconnectTimer = setTimeout(connect, 3000);
        }
      };
      ws.onmessage = async (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'session_update' && payload.session) {
            const snap = payload.session as WhatsAppLiveSession;
            setWaSessions((prev) => ({ ...prev, [snap.sessionId]: snap }));

            // Sync connected WhatsApp status into Firestore senderAccounts
            const currentUser = auth.currentUser;
            if (currentUser && snap.status === 'CONNECTED' && snap.phoneNumber) {
              setSenderAccounts((prev) => {
                const match = prev.find((a) => a.sessionId === snap.sessionId);
                if (match && (match.status !== 'CONNECTED' || match.identifier !== snap.phoneNumber)) {
                  void updateSenderAccount(match.id, {
                    status: 'CONNECTED',
                    identifier: snap.phoneNumber || match.identifier,
                    displayName: snap.pushName || match.displayName,
                  });
                  return prev.map((a) =>
                    a.id === match.id
                      ? {
                          ...a,
                          status: 'CONNECTED',
                          identifier: snap.phoneNumber || a.identifier,
                          displayName: snap.pushName || a.displayName,
                        }
                      : a
                  );
                }
                return prev;
              });
            }
          } else if (payload.type === 'inbound_message' && payload.inbound) {
            const currentUser = auth.currentUser;
            if (!currentUser) return;
            const inbound = payload.inbound as {
              sessionId: string;
              fromPhoneE164: string;
              pushName: string;
              body: string;
              externalMessageId: string;
              timestamp: string;
            };

            // Match lead & sender account
            const matchedAccount = senderAccountsRef.current.find((a) => a.sessionId === inbound.sessionId);
            const matchedLead = leadsRef.current.find((l) => l.phoneE164 === inbound.fromPhoneE164);

            // Optional Gemini reply classification
            let nextState: PipelineState = 'REPLIED';
            try {
              const clsRes = await fetch('/api/ai/classify-reply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  messageBody: inbound.body,
                  businessName: matchedLead?.businessName || inbound.pushName,
                }),
              });
              if (clsRes.ok) {
                const cls = await clsRes.json();
                if (cls.recommendedState === 'INTERESTED') {
                  nextState = 'INTERESTED';
                }
              }
            } catch {
              // Default to REPLIED if AI classification unavailable
            }

            if (matchedLead) {
              await updateLeadFields(matchedLead.id, { pipelineState: nextState });
              setLeads((prev) => {
                const next = prev.map((l) => (l.id === matchedLead.id ? { ...l, pipelineState: nextState } : l));
                syncCacheForList(currentUser.uid, matchedLead.listId, next);
                return next;
              });
            }

            const existingConv = conversationsRef.current.find(
              (c) =>
                c.channel === 'WHATSAPP' &&
                c.recipientIdentifier.toLowerCase() === inbound.fromPhoneE164.toLowerCase()
            );
            const convId = existingConv?.id || makeId('conv');
            const convData: Omit<Conversation, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
              leadId: matchedLead?.id || '',
              leadName: matchedLead?.businessName || inbound.pushName || inbound.fromPhoneE164,
              leadCategory: matchedLead?.category || 'WhatsApp Contact',
              leadRating: matchedLead?.rating || 0,
              leadReviews: matchedLead?.reviewCount || 0,
              leadHighlight: matchedLead?.reviewHighlight || '',
              leadCity: matchedLead?.city || '',
              leadState: matchedLead?.state || '',
              leadTags: matchedLead?.tags || [],
              channel: 'WHATSAPP',
              senderAccountId: matchedAccount?.id || '',
              senderIdentifier: matchedAccount?.identifier || inbound.sessionId,
              recipientIdentifier: inbound.fromPhoneE164,
              threadId: '',
              lastMessagePreview: inbound.body.slice(0, 140),
              unreadCount: (existingConv?.unreadCount || 0) + 1,
              pipelineState: nextState,
            };

            const savedConv = await upsertConversation(currentUser.uid, convId, convData, Boolean(existingConv));
            await addConversationMessage(currentUser.uid, convId, {
              direction: 'INBOUND',
              channel: 'WHATSAPP',
              senderIdentifier: inbound.fromPhoneE164,
              subject: '',
              body: inbound.body,
              externalMessageId: inbound.externalMessageId,
            });

            setConversations((prev) => {
              const filtered = prev.filter((c) => c.id !== convId);
              return [savedConv, ...filtered];
            });
            notify(`New WhatsApp reply from ${convData.leadName}`, 'info');
          }
        } catch {
          // Ignore malformed ws event
        }
      };
    };

    const init = async () => {
      if (!externalWsBase) {
        try {
          const res = await fetch('/api/health');
          if (res.ok) {
            const data = (await res.json()) as { whatsappSupported?: boolean };
            if (data.whatsappSupported === false) {
              setWhatsappSupported(false);
              setWsConnected(false);
              return;
            }
          }
        } catch {
          // Proceed to try local WebSocket if /api/health check failed transiently
        }
      }
      if (!closedByUnmount) {
        setWhatsappSupported(true);
        connect();
      }
    };

    void init();
    return () => {
      closedByUnmount = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [notify, syncCacheForList]);

  const handleSignIn = useCallback(async () => {
    try {
      const { user: signedInUser, gmailAccessToken } = await signInWorkspaceWithGoogle();
      notify(`Signed in as ${signedInUser.email}`, 'success');

      // Persist primary Gmail account in senderAccounts if not already added
      if (signedInUser.email && gmailAccessToken) {
        const existing = await listSenderAccounts(signedInUser.uid);
        const already = existing.find(
          (a) => a.channel === 'GMAIL' && a.identifier.toLowerCase() === signedInUser.email!.toLowerCase()
        );
        if (!already) {
          await createSenderAccount(signedInUser.uid, {
            channel: 'GMAIL',
            identifier: signedInUser.email,
            displayName: signedInUser.displayName || signedInUser.email.split('@')[0] || 'Primary Gmail',
            photoUrl: signedInUser.photoURL || '',
            status: 'CONNECTED',
            dailyLimit: 50,
            sentToday: 0,
            warmupEnabled: true,
            warmupDay: 1,
            isActive: true,
            sessionId: '',
            lastSentAt: '',
          });
        }
      }
      await refreshWorkspace();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google sign-in failed', 'error');
    }
  }, [notify, refreshWorkspace]);

  const handleSignOut = useCallback(async () => {
    for (const timer of activeCampaignWorkersRef.current.values()) {
      clearTimeout(timer);
    }
    activeCampaignWorkersRef.current.clear();
    await signOutWorkspace();
    setSettings(null);
    setLeadLists([]);
    setLeads([]);
    setSenderAccounts([]);
    setCampaigns([]);
    setPipelines([]);
    setOutreachLogs([]);
    setConversations([]);
  }, []);

  const saveSettings = useCallback(
    async (patch: Partial<WorkspaceSettings>) => {
      if (!user || !settings) return;
      await updateWorkspaceSettings(user.uid, patch);
      setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
      notify('Settings saved', 'success');
    },
    [notify, settings, user]
  );

  const connectGmailSender = useCallback(
    async (loginHint?: string): Promise<SenderAccount | null> => {
      if (!user) return null;
      try {
        const res = await connectAdditionalGmailAccount(loginHint);
        const existing = senderAccounts.find(
          (a) => a.channel === 'GMAIL' && a.identifier.toLowerCase() === res.email.toLowerCase()
        );
        if (existing) {
          await updateSenderAccount(existing.id, {
            status: 'CONNECTED',
            displayName: res.displayName,
            photoUrl: res.photoUrl,
          });
          const updated = { ...existing, status: 'CONNECTED' as const, displayName: res.displayName, photoUrl: res.photoUrl };
          setSenderAccounts((prev) => prev.map((a) => (a.id === existing.id ? updated : a)));
          notify(`Authorized Gmail session for ${res.email}`, 'success');
          return updated;
        }
        const created = await createSenderAccount(user.uid, {
          channel: 'GMAIL',
          identifier: res.email,
          displayName: res.displayName,
          photoUrl: res.photoUrl,
          status: 'CONNECTED',
          dailyLimit: settings?.gmailDailyCap || 50,
          sentToday: 0,
          warmupEnabled: true,
          warmupDay: 1,
          isActive: true,
          sessionId: '',
          lastSentAt: '',
        });
        setSenderAccounts((prev) => [created, ...prev]);
        notify(`Connected & saved ${res.email} to rotation pool`, 'success');
        return created;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to connect Gmail account', 'error');
        return null;
      }
    },
    [notify, senderAccounts, settings?.gmailDailyCap, user]
  );

  const removeSenderAccount = useCallback(
    async (accountId: string) => {
      const target = senderAccounts.find((a) => a.id === accountId);
      if (target?.channel === 'WHATSAPP' && target.sessionId) {
        await fetch(`/api/whatsapp/sessions/${target.sessionId}/logout`, { method: 'POST' }).catch(() => undefined);
      }
      await deleteSenderAccount(accountId);
      setSenderAccounts((prev) => prev.filter((a) => a.id !== accountId));
      notify('Sender account removed', 'info');
    },
    [notify, senderAccounts]
  );

  const toggleSenderActive = useCallback(async (accountId: string, isActive: boolean) => {
    await updateSenderAccount(accountId, { isActive });
    setSenderAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, isActive } : a)));
  }, []);

  const updateSenderDailyLimit = useCallback(async (accountId: string, dailyLimit: number) => {
    await updateSenderAccount(accountId, { dailyLimit });
    setSenderAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, dailyLimit } : a)));
  }, []);

  const startWhatsAppQrSession = useCallback(
    async (existingAccountId?: string) => {
      if (!user) throw new Error('Sign in required');
      const existing = existingAccountId ? senderAccounts.find((a) => a.id === existingAccountId) : undefined;
      const sessionId = existing?.sessionId || `wa_${Date.now()}`;

      let accountId = existing?.id || '';
      if (!existing) {
        const created = await createSenderAccount(user.uid, {
          channel: 'WHATSAPP',
          identifier: 'Pending QR Scan',
          displayName: `WhatsApp Device`,
          photoUrl: '',
          status: 'QR_REQUIRED',
          dailyLimit: settings?.waDailyCap || 45,
          sentToday: 0,
          warmupEnabled: true,
          warmupDay: 1,
          isActive: true,
          sessionId,
          lastSentAt: '',
        });
        accountId = created.id;
        setSenderAccounts((prev) => [created, ...prev]);
      } else {
        await updateSenderAccount(existing.id, { status: 'QR_REQUIRED' });
        setSenderAccounts((prev) =>
          prev.map((a) => (a.id === existing.id ? { ...a, status: 'QR_REQUIRED' } : a))
        );
      }

      const res = await fetch('/api/whatsapp/sessions/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to start WhatsApp session');
      }
      if (data.session) {
        setWaSessions((prev) => ({ ...prev, [sessionId]: data.session }));
      }
      return { sessionId, accountId };
    },
    [senderAccounts, settings?.waDailyCap, user]
  );

  const disconnectWhatsAppSession = useCallback(
    async (accountId: string, sessionId: string) => {
      await fetch(`/api/whatsapp/sessions/${sessionId}/logout`, { method: 'POST' }).catch(() => undefined);
      await updateSenderAccount(accountId, { status: 'DISCONNECTED' });
      setSenderAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, status: 'DISCONNECTED' } : a))
      );
      notify('WhatsApp device disconnected', 'info');
    },
    [notify]
  );

  const changeLeadState = useCallback(
    async (leadId: string, nextState: PipelineState, dealValue?: number) => {
      const patch: Partial<Pick<Lead, 'pipelineState' | 'dealValue'>> = { pipelineState: nextState };
      if (typeof dealValue === 'number') patch.dealValue = dealValue;
      await updateLeadFields(leadId, patch);
      const target = leadsRef.current.find((l) => l.id === leadId);
      setLeads((prev) => {
        const next = prev.map((l) => (l.id === leadId ? { ...l, ...patch } : l));
        if (target && user) syncCacheForList(user.uid, target.listId, next);
        return next;
      });
      // Sync conversation pipelineState if a thread exists
      const conv = conversations.find((c) => c.leadId === leadId);
      if (conv && user) {
        await upsertConversation(
          user.uid,
          conv.id,
          { ...conv, pipelineState: nextState },
          true
        );
        setConversations((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, pipelineState: nextState } : c))
        );
      }
    },
    [conversations, syncCacheForList, user]
  );

  const updateLeadTagsAndNotes = useCallback(
    async (
      leadId: string,
      patch: { tags?: string[]; notes?: string; doNotContact?: boolean; dealValue?: number }
    ) => {
      await updateLeadFields(leadId, patch);
      const target = leadsRef.current.find((l) => l.id === leadId);
      setLeads((prev) => {
        const next = prev.map((l) => (l.id === leadId ? { ...l, ...patch } : l));
        if (target && user) syncCacheForList(user.uid, target.listId, next);
        return next;
      });
    },
    [syncCacheForList, user]
  );

  const sendDirectMessage = useCallback(
    async (params: {
      lead: Lead;
      channel: ChannelType;
      account: SenderAccount;
      subject?: string;
      body: string;
      campaignId?: string;
      pipelineId?: string;
      threadId?: string;
      skipExclusionCheck?: boolean;
    }) => {
      if (!user) return { ok: false, error: 'Not signed in' };
      const { lead, channel, account, subject = '', body, campaignId = '', pipelineId = '', threadId = '' } = params;
      const recipientIdentifier = channel === 'WHATSAPP' ? lead.phoneE164 : lead.emailPrimary;
      if (!recipientIdentifier) {
        return { ok: false, error: `Lead has no ${channel === 'WHATSAPP' ? 'phone number' : 'email address'}.` };
      }

      if (!params.skipExclusionCheck && (lead.doNotContact || contactedIdentifiersSet.has(recipientIdentifier.toLowerCase()))) {
        await createOutreachLog(user.uid, {
          leadId: lead.id,
          leadName: lead.businessName,
          campaignId,
          pipelineId,
          senderAccountId: account.id,
          senderIdentifier: account.identifier,
          channel,
          recipientIdentifier,
          subject,
          messageBody: body,
          status: 'SKIPPED_EXCLUDED',
          externalMessageId: '',
          threadId,
        });
        return { ok: false, skipped: true, error: 'Skipped: Previously contacted or Do-Not-Contact' };
      }

      let externalMessageId = '';
      let resolvedThreadId = threadId;

      if (channel === 'WHATSAPP') {
        const res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: account.sessionId,
            toPhoneE164: recipientIdentifier,
            text: body,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data.error || 'WhatsApp send failed' };
        }
        externalMessageId = data.messageId || '';
      } else {
        const token = getGmailTokenForEmail(account.identifier);
        if (!token) {
          return {
            ok: false,
            error: `Gmail token expired or not authorized in this browser tab for ${account.identifier}. Re-authorize in Accounts.`,
          };
        }
        const res = await fetch('/api/gmail/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fromEmail: account.identifier,
            toEmail: recipientIdentifier,
            subject: subject || `Quick note for ${lead.businessName}`,
            body,
            threadId: threadId || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data.error || 'Gmail send failed' };
        }
        externalMessageId = data.id || '';
        resolvedThreadId = data.threadId || resolvedThreadId;
      }

      // Record permanent OutreachLog
      const log = await createOutreachLog(user.uid, {
        leadId: lead.id,
        leadName: lead.businessName,
        campaignId,
        pipelineId,
        senderAccountId: account.id,
        senderIdentifier: account.identifier,
        channel,
        recipientIdentifier,
        subject,
        messageBody: body,
        status: 'SENT',
        externalMessageId,
        threadId: resolvedThreadId,
      });
      setOutreachLogs((prev) => [log, ...prev]);

      // Update sender quota & sticky-sender + state on lead
      const nowIso = new Date().toISOString();
      await updateSenderAccount(account.id, {
        sentToday: account.sentToday + 1,
        lastSentAt: nowIso,
      });
      setSenderAccounts((prev) =>
        prev.map((a) => (a.id === account.id ? { ...a, sentToday: a.sentToday + 1, lastSentAt: nowIso } : a))
      );

      const nextLeadState: PipelineState =
        lead.pipelineState === 'NEW_LEAD' ? 'FOLLOW_UP' : lead.pipelineState;
      const stickyPatch =
        channel === 'WHATSAPP'
          ? { stickyWhatsappAccountId: account.id, pipelineState: nextLeadState, previouslyContacted: true }
          : { stickyGmailAccountId: account.id, pipelineState: nextLeadState, previouslyContacted: true };

      await updateLeadFields(lead.id, stickyPatch);
      setLeads((prev) => {
        const next = prev.map((l) => (l.id === lead.id ? { ...l, ...stickyPatch } : l));
        syncCacheForList(user.uid, lead.listId, next);
        return next;
      });

      // Sync conversation thread in Inbox
      const existingConv = conversations.find(
        (c) =>
          c.channel === channel &&
          c.recipientIdentifier.toLowerCase() === recipientIdentifier.toLowerCase()
      );
      const convId = existingConv?.id || makeId('conv');
      const savedConv = await upsertConversation(
        user.uid,
        convId,
        {
          leadId: lead.id,
          leadName: lead.businessName,
          leadCategory: lead.category,
          leadRating: lead.rating,
          leadReviews: lead.reviewCount,
          leadHighlight: lead.reviewHighlight,
          leadCity: lead.city,
          leadState: lead.state,
          leadTags: lead.tags,
          channel,
          senderAccountId: account.id,
          senderIdentifier: account.identifier,
          recipientIdentifier,
          threadId: resolvedThreadId,
          lastMessagePreview: body.slice(0, 140),
          unreadCount: existingConv?.unreadCount || 0,
          pipelineState: nextLeadState,
        },
        Boolean(existingConv)
      );
      await addConversationMessage(user.uid, convId, {
        direction: 'OUTBOUND',
        channel,
        senderIdentifier: account.identifier,
        subject,
        body,
        externalMessageId,
      });

      setConversations((prev) => [savedConv, ...prev.filter((c) => c.id !== convId)]);
      return { ok: true, conversationId: convId };
    },
    [contactedIdentifiersSet, conversations, user]
  );

  const pickRotatedAccount = useCallback(
    (channel: ChannelType, selectedIds: string[], lead: Lead): SenderAccount | null => {
      const pool = senderAccounts.filter(
        (a) =>
          a.channel === channel &&
          a.isActive &&
          a.sentToday < a.dailyLimit &&
          (selectedIds.length === 0 || selectedIds.includes(a.id))
      );
      if (pool.length === 0) return null;

      if (settings?.stickySenderEnabled) {
        const stickyId = channel === 'WHATSAPP' ? lead.stickyWhatsappAccountId : lead.stickyGmailAccountId;
        const sticky = pool.find((a) => a.id === stickyId);
        if (sticky) return sticky;
      }

      if (settings?.rotationStrategy === 'LEAST_USED') {
        return [...pool].sort((a, b) => a.sentToday - b.sentToday)[0] ?? null;
      }

      const idx = rotationIndexRef.current[channel] % pool.length;
      rotationIndexRef.current[channel] += 1;
      return pool[idx] ?? null;
    },
    [senderAccounts, settings?.rotationStrategy, settings?.stickySenderEnabled]
  );

  const launchLiveCampaign: WorkspaceContextValue['launchLiveCampaign'] = useCallback(
    async (input) => {
      if (!user) throw new Error('Sign in required');
      const created = await createCampaign(user.uid, {
        name: input.name,
        channel: input.channel,
        status: 'LIVE',
        targetListId: input.targetListId,
        targetTag: input.targetTag,
        selectedAccountIds: input.selectedAccountIds,
        subjectTemplate: input.subjectTemplate,
        bodyTemplate: input.bodyTemplate,
        followUpTemplate: input.followUpTemplate,
        emailsPerHour: input.emailsPerHour,
        delayMinSec: input.delayMinSec,
        delayMaxSec: input.delayMaxSec,
        totalEligible: input.eligibleLeads.length,
        sentCount: 0,
        excludedCount: input.excludedCount,
        replyCount: 0,
        interestedCount: 0,
      });

      setCampaigns((prev) => [created, ...prev]);
      notify(`Campaign "${created.name}" launched live`, 'success');

      // Run campaign queue sequentially with configured delay
      const queue = [...input.eligibleLeads];
      let sentSoFar = 0;

      const processNext = async () => {
        if (queue.length === 0) {
          await updateCampaign(created.id, { status: 'COMPLETED', sentCount: sentSoFar });
          setCampaigns((prev) =>
            prev.map((c) => (c.id === created.id ? { ...c, status: 'COMPLETED', sentCount: sentSoFar } : c))
          );
          activeCampaignWorkersRef.current.delete(created.id);
          return;
        }

        const lead = queue.shift()!;
        const account = pickRotatedAccount(input.channel, input.selectedAccountIds, lead);
        if (account) {
          const subject = renderTemplateForLead(input.subjectTemplate, lead);
          const body = renderTemplateForLead(input.bodyTemplate, lead);
          const result = await sendDirectMessage({
            lead,
            channel: input.channel,
            account,
            subject,
            body,
            campaignId: created.id,
          });
          if (result.ok) {
            sentSoFar += 1;
            await updateCampaign(created.id, { sentCount: sentSoFar });
            setCampaigns((prev) =>
              prev.map((c) => (c.id === created.id ? { ...c, sentCount: sentSoFar } : c))
            );
          }
        }

        const minMs = Math.max(2, input.delayMinSec) * 1000;
        const maxMs = Math.max(minMs, input.delayMaxSec * 1000);
        const waitMs = Math.floor(minMs + Math.random() * (maxMs - minMs));
        const timer = setTimeout(() => {
          void processNext();
        }, waitMs);
        activeCampaignWorkersRef.current.set(created.id, timer);
      };

      if (queue.length > 0) {
        const firstTimer = setTimeout(() => {
          void processNext();
        }, 800);
        activeCampaignWorkersRef.current.set(created.id, firstTimer);
      }

      return created;
    },
    [notify, pickRotatedAccount, sendDirectMessage, user]
  );

  const toggleCampaignStatus = useCallback(async (campaign: Campaign) => {
    const nextStatus = campaign.status === 'LIVE' ? 'PAUSED' : 'LIVE';
    if (nextStatus === 'PAUSED') {
      const timer = activeCampaignWorkersRef.current.get(campaign.id);
      if (timer) {
        clearTimeout(timer);
        activeCampaignWorkersRef.current.delete(campaign.id);
      }
    }
    await updateCampaign(campaign.id, { status: nextStatus });
    setCampaigns((prev) =>
      prev.map((c) => (c.id === campaign.id ? { ...c, status: nextStatus } : c))
    );
  }, []);

  const stopCampaign = useCallback(async (campaign: Campaign) => {
    const timer = activeCampaignWorkersRef.current.get(campaign.id);
    if (timer) {
      clearTimeout(timer);
      activeCampaignWorkersRef.current.delete(campaign.id);
    }
    await updateCampaign(campaign.id, { status: 'STOPPED' });
    setCampaigns((prev) =>
      prev.map((c) => (c.id === campaign.id ? { ...c, status: 'STOPPED' } : c))
    );
  }, []);

  const savePipeline = useCallback(
    async (
      pipelineInput: Omit<Pipeline, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ): Promise<Pipeline> => {
      if (!user) throw new Error('Sign in required');
      if (existingId) {
        await updatePipeline(existingId, pipelineInput);
        const updated: Pipeline = {
          id: existingId,
          ownerId: user.uid,
          ...pipelineInput,
        };
        setPipelines((prev) => prev.map((p) => (p.id === existingId ? updated : p)));
        return updated;
      }
      const created = await createPipeline(user.uid, pipelineInput);
      setPipelines((prev) => [created, ...prev]);
      return created;
    },
    [user]
  );

  const removePipeline = useCallback(async (pipelineId: string) => {
    await deletePipeline(pipelineId);
    setPipelines((prev) => prev.filter((p) => p.id !== pipelineId));
  }, []);

  const syncGmailInboxForAccount = useCallback(
    async (account: SenderAccount): Promise<number> => {
      if (!user) return 0;
      const token = getGmailTokenForEmail(account.identifier);
      if (!token) {
        notify(`Re-authorize ${account.identifier} in Accounts to sync its live Gmail inbox.`, 'info');
        return 0;
      }
      const res = await fetch('/api/gmail/inbox?maxResults=15', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sync Gmail inbox');
      }
      const messages = (data.messages || []) as Array<{
        id: string;
        threadId: string;
        from: string;
        to: string;
        subject: string;
        date: string;
        body: string;
        isUnread: boolean;
      }>;

      let importedCount = 0;
      for (const gm of messages) {
        const emailMatch = gm.from.match(/<([^>]+)>/)?.[1] || gm.from;
        const senderClean = emailMatch.trim().toLowerCase();
        if (senderClean === account.identifier.toLowerCase()) continue;

        const matchedLead = leadsRef.current.find(
          (l) => l.emailPrimary.toLowerCase() === senderClean || l.emailSecondary.toLowerCase() === senderClean
        );
        const existingConv = conversations.find(
          (c) => c.channel === 'GMAIL' && (c.threadId === gm.threadId || c.recipientIdentifier.toLowerCase() === senderClean)
        );
        const convId = existingConv?.id || makeId('conv');
        const nextState: PipelineState = matchedLead?.pipelineState === 'INTERESTED' ? 'INTERESTED' : 'REPLIED';

        if (matchedLead && matchedLead.pipelineState !== 'INTERESTED' && matchedLead.pipelineState !== 'WON') {
          await updateLeadFields(matchedLead.id, { pipelineState: 'REPLIED' });
          setLeads((prev) => {
            const next = prev.map((l) => (l.id === matchedLead.id ? { ...l, pipelineState: 'REPLIED' as const } : l));
            syncCacheForList(user.uid, matchedLead.listId, next);
            return next;
          });
        }

        const conv = await upsertConversation(
          user.uid,
          convId,
          {
            leadId: matchedLead?.id || '',
            leadName: matchedLead?.businessName || gm.from.replace(/<[^>]+>/, '').trim() || senderClean,
            leadCategory: matchedLead?.category || 'Gmail Thread',
            leadRating: matchedLead?.rating || 0,
            leadReviews: matchedLead?.reviewCount || 0,
            leadHighlight: matchedLead?.reviewHighlight || '',
            leadCity: matchedLead?.city || '',
            leadState: matchedLead?.state || '',
            leadTags: matchedLead?.tags || [],
            channel: 'GMAIL',
            senderAccountId: account.id,
            senderIdentifier: account.identifier,
            recipientIdentifier: senderClean,
            threadId: gm.threadId,
            lastMessagePreview: gm.body.slice(0, 140),
            unreadCount: gm.isUnread ? 1 : 0,
            pipelineState: nextState,
          },
          Boolean(existingConv)
        );

        await addConversationMessage(user.uid, convId, {
          direction: 'INBOUND',
          channel: 'GMAIL',
          senderIdentifier: senderClean,
          subject: gm.subject,
          body: gm.body,
          externalMessageId: gm.id,
        });

        setConversations((prev) => [conv, ...prev.filter((c) => c.id !== convId)]);
        importedCount++;
      }

      return importedCount;
    },
    [conversations, notify, syncCacheForList, user]
  );

  const registerImportedList = useCallback(
    (list: LeadList, importedLeads: Lead[], chunkMap?: Record<string, string>) => {
      setLeadLists((prev) => [list, ...prev.filter((l) => l.id !== list.id)]);
      setLeads((prev) => [...importedLeads, ...prev.filter((l) => l.listId !== list.id)]);
      if (user) {
        void saveCachedList({
          uid: user.uid,
          listId: list.id,
          eligibleCount: list.eligibleCount,
          updatedAtMs: Date.now(),
          leads: importedLeads,
          chunkMap,
        });
      }
    },
    [user]
  );

  const removeLeadListFromState = useCallback(
    (listId: string) => {
      setLeadLists((prev) => prev.filter((l) => l.id !== listId));
      setLeads((prev) => prev.filter((l) => l.listId !== listId));
      if (user) {
        void deleteCachedList(user.uid, listId);
      }
    },
    [user]
  );

  const removeLeadsFromState = useCallback(
    (listId: string, leadIds: string[], nextEligibleCount: number) => {
      const idSet = new Set(leadIds);
      const updatedList = leadListsRef.current.find((l) => l.id === listId);
      const nextListObj = updatedList
        ? { ...updatedList, eligibleCount: Math.max(0, nextEligibleCount) }
        : undefined;
      setLeadLists((prev) =>
        prev.map((l) => (l.id === listId ? { ...l, eligibleCount: Math.max(0, nextEligibleCount) } : l))
      );
      setLeads((prev) => {
        const next = prev.filter((l) => !idSet.has(l.id));
        if (user && nextListObj) {
          syncCacheForList(user.uid, listId, next, nextListObj);
        }
        return next;
      });
    },
    [syncCacheForList, user]
  );

  const value: WorkspaceContextValue = {
    user,
    authReady,
    loadingData,
    leadsSyncing,
    settings,
    leadLists,
    leads,
    senderAccounts,
    campaigns,
    pipelines,
    outreachLogs,
    conversations,
    waSessions,
    wsConnected,
    whatsappSupported,
    toasts,
    notify,
    dismissToast,
    handleSignIn,
    handleSignOut,
    refreshWorkspace,
    saveSettings,
    connectGmailSender,
    removeSenderAccount,
    toggleSenderActive,
    updateSenderDailyLimit,
    startWhatsAppQrSession,
    disconnectWhatsAppSession,
    changeLeadState,
    updateLeadTagsAndNotes,
    sendDirectMessage,
    launchLiveCampaign,
    toggleCampaignStatus,
    stopCampaign,
    savePipeline,
    removePipeline,
    syncGmailInboxForAccount,
    registerImportedList,
    removeLeadListFromState,
    removeLeadsFromState,
    contactedIdentifiersSet,
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
