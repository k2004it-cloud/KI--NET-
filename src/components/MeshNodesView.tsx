import React, { useState } from 'react';
import {
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sliders,
  Wifi,
  AlertTriangle,
  Power,
} from 'lucide-react';
import { AccessPointNode, NodeStatus, RadioBand } from '../types/aura';

interface MeshNodesViewProps {
  nodes: AccessPointNode[];
  onUpdateNodeStatus: (id: string, status: NodeStatus) => void;
  onUpdateNodePower: (id: string, txPowerDbm: number, band: RadioBand) => void;
  onProvisionNode: (node: AccessPointNode) => void;
}

export const MeshNodesView: React.FC<MeshNodesViewProps> = ({
  nodes,
  onUpdateNodeStatus,
  onUpdateNodePower,
  onProvisionNode,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [bandFilter, setBandFilter] = useState<'ALL' | RadioBand>('ALL');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(nodes[0]?.id || null);
  const [showProvisionModal, setShowProvisionModal] = useState(false);

  // New AP form state
  const [newHostname, setNewHostname] = useState('AURA-AP-PENTHOUSE-07');
  const [newZone, setNewZone] = useState('Presidential Penthouse · Fl 22');
  const [newBand, setNewBand] = useState<RadioBand>('6.0 GHz');
  const [newIp, setNewIp] = useState('10.240.12.107');

  const filteredNodes = nodes.filter((node) => {
    const matchesBand = bandFilter === 'ALL' || node.band === bandFilter;
    const matchesSearch =
      node.hostname.toLowerCase().includes(searchQuery.toLowerCase()) ||
      node.locationZone.toLowerCase().includes(searchQuery.toLowerCase()) ||
      node.macAddress.toLowerCase().includes(searchQuery.toLowerCase()) ||
      node.ipAddress.includes(searchQuery);
    return matchesBand && matchesSearch;
  });

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || filteredNodes[0] || null;

  const handleCreateNode = (e: React.FormEvent) => {
    e.preventDefault();
    const randomHex = () =>
      Math.floor(16 + Math.random() * 239)
        .toString(16)
        .toUpperCase();
    const newNode: AccessPointNode = {
      id: `ap-${Date.now()}`,
      hostname: newHostname.toUpperCase().trim(),
      locationZone: newZone.trim(),
      macAddress: `D4:6A:91:8E:${randomHex()}:${randomHex()}`,
      ipAddress: newIp.trim(),
      band: newBand,
      channel: newBand === '6.0 GHz' ? 37 : newBand === '5.8 GHz' ? 149 : 6,
      txPowerDbm: 22,
      connectedClients: 14,
      maxCapacity: 150,
      throughputMbps: 285.4,
      uptimeHours: 1,
      packetLossPct: 0.0,
      status: 'online',
    };
    onProvisionNode(newNode);
    setSelectedNodeId(newNode.id);
    setShowProvisionModal(false);
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#D5AD55]/20">
        <div>
          <h2 className="font-display text-[24px] font-semibold tracking-[-0.01em] text-white">
            Carrier Mesh Nodes & Radio Telemetry
          </h2>
          <p className="text-[14px] text-[#D1C5B2] mt-1">
            Real-time RF spectrum allocation, BSSID hardware diagnostics, and TX power governance.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowProvisionModal(true)}
          className="px-4 py-2.5 aura-btn-primary text-[13px] flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Provision Mesh AP
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[260px] max-w-md">
          <Search className="w-4 h-4 text-[#9A8F7E] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by hostname, MAC address, or IP block..."
            className="w-full aura-input pl-10 text-[13px] h-10"
          />
        </div>

        {/* Band Segmented Control */}
        <div className="flex items-center gap-1 p-1 bg-[#161616] border border-[#D5AD55]/20 rounded-lg">
          {(['ALL', '6.0 GHz', '5.8 GHz', '2.4 GHz'] as const).map((band) => (
            <button
              key={band}
              type="button"
              onClick={() => setBandFilter(band)}
              className={`px-3 py-1.5 rounded-md text-[12px] font-mono-tech font-semibold transition-colors whitespace-nowrap shrink-0 ${
                bandFilter === band
                  ? 'bg-[#D5AD55] text-[#101010]'
                  : 'text-[#E0E2EC] hover:text-white'
              }`}
            >
              {band}
            </button>
          ))}
        </div>
      </div>

      {/* Master-Detail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* High-Density Hardware Table */}
        <div className="lg:col-span-8 aura-surface-1 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#D5AD55]/20 bg-[#161616] text-[11px] font-semibold tracking-[0.06em] text-[#9A8F7E] uppercase">
                  <th className="py-3.5 px-4">Access Point / Zone</th>
                  <th className="py-3.5 px-4">Radio & Channel</th>
                  <th className="py-3.5 px-4">BSSID / IPv4</th>
                  <th className="py-3.5 px-4 text-right">Throughput</th>
                  <th className="py-3.5 px-4 text-right">Clients</th>
                  <th className="py-3.5 px-4 text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 text-[13px]">
                {filteredNodes.map((node) => {
                  const isSelected = selectedNode?.id === node.id;
                  return (
                    <tr
                      key={node.id}
                      onClick={() => setSelectedNodeId(node.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#242424]'
                          : 'hover:bg-[#201F1F]'
                      }`}
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-mono-tech font-semibold text-white">
                          {node.hostname}
                        </div>
                        <div className="text-[12px] text-[#D1C5B2]">
                          {node.locationZone}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono-tech">
                        <span className="text-[#F3C86D] font-medium">{node.band}</span>
                        <span className="text-[#9A8F7E]"> · CH {node.channel} · {node.txPowerDbm} dBm</span>
                      </td>
                      <td className="py-3.5 px-4 font-mono-tech text-[12px]">
                        <div className="text-[#E0E2EC]">{node.macAddress}</div>
                        <div className="text-[#9A8F7E]">{node.ipAddress}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tech font-semibold text-white">
                        {node.throughputMbps.toFixed(1)} Mbps
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tech text-[#E0E2EC]">
                        {node.connectedClients}/{node.maxCapacity}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {node.status === 'online' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#22C55E]/12 border border-[#22C55E]/30 text-[#4ADE80]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80] animate-pulse" />
                            Online
                          </span>
                        ) : node.status === 'degraded' ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#D5AD55]/12 border border-[#D5AD55]/35 text-[#D5AD55]">
                            Degraded
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EF4444]/12 border border-[#EF4444]/30 text-[#F87171]">
                            Offline
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right Column: Hardware Radio Inspector */}
        {selectedNode && (
          <div className="lg:col-span-4 aura-surface-2 rounded-2xl p-6 space-y-6">
            <div className="flex items-start justify-between gap-2 pb-4 border-b border-[#D5AD55]/20">
              <div>
                <span className="text-[11px] font-semibold tracking-[0.06em] text-[#D5AD55] uppercase">
                  RF Hardware Inspector
                </span>
                <h3 className="font-mono-tech text-[17px] font-semibold text-white mt-0.5">
                  {selectedNode.hostname}
                </h3>
                <p className="text-[12px] text-[#D1C5B2]">{selectedNode.locationZone}</p>
              </div>
            </div>

            {/* Telemetry Metrics */}
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#161616] border border-white/10">
                <span className="text-[11px] text-[#9A8F7E] block">Live Throughput</span>
                <span className="font-display text-[22px] font-bold text-[#4ADE80] tabular-nums">
                  {selectedNode.throughputMbps.toFixed(1)} Mbps
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-[#161616] border border-white/10">
                <span className="text-[11px] text-[#9A8F7E] block">Packet Loss</span>
                <span
                  className={`font-display text-[22px] font-bold tabular-nums ${
                    selectedNode.packetLossPct > 1
                      ? 'text-[#F87171]'
                      : 'text-white'
                  }`}
                >
                  {selectedNode.packetLossPct.toFixed(2)}%
                </span>
              </div>
            </div>

            {/* Radio Band Selector */}
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold tracking-[0.06em] text-[#E0E2EC] uppercase">
                Operating Frequency Band
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['6.0 GHz', '5.8 GHz', '2.4 GHz'] as RadioBand[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() =>
                      onUpdateNodePower(selectedNode.id, selectedNode.txPowerDbm, b)
                    }
                    className={`py-2 px-2.5 rounded-lg font-mono-tech text-[12px] font-semibold transition-all ${
                      selectedNode.band === b
                        ? 'bg-[#D5AD55] text-[#101010]'
                        : 'bg-[#161616] text-[#E0E2EC] border border-white/10 hover:border-[#D5AD55]/40'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            {/* TX Power Slider */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold text-[#E0E2EC]">TX Radio Power</span>
                <span className="font-mono-tech text-[#D5AD55] font-semibold">
                  {selectedNode.txPowerDbm} dBm EIRP
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={28}
                value={selectedNode.txPowerDbm}
                onChange={(e) =>
                  onUpdateNodePower(
                    selectedNode.id,
                    Number(e.target.value),
                    selectedNode.band
                  )
                }
                className="w-full accent-[#D5AD55] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono-tech text-[#9A8F7E]">
                <span>10 dBm (Low Density)</span>
                <span>28 dBm (Max Range)</span>
              </div>
            </div>

            {/* Operational Actions */}
            <div className="pt-3 border-t border-white/10 flex flex-col gap-2.5">
              {selectedNode.status !== 'online' ? (
                <button
                  type="button"
                  onClick={() => onUpdateNodeStatus(selectedNode.id, 'online')}
                  className="w-full py-2.5 px-4 aura-btn-primary text-[13px] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Restore Uplink & Clear Faults
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onUpdateNodeStatus(selectedNode.id, 'offline')}
                  className="w-full py-2.5 px-4 aura-btn-secondary text-[13px] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Power className="w-4 h-4 text-[#F87171]" />
                  Place Radio in Maintenance Offline
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Provision New Mesh AP Modal (Surface Level 3) */}
      {showProvisionModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="aura-surface-3 rounded-3xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-[#D5AD55]/25">
              <h3 className="font-display text-[18px] font-semibold text-white">
                Provision Carrier Mesh Access Point
              </h3>
              <button
                type="button"
                onClick={() => setShowProvisionModal(false)}
                className="text-[12px] text-[#9A8F7E] hover:text-white"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleCreateNode} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-[12px] font-semibold text-[#E0E2EC]">
                  AP HOSTNAME IDENTIFIER
                </label>
                <input
                  type="text"
                  value={newHostname}
                  onChange={(e) => setNewHostname(e.target.value)}
                  className="w-full aura-input font-mono-tech text-[14px]"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12px] font-semibold text-[#E0E2EC]">
                  ARCHITECTURAL ZONE / FLOOR
                </label>
                <input
                  type="text"
                  value={newZone}
                  onChange={(e) => setNewZone(e.target.value)}
                  className="w-full aura-input text-[14px]"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-semibold text-[#E0E2EC]">
                    STATIC IPV4 BLOCK
                  </label>
                  <input
                    type="text"
                    value={newIp}
                    onChange={(e) => setNewIp(e.target.value)}
                    className="w-full aura-input font-mono-tech text-[13px]"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[12px] font-semibold text-[#E0E2EC]">
                    PRIMARY BAND
                  </label>
                  <select
                    value={newBand}
                    onChange={(e) => setNewBand(e.target.value as RadioBand)}
                    className="w-full aura-input font-mono-tech text-[13px]"
                  >
                    <option value="6.0 GHz">6.0 GHz</option>
                    <option value="5.8 GHz">5.8 GHz</option>
                    <option value="2.4 GHz">2.4 GHz</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowProvisionModal(false)}
                  className="px-4 py-2.5 aura-btn-ghost text-[13px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 aura-btn-primary text-[13px] cursor-pointer"
                >
                  Adopt & Synchronize Node
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
