/**
 * karaoke-mvp v10.0 Gold Edition — TypeScript Protocol & Domain Definitions
 */

export type RoomVibe = 'gold' | 'club' | 'lounge' | 'arena' | 'retro' | 'neon-sunset' | 'emerald-vip' | 'christmas' | 'colombia';
export type McStyle = 'toast' | 'roast' | 'hype';
export type PerformanceMode = 'single' | 'duet' | 'multi';
export type DuetPart = 'A' | 'B' | 'ALL';
export type LightCue = 'off' | 'warm' | 'party' | 'spotlight' | 'cozy';
export type TriviaCategory = 'party' | 'music';
export type ScoringStatus = 'unscored' | 'unscored-cozy' | 'legacy-unverified' | 'measured';

export type ClientMessageType =
  | 'PING'
  | 'HOST_CREATE_ROOM'
  | 'GUEST_JOIN'
  | 'STAGE_JOIN'
  | 'SAVE_PROFILE'
  | 'PHONE_MIC_UPDATE'
  | 'PHONE_MIC_SIGNAL'
  | 'QUEUE_SONG'
  | 'QUEUE_MYSTERY'
  | 'START_MEDLEY'
  | 'IMPORT_PLAYLIST'
  | 'REMOVE_QUEUED_SONG'
  | 'PLAYBACK_UPDATE'
  | 'ADVANCE_SONG'
  | 'SONG_WRAPUP'
  | 'REACTION_BURST'
  | 'SET_VIBE'
  | 'SET_LIGHT_CUE'
  | 'TOGGLE_APPROVAL'
  | 'APPROVE_SONG'
  | 'REJECT_SONG'
  | 'VOTE_SKIP'
  | 'TOGGLE_MC_STYLE'
  | 'TOGGLE_BLIND_AUDITION'
  | 'TURN_CHAIR'
  | 'TOGGLE_HOT_POTATO'
  | 'SPIN_HOT_POTATO'
  | 'TOGGLE_ACAPPELLA'
  | 'TOGGLE_SIP'
  | 'TOGGLE_BILINGUAL'
  | 'TOGGLE_CROWD_EVENTS'
  | 'TOGGLE_COZY_MODE'
  | 'SET_ENCORE_SETTINGS'
  | 'SET_GIFT_MODE'
  | 'REVEAL_GIFT'
  | 'ADD_GIFT_SONG'
  | 'CLEAR_GIFT_QUEUE'
  | 'REVEAL_GIFT_QUEUE'
  | 'CROWD_EVENT'
  | 'ROLE_SWAP'
  | 'BATTLE_VOTE'
  | 'RHYTHM_HIT'
  | 'CHOIR_SWELL'
  | 'SEND_DEDICATION'
  | 'ADD_MADLIB'
  | 'CLEAR_MADLIBS'
  | 'CALLOUT_PROMPT'
  | 'START_LYRIC_CHALLENGE'
  | 'SUBMIT_LYRIC_ANSWER'
  | 'END_LYRIC_CHALLENGE'
  | 'START_TRIVIA_ROUND'
  | 'SUBMIT_TRIVIA_ANSWER'
  | 'END_TRIVIA_ROUND'
  | 'MOVE_QUEUE_ITEM'
  | 'PASS_TURN'
  | 'HOLD_INTERMISSION';

export interface ClientMessageBase {
  sessionToken?: string;
}

export interface VocalRangeSnapshot {
  lowHz: number;
  highHz: number;
  sampleCount: number;
  updatedAt?: string;
}

export interface PlaylistSongRequest {
  songId?: string;
  libraryId?: string;
  lrcText?: string;
  title?: string;
  artist?: string;
  customLyrics?: string;
  singerName?: string;
  mode?: PerformanceMode;
  partnerName?: string;
  dedication?: string;
  team?: string;
}

export type ClientMessage =
  | (ClientMessageBase & { type: 'PING'; ts?: string | number })
  | (ClientMessageBase & { type: 'HOST_CREATE_ROOM'; code?: string })
  | (ClientMessageBase & { type: 'GUEST_JOIN'; code: string; guestId?: string; name?: string; avatar?: string; badgeColor?: string })
  | (ClientMessageBase & { type: 'STAGE_JOIN'; code: string })
  | (ClientMessageBase & { type: 'SAVE_PROFILE'; displayName?: string; avatar?: string; badgeColor?: string; preferredTempo?: number; preferredKey?: number; favorites?: string[]; vocalRange?: VocalRangeSnapshot | null })
  | (ClientMessageBase & { type: 'PHONE_MIC_UPDATE'; active: boolean; level: number; pitchHz: number })
  | (ClientMessageBase & { type: 'PHONE_MIC_SIGNAL'; guestId?: string; signal: PhoneMicSignal })
  | (ClientMessageBase & PlaylistSongRequest & { type: 'QUEUE_SONG' })
  | (ClientMessageBase & { type: 'QUEUE_MYSTERY'; singerName?: string })
  | (ClientMessageBase & { type: 'START_MEDLEY'; teamA?: string; teamB?: string })
  | (ClientMessageBase & { type: 'IMPORT_PLAYLIST'; songs: PlaylistSongRequest[] })
  | (ClientMessageBase & { type: 'REMOVE_QUEUED_SONG'; queueId: string })
  | (ClientMessageBase & { type: 'MOVE_QUEUE_ITEM'; queueId: string; direction?: 'up' | 'down' })
  | (ClientMessageBase & { type: 'PASS_TURN' })
  | (ClientMessageBase & { type: 'HOLD_INTERMISSION'; seconds?: number })
  | (ClientMessageBase & { type: 'PLAYBACK_UPDATE'; revision?: number; isPlaying?: boolean; positionSec?: number; durationSec?: number })
  | (ClientMessageBase & { type: 'ADVANCE_SONG'; skipRecord?: boolean })
  | (ClientMessageBase & { type: 'SONG_WRAPUP'; score?: number; hype?: number; pitchAccuracy?: number; pitchSamplesTotal?: number; pitchSamplesHit?: number; heatmap?: Array<number | null>; vocalTwin?: { name?: string; matchPct?: number } | null })
  | (ClientMessageBase & { type: 'REACTION_BURST'; emoji?: string; from?: string })
  | (ClientMessageBase & { type: 'SET_VIBE'; vibe: RoomVibe })
  | (ClientMessageBase & { type: 'SET_LIGHT_CUE'; cue: LightCue })
  | (ClientMessageBase & { type: 'TOGGLE_APPROVAL'; enabled?: boolean })
  | (ClientMessageBase & { type: 'APPROVE_SONG'; queueId: string })
  | (ClientMessageBase & { type: 'REJECT_SONG'; queueId: string })
  | (ClientMessageBase & { type: 'VOTE_SKIP' })
  | (ClientMessageBase & { type: 'TOGGLE_MC_STYLE'; style?: McStyle })
  | (ClientMessageBase & { type: 'TOGGLE_BLIND_AUDITION'; enabled?: boolean })
  | (ClientMessageBase & { type: 'TURN_CHAIR'; name?: string })
  | (ClientMessageBase & { type: 'TOGGLE_HOT_POTATO'; enabled?: boolean })
  | (ClientMessageBase & { type: 'SPIN_HOT_POTATO' })
  | (ClientMessageBase & { type: 'TOGGLE_ACAPPELLA'; enabled?: boolean })
  | (ClientMessageBase & { type: 'TOGGLE_SIP'; enabled?: boolean })
  | (ClientMessageBase & { type: 'TOGGLE_BILINGUAL'; enabled?: boolean })
  | (ClientMessageBase & { type: 'TOGGLE_CROWD_EVENTS'; enabled?: boolean })
  | (ClientMessageBase & { type: 'TOGGLE_COZY_MODE'; enabled?: boolean })
  | (ClientMessageBase & { type: 'SET_ENCORE_SETTINGS'; enabled?: boolean; difficulty?: 'Easy' | 'Normal' | 'Expert'; tapMode?: boolean })
  | (ClientMessageBase & { type: 'SET_GIFT_MODE'; enabled?: boolean; honoreeName?: string; honoreeAvatar?: string; welcome?: string; dedication?: string; countdownSec?: 0 | 5 | 10 | 15 })
  | (ClientMessageBase & { type: 'REVEAL_GIFT' })
  | (ClientMessageBase & { type: 'ADD_GIFT_SONG'; songId?: string; libraryId?: string; partnerName?: string; mode?: 'single' | 'duet'; dedication?: string })
  | (ClientMessageBase & { type: 'CLEAR_GIFT_QUEUE' })
  | (ClientMessageBase & { type: 'REVEAL_GIFT_QUEUE' })
  | (ClientMessageBase & { type: 'CROWD_EVENT'; event: CrowdEventType; from?: string; payload?: Record<string, unknown> | null })
  | (ClientMessageBase & { type: 'ROLE_SWAP' })
  | (ClientMessageBase & { type: 'BATTLE_VOTE'; team: 'A' | 'B' })
  | (ClientMessageBase & { type: 'RHYTHM_HIT'; instrument: 'tambourine' | 'clap' | 'cowbell' })
  | (ClientMessageBase & { type: 'CHOIR_SWELL' })
  | (ClientMessageBase & { type: 'SEND_DEDICATION'; text: string; from?: string })
  | (ClientMessageBase & { type: 'ADD_MADLIB'; target: string; replacement: string })
  | (ClientMessageBase & { type: 'CLEAR_MADLIBS' })
  | (ClientMessageBase & { type: 'CALLOUT_PROMPT'; prompt: string })
  | (ClientMessageBase & { type: 'START_LYRIC_CHALLENGE'; songId?: string; durationSec?: number })
  | (ClientMessageBase & { type: 'SUBMIT_LYRIC_ANSWER'; roundId: string; choiceIndex: number })
  | (ClientMessageBase & { type: 'END_LYRIC_CHALLENGE' })
  | (ClientMessageBase & { type: 'START_TRIVIA_ROUND'; questionIndex?: number; durationSec?: number; category?: TriviaCategory })
  | (ClientMessageBase & { type: 'SUBMIT_TRIVIA_ANSWER'; roundId: string; choiceIndex: number })
  | (ClientMessageBase & { type: 'END_TRIVIA_ROUND' });

export interface LyricWord {
  time: number;
  text: string;
}

export type CrowdEventType =
  | 'FIRE'
  | 'AIRHORN'
  | 'BLACKOUT'
  | 'MIRROR'
  | 'SPEED_UP'
  | 'CHIPMUNK'
  | 'JOIN_STAGE'
  | 'RADIO_EDIT'
  | 'MADLIB'
  | 'ROLE_SWAP'
  | 'CHAIR_TURN'
  | 'AIR_GUITAR';

export interface LyricLine {
  time: number;
  part: DuetPart;
  targetHz: number;
  text: string;
  words?: LyricWord[];
  phonetic?: string;
  translation?: string;
}

export interface CatalogSong {
  id: string;
  title: string;
  artist: string;
  genre: string;
  bpm: number;
  beatStyle: 'Pop' | 'Lo-Fi' | '80s Synth';
  durationSec: number;
  duetFriendly: boolean;
  bilingual: boolean;
  language?: string;
  difficulty?: string;
  lines: LyricLine[];
}

export interface QueuedSong extends CatalogSong {
  queueId: string;
  guestId: string;
  singerName: string;
  singerAvatar: string;
  partnerName: string;
  mode: PerformanceMode;
  dedication: string;
  mystery: boolean;
  team?: 'A' | 'B' | null;
  autoApproved: boolean;
  isLocalMedia?: boolean;
  mediaType?: 'audio' | 'video';
  mediaUrl?: string | null;
  cdgUrl?: string | null;
  hasCdg?: boolean;
  hasLrc?: boolean;
  ext?: string;
  mimeType?: string;
  sizeBytes?: number;
  queuedAt: string;
}

export interface GuestProfile {
  guestId: string;
  displayName: string;
  avatar?: string;
  badgeColor?: string;
  favorites: string[];
  preferredTempo: number;
  preferredKey: number;
  vocalRange: VocalRangeSnapshot | null;
  songsQueued: number;
  updatedAt: string;
}

export interface GuestSession {
  guestId: string;
  name: string;
  avatar?: string;
  badgeColor?: string;
  points: number;
  lastFxAt: number;
  sabotagesUsed: number;
  hypeSent: number;
  joinedAt: string;
  online: boolean;
}

export interface PerformanceWrapup {
  queueId: string;
  roomCode?: string;
  title: string;
  artist: string;
  singerName: string;
  singerAvatar?: string;
  partnerName: string;
  mode: PerformanceMode;
  dedication: string;
  score: number | null;
  hype: number;
  pitchAccuracy: number | null;
  measuredVocalScore: number | null;
  pitchSamplesTotal: number;
  pitchSamplesHit: number;
  heatmap: Array<number | null>;
  vocalTwin: { name: string; matchPct: number } | null;
  scoringStatus: ScoringStatus;
  autoEncore: boolean;
  mcLine: string;
  completedAt: string;
}

export interface RoomSettings {
  approvalRequired: boolean;
  mcStyle: McStyle;
  blindAudition: boolean;
  hotPotato: boolean;
  acappella: boolean;
  sipCue: boolean;
  bilingual: boolean;
  crowdEventsEnabled: boolean;
  cozyMode: boolean;
  lightCue: LightCue;
  encore: { enabled: boolean; difficulty: 'Easy' | 'Normal' | 'Expert'; tapMode: boolean };
}

export interface GiftState {
  enabled: boolean;
  revealed: boolean;
  honoreeName: string;
  honoreeAvatar: string;
  welcome: string;
  dedication: string;
  countdownSec: number;
  countdownEndsAt: number;
}

export interface RoomState {
  code: string;
  createdAt: string;
  vibe: RoomVibe;
  settings: RoomSettings;
  gift: GiftState;
  guests: Record<string, GuestSession>;
  queue: QueuedSong[];
  pendingQueue: QueuedSong[];
  nowPlaying: QueuedSong | null;
  playback: PlaybackState;
  history: PerformanceWrapup[];
  madLibs: Array<{ id: string; target: string; replacement: string; by: string }>;
  dedications: Array<{ id: string; from: string; text: string; sentAt: string }>;
  skipVotes: string[];
  chairsTurned: string[];
  choirSwell: number;
  hype: number;
  hotPotatoHolder: { guestId: string; name: string; assignedAt: number } | null;
  battleVotes: { teamA: number; teamB: number };
  bracket: {
    round: number;
    contenders: Array<{ singerName: string; song: string; score: number }>;
    matchups?: Array<{
      seedA: { singerName: string; song: string; score: number } | null;
      seedB: { singerName: string; song: string; score: number } | null;
    }>;
    winner: { singerName: string; song: string; score: number } | null;
  };
  lastCallout: { prompt: string; at: number } | null;
  lastWrapup: PerformanceWrapup | null;
  lyricChallenge: LyricChallenge | null;
  triviaChallenge: TriviaChallenge | null;
}

export interface LyricChallenge {
  roundId: string;
  sourceTitle: string;
  prompt: string;
  choices: string[];
  endsAt: number;
  answeredCount: number;
}

export interface TriviaChallenge {
  roundId: string;
  category: TriviaCategory;
  question: string;
  choices: string[];
  endsAt: number;
  answeredCount: number;
}

export interface PlaybackState {
  revision: number;
  trackId: string | null;
  queueId: string | null;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
  updatedAt: number;
}

export interface PhoneMicState {
  guestId: string;
  name: string;
  active: boolean;
  level: number;
  pitchHz: number;
  receivedAt: number;
}

export type PhoneMicSignalKind = 'offer' | 'answer' | 'candidate' | 'stop';

export interface PhoneMicSignal {
  kind: PhoneMicSignalKind;
  description?: { type?: string; sdp?: string };
  candidate?: Record<string, unknown> | null;
}

export interface MusicTrack extends CatalogSong {
  id: string;
  mediaType: 'audio' | 'video';
  mediaUrl: string;
  streamUrl: string;
  cdgUrl: string | null;
  hasCdg: boolean;
  hasLrc: boolean;
  ext: string;
  mimeType: string;
  sizeBytes: number;
}

export interface MusicLibraryResponse {
  service: 'sundayroom-music';
  version: string;
  source: 'host-local';
  updatedAt: number;
  count: number;
  totalCount: number;
  genres: string[];
  capabilities: {
    rangeStreaming: boolean;
    lrcLyrics: boolean;
    cdgGraphics: boolean;
    browserPreview: boolean;
    appleTVStage: boolean;
  };
  tracks: MusicTrack[];
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  activeRooms: number;
  uptimeSec: number;
  lanIp: string;
  hostname: string;
  mdnsHost: string;
  roomCodes: string[];
  guestOrigin?: string | null;
  httpsPort?: number;
  localLibraryCount?: number;
  hallOfFameCount?: number;
  ytDlpAvailable?: boolean;
}

export interface CapabilitiesResponse {
  version: string;
  capabilities: {
    roomSessions: boolean;
    fairQueue: boolean;
    hostApproval: boolean;
    localLibrary: boolean;
    cdgPlayback: boolean;
    musicLibrary: boolean;
    appleTVStage: boolean;
    experimentalMediaJobs: boolean;
    downloader: boolean;
    downloaderAvailable: boolean;
    stemSeparation: boolean;
    smartHomeLightWebhookConfigured: boolean;
    importedTrackPitchShift: boolean;
    validatedVocalTwin: boolean;
    rawAudioStorage: boolean;
  };
}

export interface StemJobResponse {
  jobId: string;
  filename: string;
  status: 'processing' | 'ready' | 'error';
  engine: 'demucs' | 'mid-side-dsp' | null;
  vocalsUrl: string | null;
  instrumentalUrl: string | null;
  error: string | null;
  createdAt: string;
}
