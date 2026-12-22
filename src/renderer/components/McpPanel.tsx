import React, { useState } from 'react';
import {
  Plug,
  Server,
  Copy,
  Check,
  Plus,
  Trash2,
  RefreshCw,
  Power,
  Wrench,
} from 'lucide-react';
import {
  ChuteMcpServerStatus,
  McpServerConfig,
  McpServerRuntimeState,
  McpTransportType,
} from '../../shared/types';

interface McpPanelProps {
  serverStatus: ChuteMcpServerStatus | null;
  servers: McpServerRuntimeState[];
  onConfigureServer: (req: { enabled?: boolean; port?: number }) => Promise<void>;
  onAddServer: (req: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteServer: (id: string) => Promise<void>;
  onConnectServer: (id: string) => Promise<void>;
  onDisconnectServer: (id: string) => Promise<void>;
}

const PRESETS: Array<{
  label: string;
  config: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>;
}> = [
  {
    label: 'Playwright Browser',
    config: {
      name: 'Playwright MCP',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@playwright/mcp@latest'],
      enabled: true,
    },
  },
  {
    label: 'Filesystem',
    config: {
      name: 'Filesystem MCP',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
      enabled: true,
    },
  },
  {
    label: 'Fetch Web',
    config: {
      name: 'Fetch MCP',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-fetch'],
      enabled: true,
    },
  },
];

export const McpPanel: React.FC<McpPanelProps> = ({
  serverStatus,
  servers,
  onConfigureServer,
  onAddServer,
  onDeleteServer,
  onConnectServer,
  onDisconnectServer,
}) => {
  const [portInput, setPortInput] = useState(String(serverStatus?.port || 3847));
  const [copiedConfig, setCopiedConfig] = useState(false);

  const [name, setName] = useState('');
  const [transport, setTransport] = useState<McpTransportType>('stdio');
  const [command, setCommand] = useState('npx');
  const [argsText, setArgsText] = useState('');
  const [url, setUrl] = useState('http://127.0.0.1:3000/mcp');
  const [adding, setAdding] = useState(false);

  const endpoint = serverStatus?.endpointUrl || `http://127.0.0.1:${portInput || 3847}/mcp`;

  const copyClientSnippet = async () => {
    const snippet = JSON.stringify(
      {
        mcpServers: {
          chute: {
            url: endpoint,
          },
        },
      },
      null,
      2,
    );
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(snippet).catch(() => {});
    }
    setCopiedConfig(true);
    setTimeout(() => setCopiedConfig(false), 1800);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setAdding(true);
    try {
      if (transport === 'stdio') {
        const parsedArgs = argsText
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        await onAddServer({
          name: name.trim(),
          transport: 'stdio',
          command: command.trim() || 'npx',
          args: parsedArgs,
          enabled: true,
        });
      } else {
        await onAddServer({
          name: name.trim(),
          transport: 'http',
          url: url.trim(),
          enabled: true,
        });
      }
      setName('');
      setArgsText('');
    } finally {
      setAdding(false);
    }
  };

  const totalConnectedTools = servers
    .filter((s) => s.status === 'connected')
    .reduce((sum, s) => sum + s.tools.length, 0);

  return (
    <div className="space-y-2.5 text-xs">
      {/* 1. Chute MCP Server (Inbound — Control Chute via MCP) */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Server className="w-3.5 h-3.5 text-sky-400" />
            Chute MCP Server (Control Chute)
          </div>
          <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={Boolean(serverStatus?.enabled)}
              onChange={(e) => onConfigureServer({ enabled: e.target.checked })}
              className="accent-sky-400"
            />
            {serverStatus?.running ? 'Running' : 'Stopped'}
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 bg-slate-950/70 px-2.5 py-2 rounded-lg border border-slate-800/80">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-sky-300 truncate">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  serverStatus?.running ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span className="truncate">{endpoint}</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              Exposes {serverStatus?.toolsCount ?? 10} tools &amp; 4 resources over local loopback JSON-RPC 2.0.
              {serverStatus?.error && <span className="text-rose-400 ml-1">{serverStatus.error}</span>}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              value={portInput}
              onChange={(e) => setPortInput(e.target.value)}
              className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-200"
              aria-label="MCP Server Port"
            />
            <button
              type="button"
              onClick={() => onConfigureServer({ port: Number(portInput) || 3847, enabled: true })}
              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-medium"
            >
              Apply
            </button>
            <button
              type="button"
              onClick={() => void copyClientSnippet()}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-[10px] font-medium"
            >
              {copiedConfig ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              {copiedConfig ? 'Copied!' : 'Copy Config'}
            </button>
          </div>
        </div>
      </div>

      {/* 2. External MCP Servers (Outbound — Chute Controls Other Apps/Processes) */}
      <div className="bg-slate-900/70 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Plug className="w-3.5 h-3.5 text-emerald-400" />
            External MCP Servers ({servers.length})
          </div>
          <span className="text-[10px] font-mono text-emerald-300 flex items-center gap-1">
            <Wrench className="w-3 h-3" />
            {totalConnectedTools} live tools available to AI
          </span>
        </div>

        {/* Quick presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-slate-400">Quick add:</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => void onAddServer(p.config)}
              className="px-2 py-0.5 rounded-lg bg-slate-950/80 hover:bg-slate-800 border border-slate-700/80 text-[10px] text-slate-300"
            >
              + {p.label}
            </button>
          ))}
        </div>

        {/* Add server form */}
        <form onSubmit={handleAdd} className="bg-slate-950/70 p-2 rounded-lg border border-slate-800/80 space-y-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Server name (e.g. GitHub)"
              className="col-span-2 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500"
            />
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as McpTransportType)}
              className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-200"
            >
              <option value="stdio">stdio (local)</option>
              <option value="http">HTTP (JSON-RPC)</option>
            </select>
          </div>

          {transport === 'stdio' ? (
            <div className="grid grid-cols-4 gap-1.5">
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="npx / uvx / node"
                className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-100"
              />
              <input
                type="text"
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="Args (e.g. -y @playwright/mcp@latest)"
                className="col-span-2 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={adding || !name.trim()}
                className="flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-[11px]"
              >
                <Plus className="w-3 h-3" />
                Add
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="http://127.0.0.1:3000/mcp"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] font-mono text-slate-100"
              />
              <button
                type="submit"
                disabled={adding || !name.trim() || !url.trim()}
                className="flex items-center justify-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold text-[11px]"
              >
                <Plus className="w-3 h-3" />
                Add
              </button>
            </div>
          )}
        </form>

        {/* Server list */}
        {servers.length === 0 ? (
          <div className="text-[10px] text-slate-500 py-1.5">
            No external MCP servers connected yet. Add one above so Chute can call its tools directly.
          </div>
        ) : (
          <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
            {servers.map((st) => (
              <div
                key={st.config.id}
                className="bg-slate-950/80 border border-slate-800 rounded-lg px-2.5 py-2 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        st.status === 'connected'
                          ? 'bg-emerald-400'
                          : st.status === 'error'
                            ? 'bg-rose-400'
                            : 'bg-slate-500'
                      }`}
                    />
                    <span className="font-semibold text-slate-100 truncate">{st.config.name}</span>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      {st.config.transport}
                    </span>
                    <span className="text-[9px] font-mono text-emerald-300">
                      {st.tools.length} tools
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {st.status === 'connected' ? (
                      <button
                        type="button"
                        onClick={() => void onDisconnectServer(st.config.id)}
                        title="Disconnect"
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                      >
                        <Power className="w-3 h-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onConnectServer(st.config.id)}
                        title="Connect & Discover Tools"
                        className="p-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onDeleteServer(st.config.id)}
                      title="Delete MCP Server"
                      className="p-1 rounded bg-slate-800 hover:bg-rose-500/25 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {st.error && <div className="text-[10px] text-rose-400 truncate">{st.error}</div>}
                {st.tools.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {st.tools.slice(0, 8).map((t) => (
                      <span
                        key={`${st.config.id}-${t.name}`}
                        title={t.description}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono text-[9px] text-sky-300"
                      >
                        {t.name}
                      </span>
                    ))}
                    {st.tools.length > 8 && (
                      <span className="text-[9px] text-slate-500">+{st.tools.length - 8} more</span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
