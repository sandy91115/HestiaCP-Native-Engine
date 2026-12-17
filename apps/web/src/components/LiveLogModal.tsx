import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Search, Terminal, X } from 'lucide-react';
import { StatusBadge } from './Badges';

interface LogEntry {
  seq: number;
  stage: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  createdAt: string;
}

interface LiveLogModalProps {
  deploymentId: string;
  domain?: string;
  initialStatus: string;
  onClose: () => void;
}

export const LiveLogModal: React.FC<LiveLogModalProps> = ({
  deploymentId,
  domain,
  initialStatus,
  onClose,
}) => {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [status, setStatus] = useState(initialStatus);
  const [connected, setConnected] = useState(true);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const es = new EventSource(`/api/deployments/${deploymentId}/logs/stream`, {
      withCredentials: true,
    });

    es.addEventListener('log', (ev) => {
      try {
        const entry = JSON.parse((ev as MessageEvent).data as string) as LogEntry;
        setLogs((prev) => {
          if (prev.some((p) => p.seq === entry.seq)) return prev;
          return [...prev, entry];
        });
      } catch {
        // ignore malformed
      }
    });

    es.addEventListener('done', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data as string) as { status?: string };
        if (payload.status) setStatus(payload.status);
      } catch {
        // ignore
      }
      setConnected(false);
      es.close();
    });

    es.onerror = () => {
      setConnected(false);
      es.close();
    };

    return () => {
      es.close();
    };
  }, [deploymentId]);

  const filteredLogs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) => l.message.toLowerCase().includes(q) || l.stage.toLowerCase().includes(q),
    );
  }, [logs, filter]);

  useEffect(() => {
    if (!filter) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs.length, filter]);

  const handleCopy = () => {
    const text = logs.map((l) => `[${l.stage}] ${l.message}`).join('\n');
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#26262B] bg-[#0E0E10]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#26262B] bg-[#141416] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Terminal className="h-4 w-4 text-[#22D3EE]" />
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-display text-[15px] font-semibold text-[#F4F4F5]">
                {domain ? `${domain} · Deployment Logs` : 'Deployment Logs'}
              </h3>
              <StatusBadge status={status} />
              {connected && (
                <span className="font-mono text-[11px] font-medium text-[#22D3EE]">
                  Streaming SSE
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative hidden sm:block">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
              <input
                id="log-stream-filter"
                name="logFilter"
                type="search"
                aria-label="Filter deployment logs"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter output..."
                className="dm-input w-44 py-1 pr-2.5 pl-8 text-[12px]"
              />
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="dm-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#22C55E]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close deployment logs"
              className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#222226] hover:text-[#F4F4F5]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Monospace Log Body */}
        <div className="flex-1 overflow-y-auto bg-[#0E0E10] px-4 py-3 font-mono text-[12px] leading-6 font-medium">
          {filteredLogs.length === 0 ? (
            <div className="py-16 text-center text-[#71717A]">
              {connected
                ? 'Connecting to real-time SSE log stream...'
                : 'No log lines match the current filter.'}
            </div>
          ) : (
            filteredLogs.map((line) => (
              <div key={line.seq} className="flex gap-3 rounded px-2 py-0.5 hover:bg-[#19191C]">
                <span className="w-7 shrink-0 select-none text-right text-[#71717A] tabular-nums">
                  {line.seq}
                </span>
                <span className="w-16 shrink-0 text-[#71717A] tabular-nums">
                  {new Date(line.createdAt).toLocaleTimeString([], {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
                <span className="w-36 shrink-0 truncate text-[#22D3EE]">[{line.stage}]</span>
                <span
                  className={
                    line.level === 'error'
                      ? 'break-all text-[#F87171]'
                      : line.level === 'warn'
                        ? 'break-all text-[#F59E0B]'
                        : 'break-all text-[#F4F4F5]'
                  }
                >
                  {line.message}
                </span>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>

        <div className="flex items-center justify-between border-t border-[#26262B] bg-[#141416] px-5 py-2 font-mono text-[11px] text-[#71717A]">
          <span>Deployment ID: {deploymentId}</span>
          <span className="tabular-nums">{filteredLogs.length} lines</span>
        </div>
      </div>
    </div>
  );
};
