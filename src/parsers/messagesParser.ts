import type {
  ChronotypeInfo,
  ContactRank,
  EmojiRank,
  MessageReaction,
  MessagesSummary,
  ParsedMessage,
  ParsedThread,
  RawMessageThread,
  StreakResult,
  VirtualFile,
  WordRank,
} from '../types';
import {
  decodeMetaPayload,
  decodeMetaString,
  formatLocalDateKey,
  normalizeArchivePath,
} from '../utils/encoding';
import { safeParseJson } from '../utils/archiveLoader';

const SYSTEM_CONTENT_PATTERNS = [
  /^you sent an attachment\.?$/i,
  /^.+ sent an attachment\.?$/i,
  /^liked a message$/i,
  /^.+ liked a message$/i,
  /^reacted .+ to your message\s*$/i,
  /^you reacted .+ to .+$/i,
  /^.+ missed a (video|audio) (chat|call)\.?$/i,
  /^you missed a (video|audio) (chat|call)\.?$/i,
  /^.+ started a (video|audio) (chat|call)\.?$/i,
  /^you started a (video|audio) (chat|call)\.?$/i,
  /^.+ named the group .+\.?$/i,
  /^.+ changed the group photo\.?$/i,
  /^.+ changed the theme to .+\.?$/i,
];

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'your', 'yours', 'that',
  'this', 'with', 'have', 'has', 'had', 'from', 'they', 'them', 'their',
  'theirs', 'will', 'would', 'could', 'should', 'there', 'here', 'what',
  'when', 'where', 'which', 'while', 'about', 'into', 'more', 'some', 'than',
  'then', 'these', 'those', 'been', 'being', 'does', 'did', 'doing', 'done',
  'just', 'very', 'also', 'only', 'even', 'still', 'much', 'here', 'know',
  'she', 'her', 'hers', 'his', 'him', 'our', 'ours', 'who', 'whom', 'whose',
  'can', 'cant', "can't", 'dont', "don't", 'didnt', "didn't", 'doesnt',
  "doesn't", 'isnt', "isn't", 'wasnt', "wasn't", 'werent', "weren't", 'wont',
  "won't", 'wouldnt', "wouldn't", 'shouldnt', "shouldn't", 'couldnt',
  "couldn't", 'ive', "i've", 'youre', "you're", 'youve', "you've", 'youll',
  "you'll", 'theyre', "they're", 'thats', "that's", 'theres', "there's",
  'whats', "what's", 'hes', "he's", 'shes', "she's", 'its', "it's", 'were',
  'was', 'out', 'off', 'too', 'all', 'any', 'both', 'each', 'few', 'most',
  'other', 'such', 'own', 'same', 'now', 'way', 'how', 'why', 'yes', 'yeah',
  'yep', 'nope', 'nah', 'okay', 'oke', 'okey', 'got', 'get', 'gets', 'getting',
  'one', 'two', 'see', 'saw', 'seen', 'make', 'made', 'like', 'well', 'back',
  'over', 'after', 'before', 'again', 'because', 'though', 'although', 'until',
  'unless', 'since', 'really', 'actually', 'maybe', 'probably', 'going',
  'gonna', 'wanna', 'want', 'need', 'think', 'thought', 'said', 'say', 'says',
  'look', 'come', 'came', 'take', 'took', 'give', 'gave', 'tell', 'told',
  'let', 'put', 'mean', 'feel', 'keep', 'sent', 'attachment', 'message',
  'http', 'https', 'www', 'com', 'instagram', 'reel', 'reels',
]);

function extractThreadFolderId(filePath: string): string {
  const norm = normalizeArchivePath(filePath);
  const match = norm.match(/(?:^|\/)inbox\/([^/]+)\/message_\d+\.json$/i);
  if (match && match[1]) {
    return match[1];
  }
  const parts = norm.split('/');
  return parts.length >= 2 ? parts[parts.length - 2] : norm;
}

function isSystemActionContent(text: string | undefined): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  return SYSTEM_CONTENT_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export async function parsePersonalInfoNames(
  files: VirtualFile[]
): Promise<string[]> {
  const names: string[] = [];
  for (const file of files) {
    const raw = await safeParseJson<Record<string, unknown>>(file);
    if (!raw) continue;
    const decoded = decodeMetaPayload(raw);
    const profileUser = decoded.profile_user;
    if (Array.isArray(profileUser)) {
      for (const entry of profileUser) {
        if (entry && typeof entry === 'object') {
          const mapData = (entry as Record<string, unknown>).string_map_data as
            | Record<string, { value?: string }>
            | undefined;
          if (mapData) {
            for (const key of ['Name', 'Username']) {
              const val = mapData[key]?.value?.trim();
              if (val) names.push(val);
            }
          }
        }
      }
    }
  }
  return names;
}

export async function parseMessageThreads(
  messageFiles: VirtualFile[],
  personalInfoNames: string[] = []
): Promise<{
  threads: ParsedThread[];
  detectedSelfName: string;
  selfNameCandidates: string[];
}> {
  const folderMap = new Map<
    string,
    {
      title: string;
      participants: Set<string>;
      messages: ParsedMessage[];
    }
  >();

  for (const file of messageFiles) {
    const raw = await safeParseJson<RawMessageThread>(file);
    if (!raw || !Array.isArray(raw.messages)) continue;

    const decoded = decodeMetaPayload(raw);
    const folderId = extractThreadFolderId(file.path);

    let bucket = folderMap.get(folderId);
    if (!bucket) {
      bucket = {
        title: decoded.title?.trim() || folderId,
        participants: new Set<string>(),
        messages: [],
      };
      folderMap.set(folderId, bucket);
    }

    if (decoded.title?.trim()) {
      bucket.title = decoded.title.trim();
    }

    if (Array.isArray(decoded.participants)) {
      for (const p of decoded.participants) {
        const name = p?.name?.trim();
        if (name) bucket.participants.add(name);
      }
    }

    for (const msg of decoded.messages ?? []) {
      const senderName = msg.sender_name?.trim();
      const timestampMs = msg.timestamp_ms;
      if (!senderName || typeof timestampMs !== 'number' || !Number.isFinite(timestampMs)) {
        continue;
      }
      bucket.participants.add(senderName);

      const content =
        typeof msg.content === 'string' && msg.content.trim().length > 0
          ? msg.content
          : undefined;

      const reactions: MessageReaction[] = Array.isArray(msg.reactions)
        ? msg.reactions
            .filter(
              (r): r is { reaction: string; actor?: string } =>
                typeof r?.reaction === 'string' && r.reaction.trim().length > 0
            )
            .map((r) => ({
              reaction: r.reaction.trim(),
              actor: (r.actor ?? '').trim(),
            }))
        : [];

      bucket.messages.push({
        senderName,
        timestampMs,
        content,
        isSystemMediaAction: isSystemActionContent(content),
        hasShare: Boolean(msg.share),
        hasAudio: Array.isArray(msg.audio_files) && msg.audio_files.length > 0,
        reactions,
      });
    }
  }

  const threads: ParsedThread[] = [];
  const participantThreadCounts = new Map<string, number>();
  const senderMessageCounts = new Map<string, number>();

  for (const [folderId, data] of folderMap.entries()) {
    const participants = Array.from(data.participants);
    // Group if >2 participants, or if title doesn't match the sole other participant when >2
    const isGroup = participants.length > 2;

    for (const p of participants) {
      participantThreadCounts.set(p, (participantThreadCounts.get(p) ?? 0) + 1);
    }
    for (const m of data.messages) {
      senderMessageCounts.set(
        m.senderName,
        (senderMessageCounts.get(m.senderName) ?? 0) + 1
      );
    }

    threads.push({
      folderId,
      title: decodeMetaString(data.title),
      participants,
      isGroup,
      messages: data.messages,
    });
  }

  // Rank self candidates by how many threads they appear in, breaking ties by total sent messages
  const candidates = Array.from(participantThreadCounts.keys()).sort((a, b) => {
    const threadDiff =
      (participantThreadCounts.get(b) ?? 0) -
      (participantThreadCounts.get(a) ?? 0);
    if (threadDiff !== 0) return threadDiff;
    return (senderMessageCounts.get(b) ?? 0) - (senderMessageCounts.get(a) ?? 0);
  });

  let detectedSelfName = candidates[0] ?? 'You';

  // Prefer an exact match from personal_information.json if present in the message participants
  for (const infoName of personalInfoNames) {
    const match = candidates.find(
      (c) => c.toLowerCase() === infoName.toLowerCase()
    );
    if (match) {
      detectedSelfName = match;
      break;
    }
  }

  return {
    threads,
    detectedSelfName,
    selfNameCandidates: candidates.slice(0, 12),
  };
}

export function classifyChronotype(peakHour: number): ChronotypeInfo {
  if (peakHour >= 0 && peakHour < 5) {
    return {
      label: 'Night Owl',
      emoji: '🦉',
      description: 'Your DMs come alive after midnight while everyone else sleeps.',
      peakHour,
    };
  }
  if (peakHour >= 5 && peakHour < 9) {
    return {
      label: 'Early Bird',
      emoji: '🌅',
      description: 'First up, first in the inbox. Morning light fuels your chats.',
      peakHour,
    };
  }
  if (peakHour >= 9 && peakHour < 12) {
    return {
      label: 'Morning Mover',
      emoji: '☕',
      description: 'Peak DM momentum before noon hits.',
      peakHour,
    };
  }
  if (peakHour >= 12 && peakHour < 17) {
    return {
      label: 'Afternoon Chatter',
      emoji: '☀️',
      description: 'Midday breaks and afternoon catch-ups are your sweet spot.',
      peakHour,
    };
  }
  if (peakHour >= 17 && peakHour < 21) {
    return {
      label: 'Golden Hour Texter',
      emoji: '🌆',
      description: 'After-hours energy kicks in right as the sun goes down.',
      peakHour,
    };
  }
  return {
    label: 'Late Evening Regular',
    emoji: '🌙',
    description: 'Winding down the day with rapid-fire late-night replies.',
    peakHour,
  };
}

export function computeLongestStreak(activeDateKeys: Set<string>): StreakResult {
  if (activeDateKeys.size === 0) {
    return { days: 0, startDate: null, endDate: null, activeDays: 0 };
  }

  const sortedKeys = Array.from(activeDateKeys).sort();
  const toDayNumber = (key: string): number => {
    const [y, m, d] = key.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  };

  let bestLen = 1;
  let bestStart = sortedKeys[0];
  let bestEnd = sortedKeys[0];

  let curLen = 1;
  let curStart = sortedKeys[0];
  let prevDayNum = toDayNumber(sortedKeys[0]);

  for (let i = 1; i < sortedKeys.length; i++) {
    const key = sortedKeys[i];
    const dayNum = toDayNumber(key);
    if (dayNum === prevDayNum + 1) {
      curLen += 1;
      if (curLen > bestLen) {
        bestLen = curLen;
        bestStart = curStart;
        bestEnd = key;
      }
    } else if (dayNum > prevDayNum + 1) {
      curLen = 1;
      curStart = key;
    }
    prevDayNum = dayNum;
  }

  return {
    days: bestLen,
    startDate: bestStart,
    endDate: bestEnd,
    activeDays: sortedKeys.length,
  };
}

export function extractWordsAndEmojis(contents: string[]): {
  topWords: WordRank[];
  topEmojis: EmojiRank[];
  topEmoji: EmojiRank | null;
} {
  const wordCounts = new Map<string, number>();
  const emojiCounts = new Map<string, number>();

  const emojiRegex = /\p{Extended_Pictographic}/gu;
  const urlRegex = /https?:\/\/\S+|www\.\S+/gi;

  for (const text of contents) {
    // 1. Emojis via Extended_Pictographic
    const emojiMatches = text.match(emojiRegex);
    if (emojiMatches) {
      for (const em of emojiMatches) {
        // Ignore standalone keycap base digits or skin tone modifiers if matched
        if (/^[\u{1F3FB}-\u{1F3FF}]$/u.test(em)) continue;
        emojiCounts.set(em, (emojiCounts.get(em) ?? 0) + 1);
      }
    }

    // 2. Words: strip URLs, lowercase, tokenize Unicode letters/apostrophes
    const cleaned = text.replace(urlRegex, ' ').toLowerCase();
    const tokens = cleaned.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu);
    if (!tokens) continue;

    for (const rawToken of tokens) {
      const token = rawToken.replace(/['’]/g, '');
      if (token.length < 3) continue;
      if (/^\d+$/.test(token)) continue;
      if (STOPWORDS.has(token)) continue;
      wordCounts.set(token, (wordCounts.get(token) ?? 0) + 1);
    }
  }

  const topWords: WordRank[] = Array.from(wordCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([word, count]) => ({ word, count }));

  const topEmojis: EmojiRank[] = Array.from(emojiCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([emoji, count]) => ({ emoji, count }));

  return {
    topWords,
    topEmojis,
    topEmoji: topEmojis[0] ?? null,
  };
}

export function summarizeMessagesForYear(
  threads: ParsedThread[],
  selfName: string,
  targetYear: number
): MessagesSummary | null {
  if (threads.length === 0) return null;

  let totalSent = 0;
  let totalReceived = 0;
  let sharesSent = 0;
  let sharesReceived = 0;
  let voiceNotesSent = 0;
  let reactionsGiven = 0;
  let groupThreadsCount = 0;

  const hourlyBins = new Array<number>(24).fill(0);
  const monthlyBins = new Array<number>(12).fill(0);
  const dailyCounts: Record<string, number> = {};
  const activeDates = new Set<string>();
  const sentTextContents: string[] = [];
  const reactionCounts = new Map<string, number>();

  const directRanks: ContactRank[] = [];
  const allRanks: ContactRank[] = [];

  const normalizedSelf = selfName.trim().toLowerCase();

  for (const thread of threads) {
    let sentInThread = 0;
    let receivedInThread = 0;
    let sharesSentInThread = 0;

    for (const msg of thread.messages) {
      const d = new Date(msg.timestampMs);
      if (d.getFullYear() !== targetYear) continue;

      for (const r of msg.reactions) {
        if (r.actor.toLowerCase() === normalizedSelf) {
          reactionsGiven += 1;
          reactionCounts.set(
            r.reaction,
            (reactionCounts.get(r.reaction) ?? 0) + 1
          );
        }
      }

      const isSelf = msg.senderName.trim().toLowerCase() === normalizedSelf;
      if (isSelf) {
        totalSent += 1;
        sentInThread += 1;
        if (msg.hasShare) {
          sharesSent += 1;
          sharesSentInThread += 1;
        }
        if (msg.hasAudio) {
          voiceNotesSent += 1;
        }

        hourlyBins[d.getHours()] += 1;
        monthlyBins[d.getMonth()] += 1;

        const dateKey = formatLocalDateKey(msg.timestampMs);
        dailyCounts[dateKey] = (dailyCounts[dateKey] ?? 0) + 1;
        activeDates.add(dateKey);

        if (msg.content && !msg.isSystemMediaAction) {
          sentTextContents.push(msg.content);
        }
      } else {
        totalReceived += 1;
        receivedInThread += 1;
        if (msg.hasShare) {
          sharesReceived += 1;
        }
      }
    }

    const totalInThread = sentInThread + receivedInThread;
    if (totalInThread === 0) continue;

    if (thread.isGroup) {
      groupThreadsCount += 1;
    }

    const otherParticipants = thread.participants.filter(
      (p) => p.trim().toLowerCase() !== normalizedSelf
    );
    const displayName = thread.isGroup
      ? thread.title
      : otherParticipants[0] || thread.title;

    const rankEntry: ContactRank = {
      name: displayName,
      threadTitle: thread.title,
      isGroup: thread.isGroup,
      totalMessages: totalInThread,
      sentByYou: sentInThread,
      receivedFromThem: receivedInThread,
      sharesSent: sharesSentInThread,
    };

    allRanks.push(rankEntry);
    if (!thread.isGroup) {
      directRanks.push(rankEntry);
    }
  }

  directRanks.sort((a, b) => b.totalMessages - a.totalMessages);
  allRanks.sort((a, b) => b.totalMessages - a.totalMessages);

  const shareSorted = [...allRanks]
    .filter((c) => c.sharesSent > 0)
    .sort((a, b) => b.sharesSent - a.sharesSent);
  const topShareRecipient = shareSorted[0]
    ? { name: shareSorted[0].name, count: shareSorted[0].sharesSent }
    : null;

  let topReactionEmoji: EmojiRank | null = null;
  for (const [emoji, count] of reactionCounts.entries()) {
    if (!topReactionEmoji || count > topReactionEmoji.count) {
      topReactionEmoji = { emoji, count };
    }
  }

  let peakHour = 0;
  let peakHourCount = -1;
  for (let h = 0; h < 24; h++) {
    if (hourlyBins[h] > peakHourCount) {
      peakHourCount = hourlyBins[h];
      peakHour = h;
    }
  }

  let peakDay: { date: string; count: number } | null = null;
  for (const [date, count] of Object.entries(dailyCounts)) {
    if (!peakDay || count > peakDay.count) {
      peakDay = { date, count };
    }
  }

  let peakMonth: { monthIndex: number; count: number } | null = null;
  for (let m = 0; m < 12; m++) {
    if (monthlyBins[m] > 0 && (!peakMonth || monthlyBins[m] > peakMonth.count)) {
      peakMonth = { monthIndex: m, count: monthlyBins[m] };
    }
  }

  const streak = computeLongestStreak(activeDates);
  const { topWords, topEmojis, topEmoji } = extractWordsAndEmojis(sentTextContents);

  return {
    totalSent,
    totalReceived,
    sharesSent,
    sharesReceived,
    topShareRecipient,
    voiceNotesSent,
    reactionsGiven,
    topReactionEmoji,
    topDirectContacts: directRanks.slice(0, 5),
    topAllContacts: allRanks.slice(0, 5),
    groupThreadsCount,
    hourlyBins,
    chronotype: classifyChronotype(peakHour),
    dailyCounts,
    monthlyBins,
    peakDay,
    peakMonth,
    streak,
    topWords,
    topEmojis,
    topEmoji,
  };
}
