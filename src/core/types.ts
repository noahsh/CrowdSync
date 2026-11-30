/**
 * CrowdSync shared contracts.
 * Everything crossing a transport boundary is defined here exactly once.
 */

export const APP_ID = 'crowdsync-stage-v1'
export const PROTOCOL_VERSION = 1 as const
export const ROOM_CODE_LENGTH = 4
export const SYNC_TARGET_MS = 15
export const SHOW_LEAD_MS = 1_500
export const DEFAULT_BPM = 128
export const BPM_MIN = 90
export const BPM_MAX = 160
export const HEARTBEAT_MS = 2_000
export const NODE_TIMEOUT_MS = 9_000
export const SYNC_INTERVAL_MS = 5_000
export const AUDIO_CHUNK_BYTES = 32 * 1024
export const MAX_AUDIO_BYTES = 12 * 1024 * 1024

export type Role = 'host' | 'guest'
export type Zone = 'ALL' | 'LEFT' | 'RIGHT' | 'SUB' | 'WAVE'
export const ZONES: readonly Zone[] = ['ALL', 'LEFT', 'RIGHT', 'SUB', 'WAVE']
export const ZONE_ORDER: readonly Zone[] = ['ALL', 'LEFT', 'RIGHT', 'SUB', 'WAVE']

export type LightMode =
  | 'idle'
  | 'beat-strobe'
  | 'color-wave'
  | 'audio-reactive'
  | 'rainbow-pulse'
  | 'blackout'
  | 'torch'

export interface LightModeDef {
  id: LightMode
  label: string
  hint: string
  accent: string
}

export const LIGHT_MODES: readonly LightModeDef[] = [
  { id: 'beat-strobe', label: 'Beat Strobe', hint: 'Downbeat flash', accent: '#FFFFFF' },
  { id: 'color-wave', label: 'Color Wave', hint: 'Seat-mapped sweep', accent: '#00F0FF' },
  { id: 'audio-reactive', label: 'Audio Reactive', hint: 'Bass energy pulse', accent: '#FF0055' },
  { id: 'rainbow-pulse', label: 'Rainbow Pulse', hint: 'Full spectrum breathe', accent: '#B6FF3C' },
  { id: 'torch', label: 'Torch / Flash', hint: 'Hardware torch fallback', accent: '#FFB800' },
  { id: 'blackout', label: 'Blackout', hint: 'Kill the lights', accent: '#5B6472' },
]

export interface PaletteDef {
  id: string
  name: string
  colors: string[]
}

export const PALETTES: readonly PaletteDef[] = [
  { id: 'neon', name: 'Neon Stage', colors: ['#00F0FF', '#8B5CFF', '#FF0055', '#FFB800'] },
  { id: 'ice', name: 'Ice Rave', colors: ['#00F0FF', '#B6E8FF', '#8B5CFF', '#FFFFFF'] },
  { id: 'heat', name: 'Afterburner', colors: ['#FF0055', '#FF6B00', '#FFB800', '#FFE9A8'] },
  { id: 'acid', name: 'Acid Bloom', colors: ['#B6FF3C', '#00F0FF', '#FF0055', '#F7FF9E'] },
  { id: 'ultra', name: 'Ultraviolet', colors: ['#8B5CFF', '#FF0055', '#00F0FF', '#FFB3D9'] },
]

export const DEFAULT_PALETTE = PALETTES[0].colors
export type TransportMode = 'hybrid' | 'local' | 'p2p'

export type MessageKind =
  | 'HELLO'
  | 'WELCOME'
  | 'SYNC_PING'
  | 'SYNC_PONG'
  | 'SYNC_STATUS'
  | 'SHOW_STATE'
  | 'LIGHT_CUE'
  | 'ZONE_ASSIGN'
  | 'AUDIO_META'
  | 'AUDIO_CHUNK'
  | 'AUDIO_END'
  | 'AUDIO_ACK'
  | 'NODE_STATUS'
  | 'SHOW_ACK'

export interface Envelope<T = unknown> {
  v: typeof PROTOCOL_VERSION
  id: string
  roomId: string
  from: string
  role: Role
  to?: string
  kind: MessageKind
  sentAtPerf: number
  payload: T
}

export interface ShowTrack {
  id: string
  kind: 'synth' | 'upload'
  name: string
  mime?: string
  size?: number
  durationMs?: number
  preset?: string
}

export interface ShowState {
  revision: number
  playing: boolean
  bpm: number
  track: ShowTrack
  /** Synced host-clock ms for beat 0 / sample 0. 0 while stopped. */
  startAtMs: number
  lightMode: LightMode
  palette: string[]
  seatCount: number
  updatedAtMs: number
  updatedBy: string
}

export interface HelloPayload {
  nodeId: string
  role: Role
  label: string
  requestedSeat?: number
  zone?: Zone
  audioUnlocked: boolean
  accuracyMs?: number
}

export interface WelcomePayload {
  hostId: string
  hostLabel: string
  seatIndex: number
  zone: Zone
  seatCount: number
  show: ShowState
  hostNowMs: number
}

export interface SyncPingPayload {
  nonce: string
  t0: number
}

export interface SyncPongPayload {
  nonce: string
  t0: number
  t1: number
  t2: number
}

export interface SyncStatusPayload {
  accuracyMs: number
  rttMs: number
  samples: number
}

export interface LightCuePayload {
  mode: LightMode
  palette: string[]
  atMs: number
}

export interface ZoneAssignPayload {
  assignments: Array<{ nodeId: string; seatIndex: number; zone: Zone }>
  seatCount: number
}

export interface AudioMetaPayload {
  trackId: string
  name: string
  mime: string
  size: number
  chunks: number
  durationMs?: number
}

export interface AudioChunkPayload {
  trackId: string
  index: number
  total: number
  data: string
}

export interface AudioEndPayload {
  trackId: string
}

export interface AudioAckPayload {
  trackId: string
  ok: boolean
  error?: string
}

export interface ShowAckPayload {
  startAtMs: number
  localLeadMs: number
  audioReady: boolean
}

export interface NodeStatusPayload {
  nodeId: string
  seatIndex: number
  zone: Zone
  accuracyMs: number
  rttMs: number
  audioUnlocked: boolean
  lightMode: LightMode
  lightColor: string
  playing: boolean
  showRevision: number
  lastStartAtMs: number
  audioReady: boolean
}

export type AnyPayload =
  | HelloPayload
  | WelcomePayload
  | SyncPingPayload
  | SyncPongPayload
  | SyncStatusPayload
  | ShowState
  | LightCuePayload
  | ZoneAssignPayload
  | AudioMetaPayload
  | AudioChunkPayload
  | AudioEndPayload
  | AudioAckPayload
  | NodeStatusPayload
  | ShowAckPayload

/* ─────────────────────────────  Session state  ───────────────────────────── */

export type NodeConnection = 'local' | 'p2p' | 'hybrid'

export interface NodeInfo {
  nodeId: string
  label: string
  seatIndex: number
  zone: Zone
  accuracyMs: number
  rttMs: number
  audioUnlocked: boolean
  audioReady: boolean
  lightMode: LightMode
  lightColor: string
  playing: boolean
  showRevision: number
  lastStartAtMs: number
  lastSeenMs: number
  joinedAtMs: number
  connectedVia: NodeConnection
  requestedSeat?: number
}

export interface TransferState {
  trackId: string
  name: string
  totalChunks: number
  chunksSent: number
  percent: number
  readyPeers: number
  totalPeers: number
  active: boolean
  bytes: number
}

export interface LogEntry {
  id: number
  at: number
  level: 'info' | 'warn' | 'error' | 'cue'
  text: string
}

export interface HostAudioSnapshot {
  contextState: 'uninitialized' | AudioContextState
  unlocked: boolean
  playing: boolean
  trackReady: boolean
  transfer: TransferState | null
  decodedPeers: number
  guestPeers: number
  analyserBass: number
}

export interface HostSnapshot {
  role: 'host'
  status: 'boot' | 'ready' | 'error'
  roomId: string
  nodeId: string
  hostId: string
  transportMode: TransportMode
  transportDetail: { local: boolean; p2p: boolean }
  nodes: NodeInfo[]
  show: ShowState
  avgAccuracyMs: number | null
  avgRttMs: number | null
  audio: HostAudioSnapshot
  qrUrl: string
  log: LogEntry[]
  error?: string
}

export interface GuestLightSnapshot {
  mode: LightMode
  color: string
  phase: number
  flash: boolean
  torch: 'off' | 'on' | 'fallback' | 'pending'
  bass: number
  seatIndex: number
  seatCount: number
}

export interface GuestAudioSnapshot {
  contextState: 'uninitialized' | AudioContextState
  unlocked: boolean
  playing: boolean
  bufferReady: boolean
  transferPercent: number | null
  lastStartAtMs: number
  lastLocalLeadMs: number
}

export interface GuestSyncSnapshot {
  offsetMs: number
  accuracyMs: number
  rttMs: number
  samples: number
}

export interface GuestSnapshot {
  role: 'guest'
  status: 'connecting' | 'discovering' | 'syncing' | 'locked' | 'error'
  roomId: string
  nodeId: string
  hostId: string | null
  hostPresent: boolean
  seatIndex: number
  zone: Zone
  totalNodes: number
  sync: GuestSyncSnapshot
  unlocked: boolean
  playing: boolean
  show: ShowState
  audio: GuestAudioSnapshot
  light: GuestLightSnapshot
  wakeLock: boolean
  transportMode: TransportMode
  transportDetail: { local: boolean; p2p: boolean }
  log: LogEntry[]
  error?: string
}

/** Debug surface used by the simulator HUD and Playwright. */
export interface CrowdSyncDebug {
  role: Role
  roomId: string
  nodeId: string
  version: 1
  getSnapshot: () => HostSnapshot | GuestSnapshot
  getClock: () => {
    offsetMs: number
    accuracyMs: number
    rttMs: number
    samples: number
    syncedNowMs: number
    localNowMs: number
    hostNowMs: number | null
  }
  getLight: () => GuestLightSnapshot | null
}

declare global {
  interface Window {
    __CROWDSYNC__?: CrowdSyncDebug
  }
}
