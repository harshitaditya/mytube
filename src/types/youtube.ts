export interface VideoItem {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  channelId: string;
  channelTitle: string;
  channelAvatarUrl?: string;
  publishedAt: string;
  durationIso?: string;
  durationSeconds?: number;
  viewCount?: number;
  likeCount?: number;
  liveBroadcastContent?: "live" | "upcoming" | "none";
  embeddable?: boolean;
  blockedRegions?: string[];
  allowedRegions?: string[];
  reasonLabel?: string;
  rank?: number;
  sourceCountry?: string;
}

export interface ChannelItem {
  id: string;
  title: string;
  description: string;
  customUrl?: string;
  thumbnailUrl: string;
  bannerUrl?: string;
  subscriberCount?: number;
  videoCount?: number;
  viewCount?: number;
  uploadsPlaylistId?: string;
}

export interface PlaylistItem {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  channelId: string;
  channelTitle: string;
  itemCount?: number;
}

export interface UnslopSettings {
  hideShorts: boolean;
  hideClickbait: boolean;
  hideRegionBlocked: boolean;
  focusMode: boolean;
  pauseHistory: boolean;
  longFormOnly: boolean;
}

export interface RegionPreference {
  country: string;
  indiaState: string;
}

export interface CountryOption {
  code: string;
  name: string;
  defaultLanguage: string;
}

export interface IndiaStateOption {
  code: string;
  name: string;
  language: string;
  keyword: string;
}

export interface CategoryOption {
  id: string;
  label: string;
  searchKeyword: string;
}

export interface FollowedChannel {
  id: string;
  title: string;
  thumbnailUrl: string;
  followedAt: string;
}

export interface BlockedChannel {
  id: string;
  title: string;
  blockedAt: string;
}

export interface AiChapter {
  time: string;
  seconds: number;
  label: string;
}

export interface AiVerdict {
  rating: "Worth Watching" | "Mixed / Skimmable" | "Clickbait / Fluff";
  deliversOnTitle: string;
  pacingNote: string;
  bestFor: string;
}

export interface AiNoteSection {
  time: string;
  seconds: number;
  heading: string;
  bullets: string[];
}

export interface AiStudyNotes {
  title: string;
  overview: string;
  keyConcepts: string[];
  sections: AiNoteSection[];
  takeaways: string[];
}

export interface AiQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  time?: string;
  seconds?: number;
}

export interface AiQuizData {
  quizTitle: string;
  questions: AiQuizQuestion[];
}

export interface AiStructuredPoint {
  lead?: string;
  detail: string;
  time?: string;
  seconds?: number;
}

export interface AiStructuredSection {
  title: string;
  time?: string;
  seconds?: number;
  points: AiStructuredPoint[];
  codeOrQuote?: string;
}

export interface AiCitedMoment {
  time: string;
  seconds: number;
  label: string;
}

export interface AiDiagramNode {
  id: string;
  label: string;
  shape?: "start" | "process" | "decision" | "end";
  time?: string;
  seconds?: number;
}

export interface AiDiagramEdge {
  from: string;
  to: string;
  label?: string;
}

export interface AiDiagramData {
  title: string;
  diagramType: "flowchart" | "sequence" | "architecture" | "timeline" | "mindmap";
  direction?: "TD" | "LR";
  mermaid: string;
  nodes?: AiDiagramNode[];
  edges?: AiDiagramEdge[];
}

export interface AiStructuredAnswer {
  directAnswer: string;
  sourceLabel?: string;
  diagram?: AiDiagramData;
  sections: AiStructuredSection[];
  citedMoments: AiCitedMoment[];
  notMentioned?: string;
  followUps: string[];
}

export interface AiChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  structured?: AiStructuredAnswer;
  createdAt: string;
  fromMetadataFallback?: boolean;
  quotaFallback?: boolean;
}
