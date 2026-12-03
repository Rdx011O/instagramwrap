import type {
  AccountRank,
  CommentsSummary,
  ConnectionsSummary,
  DatedAccountEvent,
  LikesSummary,
  StorySummary,
  VirtualFile,
  WatchSummary,
} from '../types';
import { decodeMetaPayload, toMilliseconds } from '../utils/encoding';
import { safeParseJson } from '../utils/archiveLoader';

interface StringListEntry {
  href?: string;
  value?: string;
  timestamp?: number;
}

interface GenericMetaItem {
  title?: string;
  timestamp?: number;
  string_list_data?: StringListEntry[];
  string_map_data?: Record<string, { value?: string; timestamp?: number; href?: string }>;
}

function extractArrayItems(decoded: unknown, preferredKeys: string[]): GenericMetaItem[] {
  if (Array.isArray(decoded)) {
    return decoded as GenericMetaItem[];
  }
  if (decoded && typeof decoded === 'object') {
    const record = decoded as Record<string, unknown>;
    for (const key of preferredKeys) {
      if (Array.isArray(record[key])) {
        return record[key] as GenericMetaItem[];
      }
    }
    for (const val of Object.values(record)) {
      if (Array.isArray(val)) {
        return val as GenericMetaItem[];
      }
    }
  }
  return [];
}

function extractHandleFromHref(href: string | undefined): string {
  if (!href) return '';
  try {
    const url = new URL(href);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length === 0) return '';
    // Ignore post/reel path prefixes
    if (['p', 'reel', 'tv', 'stories', '_u'].includes(parts[0])) {
      return parts[0] === '_u' && parts[1] ? parts[1] : '';
    }
    return parts[0];
  } catch {
    return '';
  }
}

function normalizeHandle(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^@+/, '');
}

function extractTimestampFromItem(item: GenericMetaItem): number | null {
  if (Array.isArray(item.string_list_data) && item.string_list_data.length > 0) {
    const ms = toMilliseconds(item.string_list_data[0]?.timestamp);
    if (ms !== null) return ms;
  }
  if (item.string_map_data) {
    for (const key of ['Time', 'Timestamp', 'Date', 'Creation Timestamp']) {
      const entry = item.string_map_data[key];
      const ms = toMilliseconds(entry?.timestamp);
      if (ms !== null) return ms;
    }
    for (const entry of Object.values(item.string_map_data)) {
      const ms = toMilliseconds(entry?.timestamp);
      if (ms !== null) return ms;
    }
  }
  return toMilliseconds(item.timestamp);
}

/**
 * Parses likes/liked_posts.json
 */
export async function parseLikedPosts(
  files: VirtualFile[]
): Promise<DatedAccountEvent[]> {
  const events: DatedAccountEvent[] = [];

  for (const file of files) {
    const raw = await safeParseJson(file);
    if (!raw) continue;
    const decoded = decodeMetaPayload(raw);
    const items = extractArrayItems(decoded, ['likes_media_likes']);

    for (const item of items) {
      const list = Array.isArray(item.string_list_data) ? item.string_list_data : [];
      if (list.length > 0) {
        for (const entry of list) {
          const ts = toMilliseconds(entry.timestamp);
          if (ts === null) continue;
          const account =
            normalizeHandle(item.title) ||
            normalizeHandle(extractHandleFromHref(entry.href)) ||
            'unknown';
          events.push({ account, timestampMs: ts });
        }
      } else {
        const ts = extractTimestampFromItem(item);
        if (ts === null) continue;
        events.push({
          account: normalizeHandle(item.title) || 'unknown',
          timestampMs: ts,
        });
      }
    }
  }

  return events;
}

/**
 * Parses comments/post_comments_*.json (supports both 2023+ string_map_data and legacy string_list_data).
 */
export async function parseComments(
  files: VirtualFile[]
): Promise<DatedAccountEvent[]> {
  const events: DatedAccountEvent[] = [];

  for (const file of files) {
    const raw = await safeParseJson(file);
    if (!raw) continue;
    const decoded = decodeMetaPayload(raw);
    const items = extractArrayItems(decoded, ['comments_media_comments']);

    for (const item of items) {
      if (item.string_map_data) {
        const ts = extractTimestampFromItem(item);
        if (ts === null) continue;
        const owner =
          normalizeHandle(item.string_map_data['Media Owner']?.value) ||
          normalizeHandle(item.string_map_data['Owner']?.value) ||
          normalizeHandle(item.title) ||
          'unknown';
        events.push({ account: owner, timestampMs: ts });
        continue;
      }

      const list = Array.isArray(item.string_list_data) ? item.string_list_data : [];
      if (list.length > 0) {
        for (const entry of list) {
          const ts = toMilliseconds(entry.timestamp);
          if (ts === null) continue;
          const owner =
            normalizeHandle(item.title) ||
            normalizeHandle(extractHandleFromHref(entry.href)) ||
            'unknown';
          events.push({ account: owner, timestampMs: ts });
        }
      }
    }
  }

  return events;
}

async function parseTimestampCollection(
  files: VirtualFile[],
  preferredKeys: string[]
): Promise<number[] | null> {
  if (files.length === 0) return null;
  const timestamps: number[] = [];

  for (const file of files) {
    const raw = await safeParseJson(file);
    if (!raw) continue;
    const decoded = decodeMetaPayload(raw);
    const items = extractArrayItems(decoded, preferredKeys);

    for (const item of items) {
      if (Array.isArray(item.string_list_data) && item.string_list_data.length > 0) {
        for (const entry of item.string_list_data) {
          const ts = toMilliseconds(entry.timestamp);
          timestamps.push(ts ?? 0);
        }
      } else {
        const ts = extractTimestampFromItem(item);
        timestamps.push(ts ?? 0);
      }
    }
  }

  return timestamps;
}

export async function parseStoryInteractions(
  storyLikesFiles: VirtualFile[],
  pollsFiles: VirtualFile[],
  slidersFiles: VirtualFile[]
): Promise<{
  storyLikes: number[];
  storyPolls: number[];
  storySliders: number[];
  hasAnyFile: boolean;
}> {
  const [likes, polls, sliders] = await Promise.all([
    parseTimestampCollection(storyLikesFiles, ['story_activities_story_likes']),
    parseTimestampCollection(pollsFiles, ['story_activities_polls']),
    parseTimestampCollection(slidersFiles, ['story_activities_emoji_sliders']),
  ]);

  return {
    storyLikes: likes ?? [],
    storyPolls: polls ?? [],
    storySliders: sliders ?? [],
    hasAnyFile:
      storyLikesFiles.length > 0 ||
      pollsFiles.length > 0 ||
      slidersFiles.length > 0,
  };
}

async function parseHandleSet(
  files: VirtualFile[],
  preferredKeys: string[]
): Promise<string[] | null> {
  if (files.length === 0) return null;
  const handles = new Set<string>();

  for (const file of files) {
    const raw = await safeParseJson(file);
    if (!raw) continue;
    const decoded = decodeMetaPayload(raw);
    const items = extractArrayItems(decoded, preferredKeys);

    for (const item of items) {
      const fromList = item.string_list_data?.[0]?.value;
      const fromHref = extractHandleFromHref(item.string_list_data?.[0]?.href);
      const fromTitle = item.title;
      const handle = normalizeHandle(fromList || fromTitle || fromHref).toLowerCase();
      if (handle) {
        handles.add(handle);
      }
    }
  }

  return Array.from(handles);
}

export async function parseConnections(
  followersFiles: VirtualFile[],
  followingFiles: VirtualFile[]
): Promise<{ followers: string[] | null; following: string[] | null }> {
  const [followers, following] = await Promise.all([
    parseHandleSet(followersFiles, ['relationships_followers']),
    parseHandleSet(followingFiles, ['relationships_following']),
  ]);
  return { followers, following };
}

export async function parseWatchHistory(
  postsViewedFiles: VirtualFile[],
  videosWatchedFiles: VirtualFile[]
): Promise<{ postsViewed: number[] | null; videosWatched: number[] | null }> {
  const [postsViewed, videosWatched] = await Promise.all([
    parseTimestampCollection(postsViewedFiles, ['impressions_history_posts_seen']),
    parseTimestampCollection(videosWatchedFiles, ['impressions_history_videos_watched']),
  ]);
  return { postsViewed, videosWatched };
}

export async function parseSavedPosts(
  savedPostsFiles: VirtualFile[]
): Promise<number[] | null> {
  return parseTimestampCollection(savedPostsFiles, ['saved_saved_media']);
}

function rankAccounts(events: DatedAccountEvent[]): AccountRank[] {
  const counts = new Map<string, number>();
  for (const ev of events) {
    const acct = ev.account.trim();
    if (!acct || acct === 'unknown') continue;
    counts.set(acct, (counts.get(acct) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([account, count]) => ({ account, count }));
}

export function summarizeLikesForYear(
  events: DatedAccountEvent[],
  present: boolean,
  targetYear: number
): LikesSummary | null {
  if (!present) return null;
  const filtered = events.filter(
    (e) => new Date(e.timestampMs).getFullYear() === targetYear
  );
  return {
    totalLikes: filtered.length,
    topAccounts: rankAccounts(filtered).slice(0, 5),
  };
}

export function summarizeCommentsForYear(
  events: DatedAccountEvent[],
  present: boolean,
  targetYear: number
): CommentsSummary | null {
  if (!present) return null;
  const filtered = events.filter(
    (e) => new Date(e.timestampMs).getFullYear() === targetYear
  );
  const ranked = rankAccounts(filtered);
  return {
    totalComments: filtered.length,
    topAccount: ranked[0] ?? null,
    topAccounts: ranked.slice(0, 5),
  };
}

export function summarizeStoriesForYear(
  storyLikes: number[],
  storyPolls: number[],
  storySliders: number[],
  present: boolean,
  targetYear: number
): StorySummary | null {
  if (!present) return null;
  const countYear = (arr: number[]) =>
    arr.filter((ts) => ts === 0 || new Date(ts).getFullYear() === targetYear).length;

  const likes = countYear(storyLikes);
  const polls = countYear(storyPolls);
  const sliders = countYear(storySliders);

  return {
    storyLikes: likes,
    pollVotes: polls,
    sliderInteractions: sliders,
    totalInteractions: likes + polls + sliders,
  };
}

export function summarizeConnections(
  followers: string[] | null,
  following: string[] | null
): ConnectionsSummary | null {
  if (followers === null || following === null) return null;

  const followerSet = new Set(followers.map((f) => f.toLowerCase()));
  const notFollowingBack: string[] = [];
  let mutualCount = 0;

  for (const acct of following) {
    if (followerSet.has(acct.toLowerCase())) {
      mutualCount += 1;
    } else {
      notFollowingBack.push(acct);
    }
  }

  return {
    followersCount: followers.length,
    followingCount: following.length,
    notFollowingBackCount: notFollowingBack.length,
    notFollowingBackPreview: notFollowingBack.slice(0, 8),
    mutualCount,
  };
}

export function summarizeWatchForYear(
  postsViewed: number[] | null,
  videosWatched: number[] | null,
  savedPosts: number[] | null,
  targetYear: number
): WatchSummary | null {
  if (postsViewed === null && videosWatched === null) return null;

  const postsList = postsViewed ?? [];
  const videosList = videosWatched ?? [];
  const savedPostsCount =
    savedPosts === null
      ? null
      : savedPosts.filter(
          (ts) => ts === 0 || new Date(ts).getFullYear() === targetYear
        ).length;

  const postsInYear = postsList.filter(
    (ts) => ts > 0 && new Date(ts).getFullYear() === targetYear
  ).length;
  const videosInYear = videosList.filter(
    (ts) => ts > 0 && new Date(ts).getFullYear() === targetYear
  ).length;

  if (postsInYear > 0 || videosInYear > 0) {
    return {
      postsViewed: postsInYear,
      videosWatched: videosInYear,
      savedPostsCount,
      usedAllTimeFallback: false,
    };
  }

  // Instagram only exports recent ad/impression history; if entries exist outside targetYear,
  // gracefully show the available window with a clear note rather than empty zeroes.
  const totalPosts = postsList.length;
  const totalVideos = videosList.length;
  if (totalPosts > 0 || totalVideos > 0) {
    const years = Array.from(
      new Set(
        [...postsList, ...videosList]
          .filter((ts) => ts > 0)
          .map((ts) => new Date(ts).getFullYear())
      )
    ).sort();
    return {
      postsViewed: totalPosts,
      videosWatched: totalVideos,
      savedPostsCount,
      usedAllTimeFallback: true,
      fallbackYearsNote:
        years.length > 0
          ? `Instagram only retains recent watch history (${years.join(', ')})`
          : 'Based on available watch history in export',
    };
  }

  return {
    postsViewed: 0,
    videosWatched: 0,
    savedPostsCount,
    usedAllTimeFallback: false,
  };
}
