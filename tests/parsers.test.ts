import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { decodeMetaPayload, decodeMetaString } from '../src/utils/encoding';
import {
  bucketArchiveFiles,
  formatNoJsonDiagnostic,
  loadInputFilesWithDiagnostics,
  loadZipVirtualFiles,
} from '../src/utils/archiveLoader';
import {
  classifyChronotype,
  computeLongestStreak,
  extractWordsAndEmojis,
} from '../src/parsers/messagesParser';
import {
  buildWrappedReport,
  parseInstagramArchive,
  pickDefaultWrapYear,
} from '../src/parsers/archiveParser';
import { createDemoArchiveFiles } from '../src/data/demoData';
import type { VirtualFile } from '../src/types';

function encodeLatin1Meta(str: string): string {
  const bytes = new TextEncoder().encode(str);
  return Array.from(bytes, (b) => String.fromCharCode(b)).join('');
}

function makeJsonFile(path: string, data: unknown): VirtualFile {
  const text = JSON.stringify(data);
  return { path, readText: async () => text };
}

describe('Meta UTF-8-as-Latin-1 encoding fix', () => {
  it('decodes mojibake emojis and accented characters accurately', () => {
    const mojibake = encodeLatin1Meta('Café vibes 😂🔥✨');
    expect(decodeMetaString(mojibake)).toBe('Café vibes 😂🔥✨');
  });

  it('leaves already-valid Unicode strings untouched', () => {
    expect(decodeMetaString('Already clean 🚀✨')).toBe('Already clean 🚀✨');
    expect(decodeMetaString('Plain ASCII text')).toBe('Plain ASCII text');
  });

  it('recursively decodes nested objects and arrays', () => {
    const payload = {
      title: encodeLatin1Meta('José 🎧'),
      messages: [{ content: encodeLatin1Meta('no way 😭') }],
    };
    expect(decodeMetaPayload(payload)).toEqual({
      title: 'José 🎧',
      messages: [{ content: 'no way 😭' }],
    });
  });
});

describe('Path resilience', () => {
  it('matches files regardless of root vs your_instagram_activity prefix', () => {
    const files: VirtualFile[] = [
      makeJsonFile('inbox/alice_1/message_1.json', {}),
      makeJsonFile('your_instagram_activity/messages/inbox/bob_2/message_2.json', {}),
      makeJsonFile('likes\\liked_posts.json', {}),
      makeJsonFile('your_instagram_activity/comments/post_comments_1.json', {}),
      makeJsonFile('your_instagram_activity/comments/post_comments_2.json', {}),
      makeJsonFile('story_interactions/story_likes.json', {}),
      makeJsonFile('your_instagram_activity/story_interactions/polls.json', {}),
      makeJsonFile('emoji_sliders.json', {}),
      makeJsonFile('connections/followers_and_following/followers_1.json', {}),
      makeJsonFile('followers_and_following/followers_2.json', {}),
      makeJsonFile('following.json', {}),
      makeJsonFile('ads_information/ads_and_topics/posts_viewed.json', {}),
      makeJsonFile('videos_watched.json', {}),
    ];

    const buckets = bucketArchiveFiles(files);
    expect(buckets.messageFiles).toHaveLength(2);
    expect(buckets.likedPostsFiles).toHaveLength(1);
    expect(buckets.commentFiles).toHaveLength(2);
    expect(buckets.storyLikesFiles).toHaveLength(1);
    expect(buckets.storyPollsFiles).toHaveLength(1);
    expect(buckets.storySlidersFiles).toHaveLength(1);
    expect(buckets.followersFiles).toHaveLength(2);
    expect(buckets.followingFiles).toHaveLength(1);
    expect(buckets.postsViewedFiles).toHaveLength(1);
    expect(buckets.videosWatchedFiles).toHaveLength(1);
  });
});

describe('Chronotype, Streak, and Word/Emoji extraction', () => {
  it('assigns Night Owl and Early Bird chronotypes properly', () => {
    expect(classifyChronotype(1).label).toBe('Night Owl');
    expect(classifyChronotype(6).label).toBe('Early Bird');
  });

  it('computes longest consecutive day streak with start and end dates', () => {
    const dates = new Set([
      '2025-01-02',
      '2025-01-03',
      '2025-01-30',
      '2025-01-31',
      '2025-02-01',
      '2025-02-02',
      '2025-02-03',
    ]);
    const streak = computeLongestStreak(dates);
    expect(streak.days).toBe(5);
    expect(streak.startDate).toBe('2025-01-30');
    expect(streak.endDate).toBe('2025-02-03');
    expect(streak.activeDays).toBe(7);
  });

  it('filters stopwords/short words and extracts Extended_Pictographic emojis', () => {
    const { topWords, topEmoji } = extractWordsAndEmojis([
      'coffee coffee tomorrow with the team 😂😂',
      'coffee and playlist in the morning 😂🔥',
    ]);
    expect(topWords[0]).toEqual({ word: 'coffee', count: 3 });
    expect(topWords.some((w) => w.word === 'the')).toBe(false);
    expect(topEmoji).toEqual({ emoji: '😂', count: 3 });
  });

  it('selects the latest year found in the export by default', () => {
    const now = new Date(2026, 11, 3);
    expect(pickDefaultWrapYear([2023, 2024, 2025, 2026], now)).toBe(2026);
    expect(pickDefaultWrapYear([2024, 2025], now)).toBe(2025);
    expect(pickDefaultWrapYear([], now)).toBe(2026);
  });
});

describe('Full and partial archive parsing', () => {
  it('parses demo data cleanly across all 6 datasets and builds a complete WrappedReport for the latest year', async () => {
    const latestYear = new Date().getFullYear();
    const files = createDemoArchiveFiles(latestYear);
    const archive = await parseInstagramArchive(files, 'Demo');

    expect(archive.defaultYear).toBe(latestYear);
    expect(archive.presentDatasets).toEqual({
      messages: true,
      likes: true,
      comments: true,
      stories: true,
      connections: true,
      watchHistory: true,
    });

    const report = buildWrappedReport(archive, latestYear);
    expect(report.previousYear).toBe(latestYear - 1);
    expect(report.yoyMessagesDeltaPct).not.toBeNull();
    expect(report.messages).not.toBeNull();
    expect(report.messages!.totalSent).toBeGreaterThan(5000);
    expect(report.messages!.sharesSent).toBeGreaterThan(100);
    expect(report.messages!.reactionsGiven).toBeGreaterThan(100);
    expect(report.messages!.voiceNotesSent).toBeGreaterThan(10);
    expect(report.messages!.topShareRecipient).not.toBeNull();
    expect(report.messages!.topReactionEmoji).not.toBeNull();
    expect(report.messages!.topDirectContacts).toHaveLength(5);
    expect(report.messages!.streak.days).toBeGreaterThanOrEqual(47);
    expect(report.messages!.chronotype.label).toBe('Night Owl');
    expect(report.messages!.topEmoji).not.toBeNull();

    expect(report.likes!.totalLikes).toBe(2575);
    expect(report.likes!.topAccounts[0].account).toBe('archdigest');

    expect(report.comments!.totalComments).toBe(179);
    expect(report.comments!.topAccount).toEqual({ account: 'maya.creates', count: 78 });

    expect(report.stories).toEqual({
      storyLikes: 412,
      pollVotes: 128,
      sliderInteractions: 94,
      totalInteractions: 634,
    });

    expect(report.connections!.followersCount).toBe(760);
    expect(report.connections!.followingCount).toBe(666);
    expect(report.connections!.notFollowingBackCount).toBe(54);

    expect(report.watch!.videosWatched).toBe(5340);
    expect(report.watch!.postsViewed).toBe(8420);
    expect(report.watch!.savedPostsCount).toBe(342);

    expect(report.personality.title).toBe('The Midnight Talker');
  });

  it('gracefully skips missing datasets in partial exports', async () => {
    const partialFiles = [
      makeJsonFile('messages/inbox/friend_1/message_1.json', {
        participants: [{ name: 'Me' }, { name: 'Friend' }],
        title: 'Friend',
        messages: [
          {
            sender_name: 'Me',
            timestamp_ms: new Date(2025, 4, 10, 2, 0).getTime(),
            content: encodeLatin1Meta('late night chat 😂'),
          },
          {
            sender_name: 'Me',
            timestamp_ms: new Date(2024, 4, 10, 2, 0).getTime(),
            content: 'previous year',
          },
        ],
      }),
    ];

    const archive = await parseInstagramArchive(partialFiles, 'Partial');
    expect(archive.presentDatasets.messages).toBe(true);
    expect(archive.presentDatasets.likes).toBe(false);
    expect(archive.presentDatasets.connections).toBe(false);

    const report = buildWrappedReport(archive, 2025);
    expect(report.messages!.totalSent).toBe(1);
    expect(report.likes).toBeNull();
    expect(report.comments).toBeNull();
    expect(report.stories).toBeNull();
    expect(report.connections).toBeNull();
    expect(report.watch).toBeNull();
  });

  it('extracts and parses an actual .zip archive via JSZip', async () => {
    const zip = new JSZip();
    zip.file(
      'instagram-export/your_instagram_activity/messages/inbox/sam_1/message_1.json',
      JSON.stringify({
        participants: [{ name: 'Alex' }, { name: 'Sam' }],
        title: 'Sam',
        messages: [
          {
            sender_name: 'Alex',
            timestamp_ms: new Date(2025, 6, 15, 7, 30).getTime(),
            content: encodeLatin1Meta('good morning ☕✨'),
          },
        ],
      })
    );
    zip.file('instagram-export/media/photo.jpg', 'binary-ignored');

    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'instagram-export.zip', { type: 'application/zip' });
    const vfiles = await loadZipVirtualFiles(file);
    expect(vfiles).toHaveLength(1);

    const archive = await parseInstagramArchive(vfiles, file.name);
    const report = buildWrappedReport(archive, 2025);
    expect(report.messages?.totalSent).toBe(1);
    expect(report.messages?.chronotype.label).toBe('Early Bird');
    expect(report.messages?.topEmoji?.emoji).toBe('☕');
  });

  it('recursively extracts nested .zip files, ignores __MACOSX, and diagnoses HTML-only exports', async () => {
    const innerZip = new JSZip();
    innerZip.file(
      'your_instagram_activity/messages/inbox/nina_1/message_1.json',
      JSON.stringify({
        participants: [{ name: 'Alex' }, { name: 'Nina' }],
        title: 'Nina',
        messages: [
          {
            sender_name: 'Alex',
            timestamp_ms: new Date(2026, 2, 10, 23, 0).getTime(),
            content: 'hello!',
            share: { link: 'https://instagram.com/reel/1' },
          },
        ],
      })
    );
    innerZip.file('__MACOSX/your_instagram_activity/messages/inbox/nina_1/._message_1.json', 'junk');

    const outerZip = new JSZip();
    outerZip.file('instagram-part-1.zip', await innerZip.generateAsync({ type: 'blob' }));
    const outerBlob = await outerZip.generateAsync({ type: 'blob' });
    const outerFile = new File([outerBlob], 'meta-bundle.zip', { type: 'application/zip' });

    const nestedResult = await loadInputFilesWithDiagnostics([outerFile]);
    expect(nestedResult.files).toHaveLength(1);
    expect(nestedResult.summary.zipCount).toBe(1);

    const htmlZip = new JSZip();
    htmlZip.file('messages/inbox/nina/message_1.html', '<html></html>');
    const htmlBlob = await htmlZip.generateAsync({ type: 'blob' });
    const htmlFile = new File([htmlBlob], 'html-export.zip', { type: 'application/zip' });

    const htmlResult = await loadInputFilesWithDiagnostics([htmlFile]);
    expect(htmlResult.files).toHaveLength(0);
    expect(htmlResult.summary.htmlCount).toBe(1);
    expect(formatNoJsonDiagnostic(htmlResult.summary)).toContain('HTML');
  });
});
