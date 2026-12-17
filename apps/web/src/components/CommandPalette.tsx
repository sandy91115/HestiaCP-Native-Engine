import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderGit2,
  Globe,
  LayoutDashboard,
  Plus,
  Rocket,
  Search,
  Server,
  Settings,
} from 'lucide-react';
import type { ProjectRow } from '../lib/api';
import type { NavTab } from './Sidebar';

interface CommandItem {
  id: string;
  group: 'Actions' | 'Domains' | 'Navigation';
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  projects: ProjectRow[];
  canCreate: boolean;
  canDeploy: boolean;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenProject: (projectId: string, domain: string) => void;
  onTriggerNewDeploy: () => void;
  onCreateProject: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  projects,
  canCreate,
  canDeploy,
  onClose,
  onNavigate,
  onOpenProject,
  onTriggerNewDeploy,
  onCreateProject,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];

    if (canDeploy) {
      list.push({
        id: 'act-deploy',
        group: 'Actions',
        label: 'Trigger New Deployment',
        subtitle: 'Deploy any connected Git project immediately',
        icon: Rocket,
        onSelect: () => {
          onClose();
          onTriggerNewDeploy();
        },
      });
    }
    if (canCreate) {
      list.push({
        id: 'act-create',
        group: 'Actions',
        label: 'Connect New Domain / Project',
        subtitle: 'Provision HestiaCP domain & pipeline',
        icon: Plus,
        onSelect: () => {
          onClose();
          onCreateProject();
        },
      });
    }

    for (const p of projects) {
      list.push({
        id: `dom-${p.id}`,
        group: 'Domains',
        label: p.domain,
        subtitle: `${p.stackType} · ${p.branch}`,
        icon: Globe,
        onSelect: () => {
          onClose();
          onOpenProject(p.id, p.domain);
        },
      });
    }

    const navs: Array<[NavTab, string, React.ComponentType<{ className?: string }>]> = [
      ['dashboard', 'Go to Dashboard', LayoutDashboard],
      ['servers', 'Go to Servers', Server],
      ['projects', 'Go to Domains & Projects', FolderGit2],
      ['deployments', 'Go to Deployments', Rocket],
      ['settings', 'Go to Settings', Settings],
    ];
    for (const [tab, label, icon] of navs) {
      list.push({
        id: `nav-${tab}`,
        group: 'Navigation',
        label,
        icon,
        onSelect: () => {
          onClose();
          onNavigate(tab);
        },
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 12);
    return list.filter(
      (i) => i.label.toLowerCase().includes(q) || (i.subtitle?.toLowerCase().includes(q) ?? false),
    );
  }, [
    projects,
    query,
    canCreate,
    canDeploy,
    onClose,
    onNavigate,
    onOpenProject,
    onTriggerNewDeploy,
    onCreateProject,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((idx) => (items.length > 0 ? (idx + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((idx) => (items.length > 0 ? (idx - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIdx]) {
      e.preventDefault();
      items[activeIdx]!.onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-[12vh]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-xl border border-[#26262B] bg-[#19191C] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-[#26262B] px-4 py-3">
          <Search className="h-4 w-4 text-[#71717A]" />
          <input
            ref={inputRef}
            id="command-palette-input"
            name="commandQuery"
            aria-label="Command palette search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to domain, page, or action..."
            className="w-full bg-transparent text-[14px] text-[#F4F4F5] placeholder-[#71717A] focus:outline-none"
          />
          <kbd className="rounded border border-[#26262B] bg-[#141416] px-1.5 py-0.5 font-mono text-[10px] text-[#71717A]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[#71717A]">
              No matching domains or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.onSelect}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                    selected
                      ? 'bg-[#222226] text-[#F4F4F5]'
                      : 'text-[#A1A1AA] hover:bg-[#222226]/60'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${selected ? 'text-[#22D3EE]' : 'text-[#71717A]'}`}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-[#F4F4F5]">
                        {item.label}
                      </div>
                      {item.subtitle && (
                        <div className="truncate font-mono text-[11px] text-[#71717A]">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[#71717A] uppercase">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
