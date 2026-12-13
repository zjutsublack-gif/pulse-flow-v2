import React, { useMemo, useState } from 'react';
import {
  LayoutGrid,
  GitBranch,
  Building2,
  Users,
  TrendingUp,
  Smartphone,
  Megaphone,
  Workflow,
  Inbox,
  Settings,
  Search,
  Upload,
  Plus,
  LogOut,
  X,
  PanelLeft,
} from 'lucide-react';
import type { NavPage } from '../types/index.ts';
import { useWorkspace } from '../context/WorkspaceContext.tsx';

interface AppShellProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  onOpenCsvModal: () => void;
  globalSearch: string;
  onGlobalSearchChange: (val: string) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavPage; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
  { id: 'pipeline', label: 'Pipeline', icon: GitBranch },
  { id: 'clients', label: 'Clients', icon: Building2 },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'funnel', label: 'Sales Funnel', icon: TrendingUp },
  { id: 'accounts', label: 'Accounts', icon: Smartphone },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'automations', label: 'Automations', icon: Workflow },
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  activePage,
  onNavigate,
  onOpenCsvModal,
  globalSearch,
  onGlobalSearchChange,
  children,
}: AppShellProps) {
  const { user, campaigns, conversations, leads, toasts, dismissToast, handleSignOut } = useWorkspace();
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);

  const liveCampaignsCount = useMemo(
    () => campaigns.filter((c) => c.status === 'LIVE').length,
    [campaigns]
  );

  const unreadInboxCount = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    [conversations]
  );

  const searchHits = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    const hits = [];
    for (const l of leads) {
      if (
        l.businessName.toLowerCase().includes(q) ||
        l.phoneE164.toLowerCase().includes(q) ||
        l.emailPrimary.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        l.tags.some((t) => t.toLowerCase().includes(q))
      ) {
        hits.push(l);
        if (hits.length >= 6) break;
      }
    }
    return hits;
  }, [globalSearch, leads]);

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#18181B] flex">
      {/* Left Navigation Rail matching reference screenshot */}
      <aside
        className={`hidden md:flex flex-col justify-between bg-white border-r border-black/[0.06] py-5 transition-all duration-200 shrink-0 sticky top-0 h-screen z-30 ${
          sidebarExpanded ? 'w-56 px-3.5' : 'w-[76px] items-center px-2'
        }`}
      >
        <div className={`flex flex-col ${sidebarExpanded ? 'w-full' : 'items-center'} gap-6`}>
          {/* Top Brand Emblem matching the asterisk mark in the reference image */}
          <div className={`flex items-center ${sidebarExpanded ? 'justify-between px-2' : 'justify-center'}`}>
            <button
              onClick={() => onNavigate('dashboard')}
              className="flex items-center gap-2.5 cursor-pointer group"
              title="PulseFlow AI"
            >
              <div className="w-10 h-10 rounded-2xl flex items-center justify-center text-[#18181B] group-hover:bg-zinc-100 transition-colors">
                <svg viewBox="0 0 32 32" className="w-6 h-6" fill="none">
                  <path
                    d="M16 4V28M5.6 10L26.4 22M26.4 10L5.6 22"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
              {sidebarExpanded && (
                <span className="font-bold text-base tracking-tight text-[#18181B] whitespace-nowrap">
                  PulseFlow
                </span>
              )}
            </button>
            {sidebarExpanded && (
              <button
                onClick={() => setSidebarExpanded(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                title="Collapse sidebar"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Navigation Icons Stack */}
          <nav className={`flex flex-col gap-1.5 ${sidebarExpanded ? 'w-full' : 'items-center'}`}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              const showUnread = item.id === 'inbox' && unreadInboxCount > 0;
              const showLive = item.id === 'campaigns' && liveCampaignsCount > 0;

              return (
                <button
                  key={item.id}
                  onClick={() => onNavigate(item.id)}
                  title={item.label}
                  className={`relative flex items-center transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    sidebarExpanded ? 'w-full px-3 py-2.5 gap-3 rounded-2xl' : 'w-11 h-11 justify-center rounded-2xl'
                  } ${
                    isActive
                      ? 'bg-[#18181B] text-white shadow-md ring-2 ring-[#7C5CFF]/35'
                      : 'text-zinc-500 hover:text-[#18181B] hover:bg-zinc-100/80'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  {sidebarExpanded && (
                    <span className="text-sm font-medium truncate">{item.label}</span>
                  )}
                  {(showUnread || showLive) && (
                    <span
                      className={`text-[10px] font-semibold tabular-nums ${
                        sidebarExpanded
                          ? 'ml-auto px-1.5 py-0.5 rounded-md ' +
                            (isActive ? 'bg-white/20 text-white' : 'bg-[#5B5CE6]/10 text-[#5B5CE6]')
                          : 'absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#5B5CE6] text-white flex items-center justify-center'
                      }`}
                    >
                      {showUnread ? unreadInboxCount : liveCampaignsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Expand + User Avatar matching reference */}
        <div className={`flex flex-col gap-3 ${sidebarExpanded ? 'w-full px-1' : 'items-center'} relative`}>
          {!sidebarExpanded && (
            <button
              onClick={() => setSidebarExpanded(true)}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 cursor-pointer"
              title="Expand sidebar"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setShowUserMenu((v) => !v)}
            className={`flex items-center gap-2.5 rounded-2xl p-1 hover:bg-zinc-100 transition-colors cursor-pointer ${
              sidebarExpanded ? 'w-full px-2 py-1.5' : ''
            }`}
            title={user?.email || 'Account'}
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-full object-cover border border-black/10 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-[#18181B] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                {(user?.displayName || user?.email || 'U').slice(0, 2).toUpperCase()}
              </div>
            )}
            {sidebarExpanded && (
              <div className="text-left min-w-0">
                <p className="text-xs font-semibold text-[#18181B] truncate">
                  {user?.displayName || 'Workspace'}
                </p>
                <p className="text-[11px] text-zinc-500 truncate">{user?.email}</p>
              </div>
            )}
          </button>

          {showUserMenu && (
            <div className="absolute bottom-14 left-2 w-60 bg-white rounded-2xl border border-black/10 shadow-xl p-3 z-50">
              <div className="px-2 py-1.5 border-b border-black/5">
                <p className="text-xs font-semibold text-[#18181B] truncate">{user?.displayName}</p>
                <p className="text-[11px] text-zinc-500 truncate">{user?.email}</p>
              </div>
              <button
                onClick={() => {
                  setShowUserMenu(false);
                  void handleSignOut();
                }}
                className="mt-2 w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-zone Top Chrome */}
        <header className="h-16 bg-white/80 backdrop-blur-md border-b border-black/[0.06] px-4 md:px-7 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-base md:text-lg font-bold tracking-tight text-[#18181B] whitespace-nowrap">
              {NAV_ITEMS.find((n) => n.id === activePage)?.label || 'Dashboard'}
            </h1>
            {liveCampaignsCount > 0 && (
              <button
                onClick={() => onNavigate('campaigns')}
                className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#5B5CE6] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>·</span>
                <span className="tabular-nums">{liveCampaignsCount} Live Campaign{liveCampaignsCount > 1 ? 's' : ''}</span>
              </button>
            )}
          </div>

          {/* Search Bar */}
          <div className="relative flex-1 max-w-md hidden sm:block">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => onGlobalSearchChange(e.target.value)}
              placeholder="Search leads by name, phone, email, city, or tag..."
              className="w-full h-9 pl-9 pr-4 rounded-xl bg-[#F5F5F7] text-xs text-[#18181B] placeholder:text-zinc-400 border border-transparent focus:border-[#5B5CE6]/40 focus:bg-white outline-none transition-all"
            />
            {globalSearch.trim() && (
              <div className="absolute top-11 left-0 right-0 bg-white rounded-2xl border border-black/10 shadow-xl p-2 z-50">
                {searchHits.length === 0 ? (
                  <p className="text-xs text-zinc-500 px-3 py-2">No loaded leads match "{globalSearch}"</p>
                ) : (
                  searchHits.map((lead) => (
                    <button
                      key={lead.id}
                      onClick={() => {
                        onGlobalSearchChange('');
                        onNavigate('leads');
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-zinc-50 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#18181B] truncate">{lead.businessName}</p>
                        <p className="text-[11px] text-zinc-500 truncate">
                          {lead.city || 'Local'} · {lead.phoneE164 || lead.emailPrimary || 'No contact'}
                        </p>
                      </div>
                      <span className="text-[11px] font-medium text-zinc-500 shrink-0">
                        {lead.pipelineState.replace('_', ' ')}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={onOpenCsvModal}
              className="px-3.5 py-2 rounded-xl bg-white border border-black/10 text-xs font-medium text-[#18181B] hover:bg-zinc-50 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              onClick={() => onNavigate('automations')}
              className="px-3.5 py-2 rounded-xl bg-[#18181B] text-white text-xs font-medium hover:bg-zinc-800 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Pipeline
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 md:p-7 pb-20 md:pb-8 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-black/10 flex items-center justify-around px-2 py-2 z-40">
        {NAV_ITEMS.slice(0, 6).map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`p-2 rounded-xl cursor-pointer ${
                isActive ? 'bg-[#18181B] text-white' : 'text-zinc-500'
              }`}
              title={item.label}
            >
              <Icon className="w-5 h-5" />
            </button>
          );
        })}
      </nav>

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`px-4 py-3 rounded-2xl shadow-lg border text-xs font-medium flex items-center justify-between gap-3 ${
                toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : toast.type === 'success'
                    ? 'bg-[#18181B] border-zinc-800 text-white'
                    : 'bg-white border-black/10 text-[#18181B]'
              }`}
            >
              <span>{toast.text}</span>
              <button onClick={() => dismissToast(toast.id)} className="opacity-60 hover:opacity-100 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
