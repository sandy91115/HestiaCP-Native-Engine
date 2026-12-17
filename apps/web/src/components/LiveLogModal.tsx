import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check, Terminal, X } from 'lucide-react';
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
  const bottomRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs.length]);

  const handleCopy = () => {
    const text = logs.map((l) => `[${l.stage}] ${l.message}`).join('\n');
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/70 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Terminal className="h-4 w-4 text-sky-400" />
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="text-sm font-semibold text-white">
                  Deployment Logs {domain ? `· ${domain}` : ''}
                </h3>
                <StatusBadge status={status} />
                {connected && (
                  <span className="text-[11px] font-medium text-sky-400">● Live SSE</span>
                )}
              </div>
              <p className="text-xs text-slate-400">ID: {deploymentId}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-[#070a12] p-4 font-mono text-xs leading-relaxed">
          {logs.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              {connected
                ? 'Waiting for deployment worker logs...'
                : 'No logs recorded for this deployment.'}
            </div>
          ) : (
            logs.map((line) => (
              <div key={line.seq} className="flex gap-3 py-0.5 hover:bg-slate-900/60">
                <span className="w-16 shrink-0 text-right text-slate-600">
                  {new Date(line.createdAt).toLocaleTimeString([], {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
                <span className="w-32 shrink-0 truncate font-semibold text-sky-400/90">
                  [{line.stage}]
                </span>
                <span
                  className={
                    line.level === 'error'
                      ? 'break-all text-rose-400'
                      : line.level === 'warn'
                        ? 'break-all text-amber-300'
                        : 'break-all text-slate-200'
                  }
                >
                  {line.message}
                </span>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>
      </div>
    </div>
  );
};
