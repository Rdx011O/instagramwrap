export interface VirtualFile {
  path: string;
  readText: () => Promise<string>;
}

export interface RawMessage {
  sender_name?: string;
  timestamp_ms?: number;
  content?: string;
  type?: string;
  is_geoblocked_for_viewer?: boolean;
  share?: unknown;
  photos?: unknown[];
  videos?: unknown[];
  audio_files?: unknown[];
  reactions?: Array<{ reaction?: string; actor?: string }>;
}

export interface RawMessageThread {
  participants?: Array<{ name?: string }>;
  messages?: RawMessage[];
  title?: string;
  is_still_participant?: boolean;
  thread_path?: string;
}

export interface MessageReaction {
  reaction: string;
  actor: string;
}

export interface ParsedMessage {
  senderName: string;
  timestampMs: number;
  content?: string;
  isSystemMediaAction: boolean;
  hasShare: boolean;
  hasAudio: boolean;
  reactions: MessageReaction[];
}

export interface ParsedThread {
  folderId: string;
  title: string;
  participants: string[];
  isGroup: boolean;
  messages: ParsedMessage[];
}

export interface DatedAccountEvent {
  account: string;
  timestampMs: number;
}

export interface ParsedArchive {
  sourceLabel: string;
  isDemo: boolean;
  selfNameCandidates: string[];
  detectedSelfName: string;
  threads: ParsedThread[];
  likes: DatedAccountEvent[];
  comments: DatedAccountEvent[];
  storyLikes: number[];
  storyPolls: number[];
  storySliders: number[];
  followers: string[] | null;
  following: string[] | null;
  postsViewed: number[] | null;
  videosWatched: number[] | null;
  savedPosts: number[] | null;
  availableYears: number[];
  defaultYear: number;
  presentDatasets: {
    messages: boolean;
    likes: boolean;
    comments: boolean;
    stories: boolean;
    connections: boolean;
    watchHistory: boolean;
  };
}

export interface ContactRank {
  name: string;
  threadTitle: string;
  isGroup: boolean;
  totalMessages: number;
  sentByYou: number;
  receivedFromThem: number;
  sharesSent: number;
}

export interface WordRank {
  word: string;
  count: number;
}

export interface EmojiRank {
  emoji: string;
  count: number;
}

export interface AccountRank {
  account: string;
  count: number;
}

export interface StreakResult {
  days: number;
  startDate: string | null;
  endDate: string | null;
  activeDays: number;
}

export interface ChronotypeInfo {
  label: string;
  emoji: string;
  description: string;
  peakHour: number;
}

export interface MessagesSummary {
  totalSent: number;
  totalReceived: number;
  sharesSent: number;
  sharesReceived: number;
  topShareRecipient: { name: string; count: number } | null;
  voiceNotesSent: number;
  reactionsGiven: number;
  topReactionEmoji: EmojiRank | null;
  topDirectContacts: ContactRank[];
  topAllContacts: ContactRank[];
  groupThreadsCount: number;
  hourlyBins: number[]; // length 24
  chronotype: ChronotypeInfo;
  dailyCounts: Record<string, number>; // YYYY-MM-DD -> count
  monthlyBins: number[]; // length 12
  peakDay: { date: string; count: number } | null;
  peakMonth: { monthIndex: number; count: number } | null;
  streak: StreakResult;
  topWords: WordRank[];
  topEmojis: EmojiRank[];
  topEmoji: EmojiRank | null;
}

export interface LikesSummary {
  totalLikes: number;
  topAccounts: AccountRank[];
}

export interface CommentsSummary {
  totalComments: number;
  topAccount: AccountRank | null;
  topAccounts: AccountRank[];
}

export interface StorySummary {
  storyLikes: number;
  pollVotes: number;
  sliderInteractions: number;
  totalInteractions: number;
}

export interface ConnectionsSummary {
  followersCount: number;
  followingCount: number;
  notFollowingBackCount: number;
  notFollowingBackPreview: string[];
  mutualCount: number;
}

export interface WatchSummary {
  postsViewed: number;
  videosWatched: number;
  savedPostsCount: number | null;
  usedAllTimeFallback: boolean;
  fallbackYearsNote?: string;
}

export interface PersonalityArchetype {
  title: string;
  subtitle: string;
  badge: string;
  accentColor: string;
  highlights: Array<{ label: string; value: string }>;
}

export interface WrappedReport {
  year: number;
  previousYear: number | null;
  yoyMessagesDeltaPct: number | null;
  selfName: string;
  isDemo: boolean;
  messages: MessagesSummary | null;
  likes: LikesSummary | null;
  comments: CommentsSummary | null;
  stories: StorySummary | null;
  connections: ConnectionsSummary | null;
  watch: WatchSummary | null;
  personality: PersonalityArchetype;
}
