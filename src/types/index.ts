export type NavPage =
  | 'dashboard'
  | 'pipeline'
  | 'clients'
  | 'leads'
  | 'funnel'
  | 'accounts'
  | 'campaigns'
  | 'automations'
  | 'inbox'
  | 'settings';

export type PipelineState =
  | 'NEW_LEAD'
  | 'FOLLOW_UP'
  | 'REPLIED'
  | 'INTERESTED'
  | 'WON'
  | 'ARCHIVED';

export type ChannelType = 'WHATSAPP' | 'GMAIL';

export interface LeadList {
  id: string;
  ownerId: string;
  name: string;
  fileName: string;
  totalRows: number;
  eligibleCount: number;
  noWebsiteCount: number;
  openCount: number;
  closedCount: number;
  hasEmailCount: number;
  hasPhoneCount: number;
  excludedDuplicates: number;
  excludedPreviouslyContacted: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface Lead {
  id: string;
  ownerId: string;
  listId: string;
  googlePlaceId: string;
  businessName: string;
  keywordSource: string;
  category: string;
  businessStatus: string;
  yearsInBusiness: string;
  rating: number;
  reviewCount: number;
  reviewHighlight: string;
  serviceHighlights: string;
  phoneE164: string;
  emailPrimary: string;
  emailSecondary: string;
  websiteClean: string;
  completeAddress: string;
  city: string;
  state: string;
  country: string;
  googleMapsUrl: string;
  pipelineState: PipelineState;
  tags: string[];
  doNotContact: boolean;
  previouslyContacted: boolean;
  stickyWhatsappAccountId: string;
  stickyGmailAccountId: string;
  dealValue: number;
  notes: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface SenderAccount {
  id: string;
  ownerId: string;
  channel: ChannelType;
  identifier: string;
  displayName: string;
  photoUrl: string;
  status: 'CONNECTED' | 'QR_REQUIRED' | 'DISCONNECTED' | 'RATE_LIMITED';
  dailyLimit: number;
  sentToday: number;
  warmupEnabled: boolean;
  warmupDay: number;
  isActive: boolean;
  sessionId: string;
  lastSentAt: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface Campaign {
  id: string;
  ownerId: string;
  name: string;
  channel: ChannelType;
  status: 'LIVE' | 'PAUSED' | 'COMPLETED' | 'STOPPED';
  targetListId: string;
  targetTag: string;
  selectedAccountIds: string[];
  subjectTemplate: string;
  bodyTemplate: string;
  followUpTemplate: string;
  emailsPerHour: number;
  delayMinSec: number;
  delayMaxSec: number;
  totalEligible: number;
  sentCount: number;
  excludedCount: number;
  replyCount: number;
  interestedCount: number;
  createdAt?: any;
  updatedAt?: any;
}

export type PipelineNodeType =
  | 'trigger_leads'
  | 'guard_exclusion'
  | 'ai_personalizer'
  | 'router_split'
  | 'whatsapp_sender'
  | 'gmail_sender'
  | 'wait_followup'
  | 'crm_sync';

export interface PipelineNode {
  id: string;
  type: PipelineNodeType;
  title: string;
  subtitle: string;
  x: number;
  y: number;
  config: Record<string, string | number | boolean>;
}

export interface PipelineEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface Pipeline {
  id: string;
  ownerId: string;
  name: string;
  mode: 'MANUAL' | 'AI_AUTONOMOUS';
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  aiMissionPrompt: string;
  delayMinSec: number;
  delayMaxSec: number;
  excludeContacted: boolean;
  targetListId: string;
  targetTag: string;
  selectedAccountIds: string[];
  nodes: PipelineNode[];
  edges: PipelineEdge[];
  runsCount: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface OutreachLog {
  id: string;
  ownerId: string;
  leadId: string;
  leadName: string;
  campaignId: string;
  pipelineId: string;
  senderAccountId: string;
  senderIdentifier: string;
  channel: ChannelType;
  recipientIdentifier: string;
  subject: string;
  messageBody: string;
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'REPLIED' | 'FAILED' | 'SKIPPED_EXCLUDED';
  externalMessageId: string;
  threadId: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface Conversation {
  id: string;
  ownerId: string;
  leadId: string;
  leadName: string;
  leadCategory: string;
  leadRating: number;
  leadReviews: number;
  leadHighlight: string;
  leadCity: string;
  leadState: string;
  leadTags: string[];
  channel: ChannelType;
  senderAccountId: string;
  senderIdentifier: string;
  recipientIdentifier: string;
  threadId: string;
  lastMessagePreview: string;
  unreadCount: number;
  pipelineState: PipelineState;
  createdAt?: any;
  updatedAt?: any;
}

export interface ConversationMessage {
  id: string;
  ownerId: string;
  conversationId: string;
  direction: 'OUTBOUND' | 'INBOUND';
  channel: ChannelType;
  senderIdentifier: string;
  subject: string;
  body: string;
  externalMessageId: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface CustomTagDef {
  name: string;
  color: string;
}

export interface AutoTagRule {
  id: string;
  field: 'websiteClean' | 'rating' | 'reviewCount' | 'businessStatus' | 'emailPrimary' | 'phoneE164';
  operator: 'empty' | 'not_empty' | 'gte' | 'equals';
  value: string;
  tagName: string;
  enabled: boolean;
}

export interface WorkspaceSettings {
  ownerId: string;
  waDailyCap: number;
  gmailDailyCap: number;
  delayMinSec: number;
  delayMaxSec: number;
  stickySenderEnabled: boolean;
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  rotationStrategy: 'ROUND_ROBIN' | 'LEAST_USED' | 'WEIGHTED';
  customTags: CustomTagDef[];
  autoTagRules: AutoTagRule[];
  createdAt?: any;
  updatedAt?: any;
}
