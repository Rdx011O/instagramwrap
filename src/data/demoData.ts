import type { VirtualFile } from '../types';

/**
 * Encodes a normal UTF-8 string into Meta's Latin-1-escaped byte representation
 * so the demo dataset exercises the exact same encoding decoder as real IG exports.
 */
function encodeAsMetaLatin1(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let out = '';
  for (const b of bytes) {
    out += String.fromCharCode(b);
  }
  return out;
}

function makeDemoVirtualFile(path: string, payload: unknown): VirtualFile {
  const json = JSON.stringify(payload);
  return {
    path,
    readText: async () => json,
  };
}

export function createDemoArchiveFiles(year = new Date().getFullYear()): VirtualFile[] {
  const selfName = 'Alex Rivera';
  const files: VirtualFile[] = [];

  // Personal information
  files.push(
    makeDemoVirtualFile(
      'personal_information/personal_information/personal_information.json',
      {
        profile_user: [
          {
            string_map_data: {
              Name: { value: selfName },
              Username: { value: 'alex.rivera' },
            },
          },
        ],
      }
    )
  );

  const now = new Date();
  const maxDayForMonth = (month: number): number => {
    if (year === now.getFullYear() && month === now.getMonth()) {
      return Math.max(1, now.getDate());
    }
    return 28;
  };

  // Helper to generate timestamps within target year without exceeding today
  const tsAt = (month: number, day: number, hour: number, minute = 15): number => {
    const safeMonth =
      year === now.getFullYear() && month > now.getMonth()
        ? now.getMonth()
        : month;
    const safeDay = Math.min(day, maxDayForMonth(safeMonth));
    return new Date(year, safeMonth, safeDay, hour, minute, 0).getTime();
  };

  const samplePhrases = [
    'wait no way 😂😂',
    'sending you that reel rn 💀',
    'coffee later? ☕✨',
    'bro that was actually iconic 😭🔥',
    'midnight snacks hitting different tonight 🍕',
    'playlist on repeat all weekend 🎧',
    'lmao why did nobody tell me 😂',
    'concert tickets secured!! 🙌🔥',
    'look at this sunset tho 🌅',
    'gym at 7am tomorrow no excuses 💪',
    'literally obsessed with this vibe ✨',
    'send the link again please 🙏',
  ];

  // 1-on-1 contacts
  const contacts: Array<{
    folder: string;
    name: string;
    sentCount: number;
    receivedCount: number;
  }> = [
    { folder: 'maya_chen_901', name: 'Maya Chen', sentCount: 2480, receivedCount: 2310 },
    { folder: 'jordan_park_442', name: 'Jordan Park', sentCount: 1490, receivedCount: 1410 },
    { folder: 'samira_patel_118', name: 'Samira Patel', sentCount: 980, receivedCount: 1020 },
    { folder: 'leo_nguyen_773', name: 'Leo Nguyen', sentCount: 640, receivedCount: 590 },
    { folder: 'chloe_brooks_205', name: 'Chloe Brooks', sentCount: 410, receivedCount: 430 },
    { folder: 'devon_kim_889', name: 'Devon Kim', sentCount: 215, receivedCount: 195 },
  ];

  // Hour weights biased toward Night Owl (12 AM - 2 AM peak)
  const hourDistribution = [
    11, 16, 13, 6, 3, 1, 1, 2, 3, 4, 4, 5, 5, 5, 4, 5, 5, 6, 7, 7, 8, 9, 10, 12,
  ];
  const weightedHours: number[] = [];
  hourDistribution.forEach((weight, hr) => {
    for (let i = 0; i < weight; i++) weightedHours.push(hr);
  });

  // Month weights peaking in October (index 9)
  const monthWeights = [7, 6, 8, 7, 9, 10, 11, 10, 11, 16, 12, 11];
  const weightedMonths: number[] = [];
  monthWeights.forEach((weight, m) => {
    for (let i = 0; i < weight; i++) weightedMonths.push(m);
  });

  let phraseCursor = 0;

  // Build 47-day continuous streak from Oct 1 to Nov 16 in Maya's thread
  const streakMessages: Array<Record<string, unknown>> = [];
  for (let offset = 0; offset < 47; offset++) {
    const d = new Date(year, 9, 1 + offset, 1, 10 + (offset % 40));
    streakMessages.push({
      sender_name: encodeAsMetaLatin1(selfName),
      timestamp_ms: d.getTime(),
      content: encodeAsMetaLatin1(
        samplePhrases[(phraseCursor++) % samplePhrases.length]
      ),
    });
  }

  // Add extra spike on Oct 18 (busiest day)
  for (let k = 0; k < 145; k++) {
    streakMessages.push({
      sender_name: encodeAsMetaLatin1(selfName),
      timestamp_ms: tsAt(9, 18, k % 3 === 0 ? 1 : (k % 24), k % 60),
      content: encodeAsMetaLatin1(
        samplePhrases[(phraseCursor++) % samplePhrases.length]
      ),
    });
  }

  contacts.forEach((c, idx) => {
    const messages: Array<Record<string, unknown>> = [];
    if (idx === 0) {
      messages.push(...streakMessages);
    }

    const remainingSent = Math.max(0, c.sentCount - (idx === 0 ? streakMessages.length : 0));
    for (let i = 0; i < remainingSent; i++) {
      const m = weightedMonths[(i + idx * 7) % weightedMonths.length];
      const day = ((i * 13 + idx * 5) % 28) + 1;
      const hour = weightedHours[(i * 3 + idx) % weightedHours.length];
      const item: Record<string, unknown> = {
        sender_name: encodeAsMetaLatin1(selfName),
        timestamp_ms: tsAt(m, day, hour, i % 60),
        content: encodeAsMetaLatin1(
          samplePhrases[(phraseCursor++) % samplePhrases.length]
        ),
      };
      if (i % 7 === 0) {
        item.share = { link: 'https://www.instagram.com/reel/demo/' };
      }
      if (i % 35 === 0) {
        item.audio_files = [{ uri: 'audio/demo.mp4' }];
      }
      messages.push(item);
    }

    const demoReactionEmojis = ['❤️', '😂', '🔥', '💀'];
    for (let i = 0; i < c.receivedCount; i++) {
      const m = weightedMonths[(i + idx * 3) % weightedMonths.length];
      const day = ((i * 11 + idx * 2) % 28) + 1;
      const hour = weightedHours[(i * 5 + idx) % weightedHours.length];
      const item: Record<string, unknown> = {
        sender_name: encodeAsMetaLatin1(c.name),
        timestamp_ms: tsAt(m, day, hour, (i + 7) % 60),
        content: encodeAsMetaLatin1('no literally same 😂✨'),
      };
      if (i % 5 === 0) {
        item.reactions = [
          {
            reaction: encodeAsMetaLatin1(
              demoReactionEmojis[i % demoReactionEmojis.length]
            ),
            actor: encodeAsMetaLatin1(selfName),
          },
        ];
      }
      messages.push(item);
    }

    // Add previous year baseline messages in #1 thread for YoY comparison
    if (idx === 0) {
      for (let i = 0; i < 4850; i++) {
        messages.push({
          sender_name: encodeAsMetaLatin1(selfName),
          timestamp_ms: new Date(year - 1, i % 12, (i % 27) + 1, 1, 15).getTime(),
          content: encodeAsMetaLatin1('throwback chat ✨'),
        });
      }
    }

    files.push(
      makeDemoVirtualFile(
        `your_instagram_activity/messages/inbox/${c.folder}/message_1.json`,
        {
          participants: [
            { name: encodeAsMetaLatin1(selfName) },
            { name: encodeAsMetaLatin1(c.name) },
          ],
          title: encodeAsMetaLatin1(c.name),
          messages,
        }
      )
    );
  });

  // Group chat thread
  const groupMessages: Array<Record<string, unknown>> = [];
  for (let i = 0; i < 620; i++) {
    const isSelf = i % 3 === 0;
    groupMessages.push({
      sender_name: encodeAsMetaLatin1(
        isSelf ? selfName : i % 2 === 0 ? 'Maya Chen' : 'Jordan Park'
      ),
      timestamp_ms: tsAt(
        weightedMonths[i % weightedMonths.length],
        (i % 27) + 1,
        weightedHours[i % weightedHours.length],
        i % 60
      ),
      content: encodeAsMetaLatin1(
        isSelf ? 'friday night plans? 🔥😂' : 'count me in!! 🙌'
      ),
    });
  }
  files.push(
    makeDemoVirtualFile(
      'your_instagram_activity/messages/inbox/weekend_crew_990/message_1.json',
      {
        participants: [
          { name: encodeAsMetaLatin1(selfName) },
          { name: encodeAsMetaLatin1('Maya Chen') },
          { name: encodeAsMetaLatin1('Jordan Park') },
          { name: encodeAsMetaLatin1('Samira Patel') },
        ],
        title: encodeAsMetaLatin1('Weekend Crew 🚀'),
        messages: groupMessages,
      }
    )
  );

  // Likes (Slide 7)
  const likedAccounts = [
    { acct: 'archdigest', count: 620 },
    { acct: 'nytimesphoto', count: 485 },
    { acct: 'maya.creates', count: 410 },
    { acct: 'filmmakersworld', count: 335 },
    { acct: 'bonappetitmag', count: 290 },
    { acct: 'streetwear_daily', count: 240 },
    { acct: 'minimalist.space', count: 195 },
  ];
  const likesMediaLikes = likedAccounts.flatMap(({ acct, count }, idx) =>
    Array.from({ length: count }, (_, i) => ({
      title: acct,
      string_list_data: [
        {
          href: `https://www.instagram.com/p/demo_${idx}_${i}/`,
          value: '👍',
          timestamp: Math.floor(
            tsAt((i + idx) % 12, ((i * 7) % 28) + 1, 14, i % 60) / 1000
          ),
        },
      ],
    }))
  );
  files.push(
    makeDemoVirtualFile(
      'your_instagram_activity/likes/liked_posts.json',
      { likes_media_likes: likesMediaLikes }
    )
  );

  // Comments (Slide 8)
  const commentTargets = [
    { acct: 'maya.creates', count: 78 },
    { acct: 'jordan.shots', count: 42 },
    { acct: 'samira.eats', count: 29 },
    { acct: 'leonguyen', count: 18 },
    { acct: 'chloebrooks', count: 12 },
  ];
  const commentEntries = commentTargets.flatMap(({ acct, count }, idx) =>
    Array.from({ length: count }, (_, i) => ({
      string_map_data: {
        Comment: { value: encodeAsMetaLatin1('obsessed with this 🔥') },
        'Media Owner': { value: acct },
        Time: {
          timestamp: Math.floor(
            tsAt((i + idx) % 12, ((i * 5) % 28) + 1, 20, 30) / 1000
          ),
        },
      },
    }))
  );
  files.push(
    makeDemoVirtualFile(
      'your_instagram_activity/comments/post_comments_1.json',
      commentEntries
    )
  );

  // Story interactions (Slide 9)
  const makeStoryItems = (count: number, key: string) => ({
    [key]: Array.from({ length: count }, (_, i) => ({
      title: 'friend_account',
      string_list_data: [
        {
          timestamp: Math.floor(
            tsAt(i % 12, ((i * 3) % 28) + 1, 21, 0) / 1000
          ),
        },
      ],
    })),
  });
  files.push(
    makeDemoVirtualFile(
      'your_instagram_activity/story_interactions/story_likes.json',
      makeStoryItems(412, 'story_activities_story_likes')
    ),
    makeDemoVirtualFile(
      'your_instagram_activity/story_interactions/polls.json',
      makeStoryItems(128, 'story_activities_polls')
    ),
    makeDemoVirtualFile(
      'your_instagram_activity/story_interactions/emoji_sliders.json',
      makeStoryItems(94, 'story_activities_emoji_sliders')
    )
  );

  // Followers & Following (Slide 10)
  const mutualCount = 612;
  const followersOnlyCount = 148;
  const notFollowingBackList = [
    'a24',
    'criterioncollection',
    'archdigest',
    'newyorkermag',
    'spotify',
    'nytimes',
    'voguemagazine',
    'complex',
    'nasa',
    'designboom',
  ];

  const followerHandles = [
    ...Array.from({ length: mutualCount }, (_, i) => `mutual_friend_${i + 1}`),
    ...Array.from({ length: followersOnlyCount }, (_, i) => `fan_account_${i + 1}`),
  ];
  const followingHandles = [
    ...Array.from({ length: mutualCount }, (_, i) => `mutual_friend_${i + 1}`),
    ...notFollowingBackList,
    ...Array.from({ length: 44 }, (_, i) => `creator_studio_${i + 1}`),
  ];

  files.push(
    makeDemoVirtualFile(
      'connections/followers_and_following/followers_1.json',
      followerHandles.map((h) => ({
        title: '',
        string_list_data: [{ href: `https://www.instagram.com/${h}`, value: h, timestamp: 1700000000 }],
      }))
    ),
    makeDemoVirtualFile(
      'connections/followers_and_following/following.json',
      {
        relationships_following: followingHandles.map((h) => ({
          title: h,
          string_list_data: [{ href: `https://www.instagram.com/${h}`, timestamp: 1700000000 }],
        })),
      }
    )
  );

  // Watch history (Slide 11)
  files.push(
    makeDemoVirtualFile(
      'ads_information/ads_and_topics/posts_viewed.json',
      {
        impressions_history_posts_seen: Array.from({ length: 8420 }, (_, i) => ({
          string_map_data: {
            Author: { value: `creator_${i % 120}` },
            Time: { timestamp: Math.floor(tsAt(i % 12, (i % 28) + 1, 22, 0) / 1000) },
          },
        })),
      }
    ),
    makeDemoVirtualFile(
      'ads_information/ads_and_topics/videos_watched.json',
      {
        impressions_history_videos_watched: Array.from({ length: 5340 }, (_, i) => ({
          string_map_data: {
            Author: { value: `reel_maker_${i % 90}` },
            Time: { timestamp: Math.floor(tsAt(i % 12, (i % 28) + 1, 23, 0) / 1000) },
          },
        })),
      }
    ),
    makeDemoVirtualFile(
      'your_instagram_activity/saved/saved_posts.json',
      {
        saved_saved_media: Array.from({ length: 342 }, (_, i) => ({
          title: `saved_creator_${i % 40}`,
          string_map_data: {
            'Saved on': {
              timestamp: Math.floor(tsAt(i % 12, (i % 28) + 1, 18, 0) / 1000),
            },
          },
        })),
      }
    )
  );

  return files;
}
