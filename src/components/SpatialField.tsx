import { useState } from 'react'
import { formatAccuracy, previewNodeColor } from '../core/showMath'
import { ZONE_ORDER, type NodeInfo, type ShowState, type Zone } from '../core/types'
import { QrIcon, UsersIcon } from './icons'

const ZONE_COLOR: Record<Zone, string> = {
  ALL: '#00F0FF',
  LEFT: '#5BB8FF',
  RIGHT: '#FF0055',
  SUB: '#FFB800',
  WAVE: '#8B5CFF',
}

const TIME_MODES = new Set(['color-wave', 'beat-strobe', 'rainbow-pulse', 'torch'])

export function SpatialField({
  nodes,
  show,
  now,
  onAssign,
  onCycle,
  onOpenQr,
}: {
  nodes: NodeInfo[]
  show: ShowState
  now: number
  onAssign: (nodeId: string, zone: Zone) => void
  onCycle: (nodeId: string) => void
  onOpenQr: () => void
}) {
  const [dragNodeId, setDragNodeId] = useState<string | null>(null)
  const [dropZone, setDropZone] = useState<Zone | null>(null)
  const total = Math.max(1, nodes.length)
  const timeBased = show.playing && TIME_MODES.has(show.lightMode)

  if (nodes.length === 0) {
    return (
      <div className="relative flex min-h-[220px] flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-white/[0.09] bg-black/20 px-5 py-8 text-center">
        <div className="stage-grid absolute inset-0 opacity-40" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(0,240,255,.07),transparent_58%)]" />
        <div className="relative flex items-center gap-3">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="flex h-10 w-7 items-end justify-center rounded-md border border-white/15 bg-white/[0.03] pb-1.5"
              style={{ opacity: 0.45 + index * 0.12 }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor: ['#00F0FF', '#FF0055', '#B6FF3C'][index],
                  boxShadow: `0 0 10px ${['#00F0FF', '#FF0055', '#B6FF3C'][index]}`,
                }}
              />
            </span>
          ))}
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-[#080B13]/80 backdrop-blur">
              <UsersIcon className="h-5 w-5 text-neon-cyan/60" />
            </span>
          </div>
        </div>
        <div className="relative mt-4 font-display text-[11px] font-semibold tracking-[0.16em] text-white/55">
          THE STAGE IS EMPTY
        </div>
        <p className="relative mt-1.5 max-w-[240px] text-[9px] leading-4 text-white/25">
          Seat nodes appear here as they join. Drag them across zones to route spatial audio.
        </p>
        <button type="button" onClick={onOpenQr} className="btn-ghost relative mt-4 !px-3 !py-2 !text-[8px]">
          <QrIcon className="h-3 w-3" /> Add the first node
        </button>
      </div>
    )
  }

  return (
    <div data-testid="spatial-field">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="telemetry text-[8px]">Seat order</span>
          <span className="font-mono text-[8px] tracking-[0.2em] text-white/20">›</span>
          <span className="h-px w-16 bg-gradient-to-r from-white/25 to-transparent" />
        </div>
        <span className="font-mono text-[7px] uppercase tracking-[0.16em] text-white/22">
          Drag between lanes · click to cycle
        </span>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#05070C]/65">
        <div className="stage-grid pointer-events-none absolute inset-0 opacity-35" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(0,240,255,.035),transparent_30%,transparent_70%,rgba(255,0,85,.03))]" />

        <div className="relative">
          {ZONE_ORDER.map((zone) => {
            const laneNodes = nodes.filter((node) => node.zone === zone)
            const color = ZONE_COLOR[zone]
            return (
              <div
                key={zone}
                className="spatial-lane relative flex h-[46px] items-stretch border-b border-white/[0.045] last:border-b-0"
                data-drop={dropZone === zone ? 'true' : 'false'}
                data-testid={`field-lane-${zone.toLowerCase()}`}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                  if (dropZone !== zone) setDropZone(zone)
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setDropZone((current) => (current === zone ? null : current))
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault()
                  const nodeId = event.dataTransfer.getData('text/plain') || dragNodeId
                  if (nodeId) onAssign(nodeId, zone)
                  setDropZone(null)
                  setDragNodeId(null)
                }}
              >
                <div className="flex w-[68px] shrink-0 items-center gap-2 border-r border-white/[0.055] pl-3">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: color, boxShadow: `0 0 9px ${color}` }}
                  />
                  <span className="font-mono text-[8px] font-medium uppercase tracking-[0.14em] text-white/45">
                    {zone}
                  </span>
                </div>
                <div className="relative min-w-0 flex-1">
                  <div
                    className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 opacity-30"
                    style={{
                      background: `linear-gradient(90deg, transparent, ${color}55 22%, transparent 82%)`,
                    }}
                  />
                  {laneNodes.map((node) => {
                    const ratio =
                      total <= 1 ? 0.5 : (node.seatIndex - 1) / Math.max(1, total - 1)
                    const colorValue = timeBased
                      ? previewNodeColor(show, node.seatIndex, now)
                      : node.lightColor
                    return (
                      <button
                        key={node.nodeId}
                        type="button"
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData('text/plain', node.nodeId)
                          event.dataTransfer.effectAllowed = 'move'
                          setDragNodeId(node.nodeId)
                        }}
                        onDragEnd={() => {
                          setDragNodeId(null)
                          setDropZone(null)
                        }}
                        onClick={() => onCycle(node.nodeId)}
                        className={`node-token absolute top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 cursor-grab items-center gap-1.5 rounded-full border bg-[#080B13]/95 px-2 py-1.5 backdrop-blur ${
                          dragNodeId === node.nodeId
                            ? 'border-neon-cyan/70'
                            : 'border-white/15 hover:border-white/35'
                        }`}
                        style={{
                          left: `calc(${12 + ratio * 76}%)`,
                          boxShadow: `0 0 22px -9px ${colorValue}`,
                        }}
                        title={`${node.label} · RTT ${node.rttMs >= 0 ? `${node.rttMs.toFixed(1)}ms` : '—'} · lock ±${formatAccuracy(node.accuracyMs >= 0 ? node.accuracyMs : null)}ms · ${node.zone}`}
                        aria-label={`Seat ${node.seatIndex}, zone ${node.zone}. Click to cycle zone.`}
                        data-testid={`field-node-${node.seatIndex}`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: colorValue, boxShadow: `0 0 7px ${colorValue}` }}
                        />
                        <span className="numeric text-[8px] font-semibold tracking-[0.04em] text-white/75">
                          #{String(node.seatIndex).padStart(2, '0')}
                        </span>
                        <span className="h-2.5 w-px bg-white/10" />
                        <span className="font-mono text-[7px] text-white/32">
                          {node.accuracyMs >= 0 ? `±${formatAccuracy(node.accuracyMs)}` : 'sync'}
                        </span>
                      </button>
                    )
                  })}
                  {laneNodes.length === 0 && (
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[7px] uppercase tracking-[0.12em] text-white/12">
                      empty lane
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        <div className="relative flex h-6 items-center justify-between border-t border-white/[0.05] bg-black/25 px-3">
          <span className="font-mono text-[7px] uppercase tracking-[0.14em] text-white/22">
            {nodes.length} spatial node{nodes.length === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-1">
            {show.palette.slice(0, 6).map((color, index) => (
              <span
                key={`${color}-${index}`}
                className="h-1 w-6 rounded-full"
                style={{ backgroundColor: color, opacity: 0.55 }}
              />
            ))}
            <span className="ml-1 font-mono text-[7px] uppercase tracking-[0.12em] text-white/18">
              color field
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
