import type {
  ParsedArchive,
  PersonalityArchetype,
  VirtualFile,
  WrappedReport,
} from '../types';
import {
  bucketArchiveFiles,
  type LoadProgressCallback,
} from '../utils/archiveLoader';
import {
  parseMessageThreads,
  parsePersonalInfoNames,
  summarizeMessagesForYear,
} from './messagesParser';
import {
  parseComments,
  parseConnections,
  parseLikedPosts,
  parseSavedPosts,
  parseStoryInteractions,
  parseWatchHistory,
  summarizeCommentsForYear,
  summarizeConnections,
  summarizeLikesForYear,
  summarizeStoriesForYear,
  summarizeWatchForYear,
} from './activityParsers';

export function pickDefaultWrapYear(years: number[], now = new Date()): number {
  if (years.length === 0) return now.getFullYear();
  const sorted = [...years].sort((a, b) => a - b);
  return sorted[sorted.length - 1];
}

export async function parseInstagramArchive(
  files: VirtualFile[],
  sourceLabel: string,
  onProgress?: LoadProgressCallback
): Promise<ParsedArchive> {
  const buckets = bucketArchiveFiles(files);

  onProgress?.('Parsing profile & DMs...', 35);
  const personalNames = await parsePersonalInfoNames(buckets.personalInfoFiles);
  const { threads, detectedSelfName, selfNameCandidates } =
    await parseMessageThreads(buckets.messageFiles, personalNames);

  onProgress?.('Parsing likes & comments...', 60);
  const [likes, comments] = await Promise.all([
    parseLikedPosts(buckets.likedPostsFiles),
    parseComments(buckets.commentFiles),
  ]);

  onProgress?.('Parsing stories, connections & watch history...', 82);
  const [stories, connections, watch, savedPosts] = await Promise.all([
    parseStoryInteractions(
      buckets.storyLikesFiles,
      buckets.storyPollsFiles,
      buckets.storySlidersFiles
    ),
    parseConnections(buckets.followersFiles, buckets.followingFiles),
    parseWatchHistory(buckets.postsViewedFiles, buckets.videosWatchedFiles),
    parseSavedPosts(buckets.savedPostsFiles),
  ]);

  const yearSet = new Set<number>();
  const addYearFromMs = (ms: number) => {
    if (ms <= 0) return;
    const y = new Date(ms).getFullYear();
    if (y >= 2010 && y <= new Date().getFullYear() + 1) {
      yearSet.add(y);
    }
  };

  for (const t of threads) {
    for (const m of t.messages) addYearFromMs(m.timestampMs);
  }
  for (const l of likes) addYearFromMs(l.timestampMs);
  for (const c of comments) addYearFromMs(c.timestampMs);
  for (const ts of stories.storyLikes) addYearFromMs(ts);
  for (const ts of stories.storyPolls) addYearFromMs(ts);
  for (const ts of stories.storySliders) addYearFromMs(ts);
  if (savedPosts) {
    for (const ts of savedPosts) addYearFromMs(ts);
  }

  const availableYears = Array.from(yearSet).sort((a, b) => b - a);
  const defaultYear = pickDefaultWrapYear(availableYears);

  onProgress?.('Building your Wrapped...', 100);

  return {
    sourceLabel,
    isDemo: false,
    selfNameCandidates,
    detectedSelfName,
    threads,
    likes,
    comments,
    storyLikes: stories.storyLikes,
    storyPolls: stories.storyPolls,
    storySliders: stories.storySliders,
    followers: connections.followers,
    following: connections.following,
    postsViewed: watch.postsViewed,
    videosWatched: watch.videosWatched,
    savedPosts,
    availableYears: availableYears.length > 0 ? availableYears : [defaultYear],
    defaultYear,
    presentDatasets: {
      messages: threads.length > 0,
      likes: buckets.likedPostsFiles.length > 0,
      comments: buckets.commentFiles.length > 0,
      stories: stories.hasAnyFile,
      connections:
        connections.followers !== null && connections.following !== null,
      watchHistory: watch.postsViewed !== null || watch.videosWatched !== null,
    },
  };
}

export function derivePersonalityArchetype(
  report: Omit<WrappedReport, 'personality'>
): PersonalityArchetype {
  const msg = report.messages;
  const likes = report.likes;
  const comments = report.comments;
  const stories = report.stories;
  const watch = report.watch;

  const totalSent = msg?.totalSent ?? 0;
  const chronotype = msg?.chronotype.label ?? '';
  const streakDays = msg?.streak.days ?? 0;
  const topEmoji = msg?.topEmoji?.emoji ?? '✨';
  const totalLikes = likes?.totalLikes ?? 0;
  const totalComments = comments?.totalComments ?? 0;
  const totalStory = stories?.totalInteractions ?? 0;
  const videosWatched = watch?.videosWatched ?? 0;

  let title = 'The Main Character';
  let badge = '✨ Certified Icon';
  let subtitle =
    'Balanced across DMs, feeds, and late-night shares. Your presence kept the timeline moving.';
  let accentColor = '#f472b6';

  if (chronotype === 'Night Owl' && totalSent >= 1500) {
    title = 'The Midnight Talker';
    badge = '🦉 After-Hours Legend';
    subtitle =
      'Peak energy after midnight with marathon DM threads that refused to log off.';
    accentColor = '#818cf8';
  } else if (chronotype === 'Early Bird' && totalSent >= 500) {
    title = 'The Sunrise Correspondent';
    badge = '🌅 First In The Inbox';
    subtitle =
      'Sending morning check-ins and memes before the rest of your group chat even wakes up.';
    accentColor = '#fbbf24';
  } else if (streakDays >= 45 && totalSent >= 1000) {
    title = 'The Unbreakable Streak';
    badge = '🔥 Everyday Regular';
    subtitle = `${streakDays} consecutive days in the DMs without missing a beat.`;
    accentColor = '#fb7185';
  } else if (videosWatched >= 1000 && totalSent < 1000) {
    title = 'The Silent Reel Connoisseur';
    badge = '🎬 Certified Scroller';
    subtitle =
      'Watching thousands of Reels and curating the finest clips for your inner circle.';
    accentColor = '#38bdf8';
  } else if (totalLikes >= 3000 || totalStory >= 200) {
    title = 'The Hype Machine';
    badge = '⚡ #1 Supporter';
    subtitle =
      'Double-tapping, voting on every poll, and keeping your friends’ engagement thriving.';
    accentColor = '#c084fc';
  } else if (totalComments >= 150) {
    title = 'The Reply-Section Regular';
    badge = '💬 Always In The Mix';
    subtitle = 'Never just lurking — always dropping the first comment.';
    accentColor = '#34d399';
  } else if (totalSent >= 3000) {
    title = 'The Group Chat Catalyst';
    badge = '⚡ Non-Stop Chatter';
    subtitle =
      'Single-handedly keeping the conversation alive across every thread.';
    accentColor = '#f472b6';
  }

  const highlights: Array<{ label: string; value: string }> = [];

  if (msg) {
    highlights.push({
      label: 'DMs Sent',
      value: msg.totalSent.toLocaleString(),
    });
    if (msg.topDirectContacts[0]) {
      highlights.push({
        label: '#1 Bestie',
        value: msg.topDirectContacts[0].name,
      });
    } else if (msg.topAllContacts[0]) {
      highlights.push({
        label: '#1 Chat',
        value: msg.topAllContacts[0].name,
      });
    }
    highlights.push({
      label: 'Best Streak',
      value: `${msg.streak.days} days`,
    });
    highlights.push({
      label: 'Chronotype',
      value: `${msg.chronotype.emoji} ${msg.chronotype.label}`,
    });
  }

  if (highlights.length < 5 && likes) {
    highlights.push({
      label: 'Posts Liked',
      value: likes.totalLikes.toLocaleString(),
    });
  }
  if (highlights.length < 5 && watch && watch.videosWatched > 0) {
    highlights.push({
      label: 'Reels Watched',
      value: watch.videosWatched.toLocaleString(),
    });
  }
  if (highlights.length < 5 && msg?.topEmoji) {
    highlights.push({
      label: 'Top Emoji',
      value: `${topEmoji} (${msg.topEmoji.count.toLocaleString()}×)`,
    });
  }

  return {
    title,
    subtitle,
    badge,
    accentColor,
    highlights: highlights.slice(0, 5),
  };
}

export function buildWrappedReport(
  archive: ParsedArchive,
  year: number,
  selfNameOverride?: string
): WrappedReport {
  const selfName = selfNameOverride?.trim() || archive.detectedSelfName;

  const messages = archive.presentDatasets.messages
    ? summarizeMessagesForYear(archive.threads, selfName, year)
    : null;

  const likes = summarizeLikesForYear(
    archive.likes,
    archive.presentDatasets.likes,
    year
  );

  const comments = summarizeCommentsForYear(
    archive.comments,
    archive.presentDatasets.comments,
    year
  );

  const stories = summarizeStoriesForYear(
    archive.storyLikes,
    archive.storyPolls,
    archive.storySliders,
    archive.presentDatasets.stories,
    year
  );

  const connections = archive.presentDatasets.connections
    ? summarizeConnections(archive.followers, archive.following)
    : null;

  const watch = archive.presentDatasets.watchHistory
    ? summarizeWatchForYear(
        archive.postsViewed,
        archive.videosWatched,
        archive.savedPosts,
        year
      )
    : null;

  const previousYearCandidate = year - 1;
  const hasPreviousYear = archive.availableYears.includes(previousYearCandidate);
  let previousYear: number | null = null;
  let yoyMessagesDeltaPct: number | null = null;

  if (hasPreviousYear && messages && archive.presentDatasets.messages) {
    const prevMessages = summarizeMessagesForYear(
      archive.threads,
      selfName,
      previousYearCandidate
    );
    if (prevMessages && prevMessages.totalSent > 0) {
      previousYear = previousYearCandidate;
      yoyMessagesDeltaPct = Math.round(
        ((messages.totalSent - prevMessages.totalSent) / prevMessages.totalSent) *
          100
      );
    }
  }

  const baseReport = {
    year,
    previousYear,
    yoyMessagesDeltaPct,
    selfName,
    isDemo: archive.isDemo,
    messages,
    likes,
    comments,
    stories,
    connections,
    watch,
  };

  return {
    ...baseReport,
    personality: derivePersonalityArchetype(baseReport),
  };
}
