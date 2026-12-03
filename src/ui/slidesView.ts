import type { Chart } from 'chart.js';
import html2canvas from 'html2canvas';
import type {
  ContactRank,
  ParsedArchive,
  WrappedReport,
} from '../types';
import {
  MONTH_FULL_NAMES,
  escapeHtml,
  formatHourLabel,
  formatHumanDate,
  formatLocalDateKey,
} from '../utils/encoding';
import { renderHourlyChart, renderMonthlyChart } from './charts';

export interface SlidesViewCallbacks {
  onYearChange: (year: number) => void;
  onSelfNameChange: (selfName: string) => void;
  onResetUpload: () => void;
}

interface SlideDefinition {
  id: string;
  themeClass: string;
  serial: string;
  html: string;
}

function getDaysDenominator(year: number): number {
  const now = new Date();
  if (year === now.getFullYear()) {
    const start = new Date(year, 0, 1);
    const diff = Math.floor((now.getTime() - start.getTime()) / 86_400_000) + 1;
    return Math.max(1, diff);
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return isLeap ? 366 : 365;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

function animateCountUp(el: HTMLElement): void {
  if (el.dataset.animated === 'true') return;
  const target = Number(el.dataset.countup ?? '0');
  if (!Number.isFinite(target)) return;

  el.dataset.animated = 'true';
  if (target === 0 || prefersReducedMotion()) {
    el.textContent = target.toLocaleString();
    return;
  }

  const duration = 920;
  const start = performance.now();

  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / duration);
    const eased = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
    const current = Math.round(target * eased);
    el.textContent = current.toLocaleString();
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = target.toLocaleString();
    }
  };

  requestAnimationFrame(step);
}

function renderContactRankList(contacts: ContactRank[]): string {
  if (contacts.length === 0) {
    return `<div class="poster-card"><p class="hero-caption">No chats recorded in this filter.</p></div>`;
  }
  const maxTotal = Math.max(...contacts.map((c) => c.totalMessages), 1);

  return contacts
    .map((c, idx) => {
      const pct = Math.max(8, Math.round((c.totalMessages / maxTotal) * 100));
      const isFirst = idx === 0;
      const groupBadge = c.isGroup ? ' · Group' : '';
      const shareTag = c.sharesSent > 0 ? ` · ${c.sharesSent} shares` : '';
      return `
        <div class="rank-item ${isFirst ? 'is-first' : ''}">
          <div class="rank-row-top">
            <div class="rank-name-wrap">
              <span class="rank-badge">${idx + 1}</span>
              <span class="rank-name">${escapeHtml(c.name)}</span>
            </div>
            <span class="rank-count">${c.totalMessages.toLocaleString()} msgs${groupBadge}${isFirst ? shareTag : ''}</span>
          </div>
          <div class="css-bar-track">
            <div class="css-bar-fill" data-bar-width style="--bar-width: ${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');
}

function buildHeatmapHtml(year: number, dailyCounts: Record<string, number>): string {
  const counts = Object.values(dailyCounts);
  const maxDay = counts.length > 0 ? Math.max(...counts) : 0;

  const jan1 = new Date(year, 0, 1);
  const dec31 = new Date(year, 11, 31);
  const leadingPad = jan1.getDay();
  const cells: string[] = [];

  for (let p = 0; p < leadingPad; p++) {
    cells.push(`<div class="heatmap-cell" style="opacity:0; pointer-events:none;"></div>`);
  }

  for (let d = new Date(jan1); d <= dec31; d.setDate(d.getDate() + 1)) {
    const key = formatLocalDateKey(d.getTime());
    const count = dailyCounts[key] ?? 0;
    let level = 0;
    if (count > 0 && maxDay > 0) {
      const ratio = count / maxDay;
      if (ratio >= 0.75) level = 4;
      else if (ratio >= 0.45) level = 3;
      else if (ratio >= 0.2) level = 2;
      else level = 1;
    }
    cells.push(
      `<div class="heatmap-cell" data-date="${key}" data-count="${count}" data-level="${level}" title="${key}: ${count} sent"></div>`
    );
  }

  return `
    <div id="heatmap-inspector" class="heatmap-inspector">
      <span>Tap any square to inspect date</span>
      <span style="color:#6ee7b7;">${year}</span>
    </div>
    <div class="heatmap-grid" id="heatmap-grid">${cells.join('')}</div>
    <div class="heatmap-legend">
      <span>Less</span>
      <span class="heatmap-cell" data-level="0"></span>
      <span class="heatmap-cell" data-level="1"></span>
      <span class="heatmap-cell" data-level="2"></span>
      <span class="heatmap-cell" data-level="3"></span>
      <span class="heatmap-cell" data-level="4"></span>
      <span>More</span>
    </div>
  `;
}

function posterHead(serial: string, year: number, title: string): string {
  return `
    <div data-reveal="1">
      <div class="poster-frame-head">
        <span class="poster-serial">${escapeHtml(serial)}</span>
        <span class="poster-year-stamp">${year} Edition</span>
      </div>
      <div class="poster-title-mask">
        <h2 class="slide-heading">${title}</h2>
      </div>
    </div>
  `;
}

function posterFoot(leftLabel: string, rightCue = 'Swipe ↑'): string {
  return `
    <div class="poster-frame-foot" data-reveal="4">
      <span>${escapeHtml(leftLabel)}</span>
      <span class="swipe-up-cue">${escapeHtml(rightCue)}</span>
    </div>
  `;
}

function buildSlidesList(report: WrappedReport): SlideDefinition[] {
  const slides: SlideDefinition[] = [];
  const msg = report.messages;
  const daysDenom = getDaysDenominator(report.year);

  // Slide 1: Total Messages Sent (v1) + YoY + Shares/Voice/Reactions
  if (msg) {
    const dailyAvg = Math.max(1, Math.round(msg.totalSent / daysDenom));
    const yoyHtml =
      report.yoyMessagesDeltaPct !== null && report.previousYear !== null
        ? `<span class="yoy-delta-pill ${report.yoyMessagesDeltaPct < 0 ? 'is-down' : ''}">
            ${report.yoyMessagesDeltaPct >= 0 ? '↑ +' : '↓ '}${report.yoyMessagesDeltaPct}% vs ${report.previousYear}
          </span>`
        : '';

    slides.push({
      id: 'slide-1-messages',
      themeClass: 'slide-theme-1',
      serial: '01 · Direct Messages',
      html: `
        ${posterHead('01 · Direct Messages', report.year, 'You kept the chat alive.')}
        <div class="slide-center-block" data-reveal="2">
          ${yoyHtml}
          <div class="hero-halo">
            <div class="hero-metric" data-countup="${msg.totalSent}">0</div>
          </div>
          <div class="hero-unit">messages sent</div>
          <p class="hero-caption">
            Averaging roughly <strong>${dailyAvg.toLocaleString()}</strong> DMs every single day across ${report.year}.
          </p>
        </div>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <div class="stat-chip-row is-three" data-reveal="3">
            <div class="stat-chip">
              <div class="stat-chip-label">Received</div>
              <div class="stat-chip-val">${msg.totalReceived.toLocaleString()}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Shares Sent</div>
              <div class="stat-chip-val">${msg.sharesSent.toLocaleString()}</div>
            </div>
            <div class="stat-chip">
              <div class="stat-chip-label">Reactions</div>
              <div class="stat-chip-val">${msg.reactionsGiven.toLocaleString()}</div>
            </div>
          </div>
          ${posterFoot(
            msg.voiceNotesSent > 0
              ? `${report.selfName} · ${msg.voiceNotesSent} voice notes`
              : report.selfName
          )}
        </div>
      `,
    });

    // Slide 2: Top 5 People You Chat With (v1)
    const defaultContacts =
      msg.topDirectContacts.length > 0
        ? msg.topDirectContacts
        : msg.topAllContacts;
    const hasGroupToggle =
      msg.groupThreadsCount > 0 && msg.topDirectContacts.length > 0;

    slides.push({
      id: 'slide-2-top-contacts',
      themeClass: 'slide-theme-2',
      serial: '02 · Inner Circle',
      html: `
        <div data-reveal="1" style="display:flex; flex-direction:column; gap:10px;">
          <div class="poster-frame-head" style="margin-bottom:0;">
            <span class="poster-serial">02 · Inner Circle</span>
            <span class="poster-year-stamp">${report.year} Edition</span>
          </div>
          <div class="poster-title-mask">
            <h2 class="slide-heading">Your Top 5 Chats</h2>
          </div>
          ${
            hasGroupToggle
              ? `
            <div class="segmented-toggle" id="contacts-mode-toggle" style="align-self:flex-start;">
              <button type="button" class="segmented-btn is-active" data-mode="direct">1-on-1</button>
              <button type="button" class="segmented-btn" data-mode="all">Include Groups (${msg.groupThreadsCount})</button>
            </div>
          `
              : ''
          }
        </div>
        <div id="top-contacts-list" class="rank-list" data-reveal="2">
          ${renderContactRankList(defaultContacts)}
        </div>
        ${posterFoot(
          msg.topShareRecipient
            ? `Most reels sent to ${msg.topShareRecipient.name}`
            : defaultContacts[0]
              ? `#1 ${defaultContacts[0].name}`
              : 'Ranked by total volume'
        )}
      `,
    });

    // Slide 3: Night Owl / Early Bird (v1) — Chart.js 24-hour chart
    slides.push({
      id: 'slide-3-chronotype',
      themeClass: 'slide-theme-3',
      serial: '03 · 24-Hour Rhythm',
      html: `
        <div data-reveal="1" style="display:flex; flex-direction:column; gap:10px;">
          <div class="poster-frame-head" style="margin-bottom:0;">
            <span class="poster-serial">03 · 24-Hour Rhythm</span>
            <span class="poster-year-stamp">${report.year} Edition</span>
          </div>
          <div class="poster-title-mask">
            <h2 class="slide-heading">When you text the most</h2>
          </div>
          <div class="chronotype-pill">
            <span>${msg.chronotype.emoji}</span>
            <span>${escapeHtml(msg.chronotype.label)}</span>
          </div>
        </div>
        <div class="chart-card" data-reveal="2">
          <div style="display:flex; justify-content:space-between; align-items:baseline;">
            <span class="stat-chip-label">Peak Hour</span>
            <span style="font-family:var(--font-display); font-weight:900; font-size:1.2rem; color:#f9a8d4;">
              ${formatHourLabel(msg.chronotype.peakHour)}
            </span>
          </div>
          <div class="chart-canvas-wrap">
            <canvas id="chart-hourly"></canvas>
          </div>
        </div>
        <div style="display:flex; flex-direction:column; gap:10px;">
          <p class="hero-caption" data-reveal="3">${escapeHtml(msg.chronotype.description)}</p>
          ${posterFoot('24H Chronotype')}
        </div>
      `,
    });

    // Slide 4: Busiest Day & Month (v2) — Chart.js 12-month chart + Interactive CSS Heatmap toggle
    slides.push({
      id: 'slide-4-busiest',
      themeClass: 'slide-theme-4',
      serial: '04 · Peak Activity',
      html: `
        <div data-reveal="1" style="display:flex; flex-direction:column; gap:10px;">
          <div class="poster-frame-head" style="margin-bottom:0;">
            <span class="poster-serial">04 · Peak Activity</span>
            <span class="poster-year-stamp">${report.year} Edition</span>
          </div>
          <div class="poster-title-mask">
            <h2 class="slide-heading">Busiest day &amp; month</h2>
          </div>
          <div class="segmented-toggle" id="busiest-view-toggle" style="align-self:flex-start;">
            <button type="button" class="segmented-btn is-active" data-view="chart">Monthly Chart</button>
            <button type="button" class="segmented-btn" data-view="heatmap">Year Heatmap</button>
          </div>
        </div>

        <div class="poster-card" data-reveal="2" style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
          <div>
            <div class="stat-chip-label">Busiest Single Day</div>
            <div style="font-family:var(--font-display); font-size:1.35rem; font-weight:900; margin-top:3px;">
              ${msg.peakDay ? formatHumanDate(msg.peakDay.date) : 'No messages'}
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-family:var(--font-display); font-size:1.95rem; font-weight:900; color:#34d399; font-variant-numeric:tabular-nums;">
              ${msg.peakDay ? msg.peakDay.count.toLocaleString() : '0'}
            </div>
            <div style="font-size:0.7rem; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:var(--text-muted);">DMs sent</div>
          </div>
        </div>

        <div class="chart-card" data-reveal="3">
          <div id="monthly-chart-wrap" class="chart-view-wrap">
            <div style="display:flex; justify-content:space-between; margin-bottom:6px; font-size:0.8rem; align-items:baseline;">
              <span class="stat-chip-label">Peak Month</span>
              <span style="font-weight:800; color:#6ee7b7;">
                ${
                  msg.peakMonth
                    ? `${MONTH_FULL_NAMES[msg.peakMonth.monthIndex]} (${msg.peakMonth.count.toLocaleString()})`
                    : '—'
                }
              </span>
            </div>
            <div class="chart-canvas-wrap" style="height:185px;">
              <canvas id="chart-monthly"></canvas>
            </div>
          </div>
          <div id="yearly-heatmap-wrap" class="heatmap-wrap">
            ${buildHeatmapHtml(report.year, msg.dailyCounts)}
          </div>
        </div>
        ${posterFoot(`${report.year} Calendar`)}
      `,
    });

    // Slide 5: Longest Streak (v1)
    slides.push({
      id: 'slide-5-streak',
      themeClass: 'slide-theme-5',
      serial: '05 · Consistency',
      html: `
        ${posterHead('05 · Consistency', report.year, 'Longest DM Streak')}
        <div class="slide-center-block" data-reveal="2">
          <div style="display:flex; align-items:baseline; gap:12px; flex-wrap:wrap;">
            <span class="hero-metric" data-countup="${msg.streak.days}">0</span>
            <span class="hero-unit">days</span>
          </div>
          <p class="hero-caption">
            ${
              msg.streak.startDate && msg.streak.endDate
                ? `Unbroken run from <strong>${formatHumanDate(msg.streak.startDate)}</strong> to <strong>${formatHumanDate(msg.streak.endDate)}</strong>.`
                : 'No consecutive streak recorded yet.'
            }
          </p>
        </div>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="poster-card" data-reveal="3" style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:0.84rem; color:var(--text-secondary);">Active chat days in ${report.year}</span>
            <span style="font-family:var(--font-display); font-size:1.38rem; font-weight:900; font-variant-numeric:tabular-nums;">
              ${msg.streak.activeDays} / ${daysDenom}
            </span>
          </div>
          ${posterFoot('Daily Cadence')}
        </div>
      `,
    });

    // Slide 6: Top Words & Emojis (v1) + #1 DM Reaction
    const topWordsHtml =
      msg.topWords.length > 0
        ? msg.topWords
            .map(
              (w, i) => `
          <span class="word-chip ${i < 3 ? 'is-top' : ''}">
            <span>${escapeHtml(w.word)}</span>
            <span class="word-chip-count">${w.count.toLocaleString()}</span>
          </span>`
            )
            .join('')
        : `<span class="hero-caption">Not enough text messages to rank words.</span>`;

    const emojiRowHtml = msg.topEmojis
      .slice(1)
      .map(
        (e) =>
          `<span class="emoji-pill">${escapeHtml(e.emoji)} <span>${e.count.toLocaleString()}</span></span>`
      )
      .join('');

    const reactionBadgeHtml = msg.topReactionEmoji
      ? `<span class="emoji-pill" style="border-color:rgba(249,168,212,0.45); background:rgba(244,114,182,0.18);">Top DM reaction ${escapeHtml(msg.topReactionEmoji.emoji)} ${msg.topReactionEmoji.count.toLocaleString()}</span>`
      : '';

    slides.push({
      id: 'slide-6-words-emojis',
      themeClass: 'slide-theme-6',
      serial: '06 · Vocabulary',
      html: `
        ${posterHead('06 · Vocabulary', report.year, 'Signature words &amp; emojis')}

        <div class="giant-emoji-card" data-reveal="2">
          <div class="giant-emoji-glyph">${msg.topEmoji ? escapeHtml(msg.topEmoji.emoji) : '💬'}</div>
          <div>
            <div class="stat-chip-label">#1 Signature Emoji</div>
            <div style="font-family:var(--font-display); font-size:1.5rem; font-weight:900; margin-top:2px;">
              ${msg.topEmoji ? `${msg.topEmoji.count.toLocaleString()} times` : 'No emojis'}
            </div>
            <div class="emoji-pills-row" style="margin-top:8px;">
              ${emojiRowHtml}
              ${reactionBadgeHtml}
            </div>
          </div>
        </div>

        <div class="poster-card" data-reveal="3" style="display:flex; flex-direction:column; gap:10px;">
          <div class="stat-chip-label">Top 10 Words</div>
          <div class="words-cloud">${topWordsHtml}</div>
        </div>
        ${posterFoot('Text Lexicon')}
      `,
    });
  }

  // Slide 7: Likes Given (v2)
  if (report.likes) {
    const likes = report.likes;
    const maxLikes = Math.max(...likes.topAccounts.map((a) => a.count), 1);
    const accountsHtml =
      likes.topAccounts.length > 0
        ? likes.topAccounts
            .map((a, idx) => {
              const pct = Math.max(10, Math.round((a.count / maxLikes) * 100));
              return `
                <div class="rank-item ${idx === 0 ? 'is-first' : ''}">
                  <div class="rank-row-top">
                    <div class="rank-name-wrap">
                      <span class="rank-badge">${idx + 1}</span>
                      <span class="rank-name">@${escapeHtml(a.account)}</span>
                    </div>
                    <span class="rank-count">${a.count.toLocaleString()} likes</span>
                  </div>
                  <div class="css-bar-track">
                    <div class="css-bar-fill" data-bar-width style="--bar-width: ${pct}%"></div>
                  </div>
                </div>
              `;
            })
            .join('')
        : `<div class="poster-card"><p class="hero-caption">No liked posts found for ${report.year}.</p></div>`;

    slides.push({
      id: 'slide-7-likes',
      themeClass: 'slide-theme-7',
      serial: '07 · Double Taps',
      html: `
        ${posterHead('07 · Double Taps', report.year, 'Posts you loved')}
        <div data-reveal="2">
          <div class="hero-metric hero-metric-compact" data-countup="${likes.totalLikes}">0</div>
          <div class="hero-unit">likes given</div>
        </div>
        <div class="rank-list" data-reveal="3">
          ${accountsHtml}
        </div>
        ${posterFoot('Top Liked Creators')}
      `,
    });
  }

  // Slide 8: Comments Written (v2)
  if (report.comments) {
    const comments = report.comments;
    slides.push({
      id: 'slide-8-comments',
      themeClass: 'slide-theme-8',
      serial: '08 · In The Replies',
      html: `
        ${posterHead('08 · In The Replies', report.year, 'Your comment footprint')}
        <div class="slide-center-block" data-reveal="2">
          <div class="hero-metric" data-countup="${comments.totalComments}">0</div>
          <div class="hero-unit">comments written</div>
        </div>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="poster-card" data-reveal="3" style="display:flex; flex-direction:column; gap:8px;">
            <div class="stat-chip-label">Top Comment Spotlight</div>
            <div style="font-family:var(--font-display); font-size:1.34rem; font-weight:900; line-height:1.22;">
              ${
                comments.topAccount
                  ? `Most active in comments on <span style="color:#6ee7b7;">@${escapeHtml(comments.topAccount.account)}</span>`
                  : `No comments written in ${report.year}`
              }
            </div>
            ${
              comments.topAccount
                ? `<div style="font-size:0.84rem; color:var(--text-secondary);">${comments.topAccount.count.toLocaleString()} comments dropped there</div>`
                : ''
            }
          </div>
          ${posterFoot('Public Replies')}
        </div>
      `,
    });
  }

  // Slide 9: Story Activity (v2)
  if (report.stories) {
    const s = report.stories;
    slides.push({
      id: 'slide-9-stories',
      themeClass: 'slide-theme-9',
      serial: '09 · 24H Moments',
      html: `
        <div data-reveal="1">
          <div class="poster-frame-head">
            <span class="poster-serial">09 · 24H Moments</span>
            <span class="poster-year-stamp">${report.year} Edition</span>
          </div>
          <div class="poster-title-mask">
            <h2 class="slide-heading">Story Activity</h2>
          </div>
          <p class="hero-caption" style="margin-top:8px;">
            <strong>${s.totalInteractions.toLocaleString()}</strong> total story taps, poll votes, and slider drags in ${report.year}.
          </p>
        </div>
        <div class="story-cards-stack" data-reveal="2">
          <div class="story-stat-card">
            <div class="story-stat-left">
              <div class="story-stat-icon">❤️</div>
              <div>
                <div style="font-weight:800;">Story Likes</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">Quick-tap hearts</div>
              </div>
            </div>
            <div class="story-stat-value" data-countup="${s.storyLikes}">0</div>
          </div>

          <div class="story-stat-card">
            <div class="story-stat-left">
              <div class="story-stat-icon">📊</div>
              <div>
                <div style="font-weight:800;">Poll Votes</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">Weighing in</div>
              </div>
            </div>
            <div class="story-stat-value" data-countup="${s.pollVotes}">0</div>
          </div>

          <div class="story-stat-card">
            <div class="story-stat-left">
              <div class="story-stat-icon">🎚️</div>
              <div>
                <div style="font-weight:800;">Slider Interactions</div>
                <div style="font-size:0.75rem; color:var(--text-muted);">Emoji reactions dragged</div>
              </div>
            </div>
            <div class="story-stat-value" data-countup="${s.sliderInteractions}">0</div>
          </div>
        </div>
        ${posterFoot('Story Reactions')}
      `,
    });
  }

  // Slide 10: Followers vs Following (v2)
  if (report.connections) {
    const c = report.connections;
    const previewHtml = c.notFollowingBackPreview
      .map((acct) => `<span class="handle-pill">@${escapeHtml(acct)}</span>`)
      .join('');

    slides.push({
      id: 'slide-10-connections',
      themeClass: 'slide-theme-10',
      serial: '10 · Social Graph',
      html: `
        ${posterHead('10 · Social Graph', report.year, 'Followers vs Following')}

        <div class="connections-grid" data-reveal="2">
          <div class="poster-card">
            <div class="stat-chip-label">Followers</div>
            <div style="font-family:var(--font-display); font-size:2.25rem; font-weight:900; margin-top:4px; font-variant-numeric:tabular-nums;" data-countup="${c.followersCount}">0</div>
          </div>
          <div class="poster-card">
            <div class="stat-chip-label">Following</div>
            <div style="font-family:var(--font-display); font-size:2.25rem; font-weight:900; margin-top:4px; font-variant-numeric:tabular-nums;" data-countup="${c.followingCount}">0</div>
          </div>
        </div>

        <div class="connections-highlight-card" data-reveal="3">
          <div style="display:flex; align-items:baseline; gap:10px;">
            <span class="hero-metric hero-metric-compact" data-countup="${c.notFollowingBackCount}">0</span>
          </div>
          <div style="font-family:var(--font-display); font-size:1.25rem; font-weight:900;">
            people don’t follow you back
          </div>
          <div style="font-size:0.8rem; color:var(--text-secondary);">
            ${c.mutualCount.toLocaleString()} mutual connections
          </div>
          ${previewHtml ? `<div class="handle-preview-list">${previewHtml}</div>` : ''}
        </div>
        ${posterFoot('Network Ratio')}
      `,
    });
  }

  // Slide 11: Watch Time Proxy (v2) + Saved Posts
  if (report.watch) {
    const w = report.watch;
    slides.push({
      id: 'slide-11-watch',
      themeClass: 'slide-theme-11',
      serial: '11 · Watch Proxy',
      html: `
        ${posterHead('11 · Watch Proxy', report.year, 'The Reels Rabbit Hole')}

        <div class="slide-center-block" data-reveal="2">
          <div class="hero-metric" data-countup="${w.videosWatched}">0</div>
          <div class="hero-unit">reels watched</div>
          <p class="hero-caption">
            You watched <strong>${w.videosWatched.toLocaleString()}</strong> reels ${w.usedAllTimeFallback ? 'in your recent window' : `in ${report.year}`}.
          </p>
        </div>

        <div style="display:flex; flex-direction:column; gap:12px;">
          <div class="poster-card" data-reveal="3" style="display:flex; flex-direction:column; gap:8px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:0.86rem; color:var(--text-secondary);">Posts viewed</span>
              <span style="font-family:var(--font-display); font-size:1.45rem; font-weight:900; font-variant-numeric:tabular-nums;" data-countup="${w.postsViewed}">0</span>
            </div>
            ${
              w.savedPostsCount !== null
                ? `<div style="display:flex; justify-content:space-between; align-items:center; padding-top:6px; border-top:1px solid var(--poster-hairline);">
                    <span style="font-size:0.86rem; color:var(--text-secondary);">Posts saved</span>
                    <span style="font-family:var(--font-display); font-size:1.3rem; font-weight:900; color:#7dd3fc; font-variant-numeric:tabular-nums;" data-countup="${w.savedPostsCount}">0</span>
                  </div>`
                : ''
            }
            ${
              w.fallbackYearsNote
                ? `<div style="font-size:0.72rem; color:var(--text-muted);">${escapeHtml(w.fallbackYearsNote)}</div>`
                : ''
            }
          </div>
          ${posterFoot('Feed & Reels')}
        </div>
      `,
    });
  }

  // Slide 12: Collector's Edition Personality Poster (Final Slide) (v1)
  const p = report.personality;
  const statsBoxesHtml = p.highlights
    .map((h, idx) => {
      const isWide =
        p.highlights.length % 2 === 1 && idx === p.highlights.length - 1;
      return `
        <div class="personality-stat-box ${isWide ? 'is-wide' : ''}">
          <div class="personality-stat-label">${escapeHtml(h.label)}</div>
          <div class="personality-stat-value">${escapeHtml(h.value)}</div>
        </div>
      `;
    })
    .join('');

  slides.push({
    id: 'slide-12-personality',
    themeClass: 'slide-theme-12',
    serial: '12 · Collector Poster',
    html: `
      <div data-reveal="1">
        <div class="poster-frame-head" style="margin-bottom:0;">
          <span class="poster-serial">12 · Final Poster</span>
          <span class="poster-year-stamp">${report.year} Edition</span>
        </div>
      </div>

      <div id="personality-export-card" class="personality-export-card" data-reveal="2">
        <div class="personality-masthead">
          <span class="personality-year-tag">InstaWrapped · ${report.year}</span>
          <span style="font-size:0.76rem; font-weight:800; color:rgba(255,255,255,0.88);">
            ${escapeHtml(report.selfName)}
          </span>
        </div>

        <span class="personality-badge" style="border: 1px solid ${p.accentColor};">
          ${escapeHtml(p.badge)}
        </span>

        <div>
          <h2 class="personality-title">${escapeHtml(p.title)}</h2>
          <p class="personality-subtitle" style="margin-top:6px;">
            ${escapeHtml(p.subtitle)}
          </p>
        </div>

        <div class="personality-stats-grid">
          ${statsBoxesHtml}
        </div>

        <div class="personality-footer">
          <span>Poster No. ${report.year}-12</span>
          <span>${msg?.topEmoji ? `Seal ${escapeHtml(msg.topEmoji.emoji)}` : `${report.year} Wrapped`}</span>
        </div>
      </div>

      <div class="story-action-row" data-reveal="3">
        <button type="button" id="btn-download-png" class="btn btn-download-png" style="flex:1;">
          📸 Save ${report.year} Poster PNG
        </button>
        <button type="button" id="btn-share-poster" class="btn btn-share-native" title="Share to Instagram Stories / Apps">
          ↗ Share
        </button>
      </div>
    `,
  });

  return slides;
}

export function renderSlidesView(
  phoneContainer: HTMLElement,
  desktopControlsContainer: HTMLElement | null,
  archive: ParsedArchive,
  report: WrappedReport,
  callbacks: SlidesViewCallbacks
): () => void {
  const slides = buildSlidesList(report);
  const activeCharts: Chart[] = [];
  let activeIndex = 0;
  let isAutoPlaying = false;
  let autoPlayTimer: number | null = null;

  const yearOptions = archive.availableYears
    .map(
      (y) =>
        `<option value="${y}" ${y === report.year ? 'selected' : ''}>${y}</option>`
    )
    .join('');

  const selfOptions =
    archive.selfNameCandidates.length > 1
      ? `<select id="select-self-name" class="glass-chip-select" aria-label="Select your display name" title="Your display name in DMs">
          ${archive.selfNameCandidates
            .map(
              (name) =>
                `<option value="${escapeHtml(name)}" ${
                  name === report.selfName ? 'selected' : ''
                }>${escapeHtml(name)}</option>`
            )
            .join('')}
        </select>`
      : '';

  const segmentsHtml = slides
    .map(
      (s, i) => `
      <div class="story-progress-segment ${i === 0 ? 'is-active' : ''}" data-slide-jump="${i}" title="${escapeHtml(s.serial)}">
        <div class="story-progress-segment-fill"></div>
      </div>`
    )
    .join('');

  const sectionsHtml = slides
    .map(
      (s, i) => `
      <section class="slide ${s.themeClass} ${i === 0 ? 'is-visible' : ''}" data-slide-index="${i}" id="${s.id}">
        <div class="poster-orb poster-orb-a" aria-hidden="true"></div>
        <div class="poster-orb poster-orb-b" aria-hidden="true"></div>
        ${s.html}
      </section>`
    )
    .join('');

  phoneContainer.innerHTML = `
    <div class="story-shell" id="story-shell">
      <div class="poster-grain" id="poster-grain" aria-hidden="true"></div>
      <div class="story-topbar" id="story-topbar">
        <div class="story-progress-bars" id="story-progress-bars">
          ${segmentsHtml}
        </div>
        <div class="story-meta-row">
          <div class="story-controls-left">
            <select id="select-year" class="glass-chip-select" aria-label="Select wrap year">
              ${yearOptions}
            </select>
            ${selfOptions}
            <button type="button" id="btn-new-upload" class="glass-chip-btn">New</button>
          </div>
          <div style="display:flex; align-items:center; gap:5px;">
            <button type="button" id="btn-autoplay" class="glass-chip-btn" title="Auto-play story" aria-label="Toggle story auto-play">▶</button>
            <button type="button" id="btn-save-current" class="glass-chip-btn" title="Save current poster PNG">📸 Save</button>
            <span id="slide-counter-pill" class="slide-counter-pill">1 / ${slides.length}</span>
          </div>
        </div>
      </div>

      <div id="slides-scroller" class="slides-scroller" tabindex="0">
        ${sectionsHtml}
      </div>
    </div>
  `;

  if (desktopControlsContainer) {
    desktopControlsContainer.innerHTML = `
      <button type="button" id="btn-prev-slide" class="nav-circle-btn" aria-label="Previous poster" disabled>↑</button>
      <button type="button" id="btn-next-slide" class="nav-circle-btn" aria-label="Next poster">↓</button>
    `;
  }

  const scroller = phoneContainer.querySelector<HTMLElement>('#slides-scroller')!;
  const topbar = phoneContainer.querySelector<HTMLElement>('#story-topbar')!;
  const grainEl = phoneContainer.querySelector<HTMLElement>('#poster-grain')!;
  const counterPill = phoneContainer.querySelector<HTMLElement>('#slide-counter-pill')!;
  const segments = Array.from(
    phoneContainer.querySelectorAll<HTMLElement>('.story-progress-segment')
  );
  const slideEls = Array.from(
    phoneContainer.querySelectorAll<HTMLElement>('.slide')
  );
  const btnPrev = desktopControlsContainer?.querySelector<HTMLButtonElement>('#btn-prev-slide') ?? null;
  const btnNext = desktopControlsContainer?.querySelector<HTMLButtonElement>('#btn-next-slide') ?? null;
  const btnAutoplay = phoneContainer.querySelector<HTMLButtonElement>('#btn-autoplay')!;
  const btnSaveCurrent = phoneContainer.querySelector<HTMLButtonElement>('#btn-save-current')!;

  const stopAutoPlay = () => {
    isAutoPlaying = false;
    btnAutoplay.textContent = '▶';
    if (autoPlayTimer !== null) {
      window.clearTimeout(autoPlayTimer);
      autoPlayTimer = null;
    }
    segments.forEach((seg) => seg.classList.remove('is-auto-playing'));
  };

  const scheduleAutoPlayAdvance = () => {
    if (autoPlayTimer !== null) {
      window.clearTimeout(autoPlayTimer);
      autoPlayTimer = null;
    }
    segments.forEach((seg, idx) => {
      seg.classList.remove('is-auto-playing');
      if (isAutoPlaying && idx === activeIndex) {
        // Trigger reflow so CSS animation restarts cleanly on the active bar
        void seg.offsetWidth;
        seg.classList.add('is-auto-playing');
      }
    });
    if (!isAutoPlaying) return;
    if (activeIndex >= slides.length - 1) {
      autoPlayTimer = window.setTimeout(() => stopAutoPlay(), 5500);
      return;
    }
    autoPlayTimer = window.setTimeout(() => {
      jumpToSlide(activeIndex + 1);
    }, 5500);
  };

  const updateNavIndicators = (index: number) => {
    activeIndex = index;
    counterPill.textContent = `${index + 1} / ${slides.length}`;
    segments.forEach((seg, idx) => {
      seg.classList.toggle('is-past', idx < index);
      seg.classList.toggle('is-active', idx === index);
    });
    if (btnPrev) btnPrev.disabled = index <= 0;
    if (btnNext) btnNext.disabled = index >= slides.length - 1;
    if (isAutoPlaying) {
      scheduleAutoPlayAdvance();
    }
  };

  const jumpToSlide = (index: number) => {
    const clamped = Math.max(0, Math.min(slides.length - 1, index));
    slideEls[clamped]?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  btnAutoplay.addEventListener('click', () => {
    if (isAutoPlaying) {
      stopAutoPlay();
    } else {
      isAutoPlaying = true;
      btnAutoplay.textContent = '⏸';
      if (activeIndex >= slides.length - 1) {
        jumpToSlide(0);
      } else {
        scheduleAutoPlayAdvance();
      }
    }
  });

  // Pause auto-play if user interacts directly with slide controls/scroll wheel
  scroller.addEventListener(
    'wheel',
    () => {
      if (isAutoPlaying) stopAutoPlay();
    },
    { passive: true }
  );
  scroller.addEventListener(
    'touchstart',
    () => {
      if (isAutoPlaying) stopAutoPlay();
    },
    { passive: true }
  );

  segments.forEach((seg) => {
    seg.addEventListener('click', () => {
      const idx = Number(seg.dataset.slideJump ?? '0');
      jumpToSlide(idx);
    });
  });

  btnPrev?.addEventListener('click', () => {
    stopAutoPlay();
    jumpToSlide(activeIndex - 1);
  });
  btnNext?.addEventListener('click', () => {
    stopAutoPlay();
    jumpToSlide(activeIndex + 1);
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      e.preventDefault();
      stopAutoPlay();
      jumpToSlide(activeIndex + 1);
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      stopAutoPlay();
      jumpToSlide(activeIndex - 1);
    }
  };
  window.addEventListener('keydown', onKeyDown);

  phoneContainer
    .querySelector<HTMLSelectElement>('#select-year')
    ?.addEventListener('change', (e) => {
      stopAutoPlay();
      const y = Number((e.target as HTMLSelectElement).value);
      callbacks.onYearChange(y);
    });

  phoneContainer
    .querySelector<HTMLSelectElement>('#select-self-name')
    ?.addEventListener('change', (e) => {
      stopAutoPlay();
      const name = (e.target as HTMLSelectElement).value;
      callbacks.onSelfNameChange(name);
    });

  phoneContainer
    .querySelector<HTMLButtonElement>('#btn-new-upload')
    ?.addEventListener('click', () => {
      stopAutoPlay();
      callbacks.onResetUpload();
    });

  // Slide 2 toggle: 1-on-1 vs Include Groups
  const contactsToggle = phoneContainer.querySelector<HTMLElement>('#contacts-mode-toggle');
  const contactsListEl = phoneContainer.querySelector<HTMLElement>('#top-contacts-list');
  if (contactsToggle && contactsListEl && report.messages) {
    const msg = report.messages;
    contactsToggle.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-mode]');
      if (!btn) return;
      const mode = btn.dataset.mode;
      contactsToggle.querySelectorAll('.segmented-btn').forEach((b) =>
        b.classList.toggle('is-active', b === btn)
      );
      const list = mode === 'all' ? msg.topAllContacts : msg.topDirectContacts;
      contactsListEl.innerHTML = renderContactRankList(list);
    });
  }

  // Slide 4 toggle: Monthly Chart vs Interactive Year Heatmap
  const busiestToggle = phoneContainer.querySelector<HTMLElement>('#busiest-view-toggle');
  const monthlyChartWrap = phoneContainer.querySelector<HTMLElement>('#monthly-chart-wrap');
  const yearlyHeatmapWrap = phoneContainer.querySelector<HTMLElement>('#yearly-heatmap-wrap');
  if (busiestToggle && monthlyChartWrap && yearlyHeatmapWrap) {
    busiestToggle.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-view]');
      if (!btn) return;
      const view = btn.dataset.view;
      busiestToggle.querySelectorAll('.segmented-btn').forEach((b) =>
        b.classList.toggle('is-active', b === btn)
      );
      if (view === 'heatmap') {
        monthlyChartWrap.classList.add('is-hidden');
        yearlyHeatmapWrap.classList.add('is-active');
      } else {
        monthlyChartWrap.classList.remove('is-hidden');
        yearlyHeatmapWrap.classList.remove('is-active');
      }
    });

    const heatmapGrid = phoneContainer.querySelector<HTMLElement>('#heatmap-grid');
    const heatmapInspector = phoneContainer.querySelector<HTMLElement>('#heatmap-inspector');
    if (heatmapGrid && heatmapInspector) {
      heatmapGrid.addEventListener('click', (e) => {
        const cell = (e.target as HTMLElement).closest<HTMLElement>('.heatmap-cell[data-date]');
        if (!cell) return;
        heatmapGrid
          .querySelectorAll('.heatmap-cell.is-selected')
          .forEach((c) => c.classList.remove('is-selected'));
        cell.classList.add('is-selected');
        const dateKey = cell.dataset.date ?? '';
        const count = Number(cell.dataset.count ?? '0');
        heatmapInspector.innerHTML = `
          <span>${escapeHtml(formatHumanDate(dateKey))}</span>
          <span style="color:#6ee7b7;">${count.toLocaleString()} DMs sent</span>
        `;
      });
    }
  }

  let hourlyChartRendered = false;
  let monthlyChartRendered = false;

  const ensureSlideCharts = (slideEl: HTMLElement) => {
    if (!report.messages) return;
    if (slideEl.id === 'slide-3-chronotype' && !hourlyChartRendered) {
      const canvas = slideEl.querySelector<HTMLCanvasElement>('#chart-hourly');
      if (canvas) {
        hourlyChartRendered = true;
        activeCharts.push(
          renderHourlyChart(
            canvas,
            report.messages.hourlyBins,
            report.messages.chronotype.peakHour
          )
        );
      }
    }
    if (slideEl.id === 'slide-4-busiest' && !monthlyChartRendered) {
      const canvas = slideEl.querySelector<HTMLCanvasElement>('#chart-monthly');
      if (canvas) {
        monthlyChartRendered = true;
        activeCharts.push(
          renderMonthlyChart(
            canvas,
            report.messages.monthlyBins,
            report.messages.peakMonth?.monthIndex ?? null
          )
        );
      }
    }
  };

  const triggerSlideAnimations = (slideEl: HTMLElement) => {
    slideEl.classList.add('is-visible');
    slideEl.querySelectorAll<HTMLElement>('[data-countup]').forEach((el) => {
      animateCountUp(el);
    });
    ensureSlideCharts(slideEl);
  };

  if (slideEls[0]) {
    triggerSlideAnimations(slideEls[0]);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const slideEl = entry.target as HTMLElement;
        const idx = Number(slideEl.dataset.slideIndex ?? '0');
        updateNavIndicators(idx);
        triggerSlideAnimations(slideEl);
      }
    },
    {
      root: scroller,
      threshold: 0.55,
    }
  );

  slideEls.forEach((el) => observer.observe(el));

  const renderElementToBlob = async (
    target: HTMLElement,
    isFullSlide = false
  ): Promise<Blob | null> => {
    if (isFullSlide) {
      topbar.classList.add('is-hidden-for-capture');
      grainEl.classList.add('is-hidden-for-capture');
      target.classList.add('is-capturing-poster');
    } else {
      target.classList.add('is-capturing');
    }

    try {
      const canvas = await html2canvas(target, {
        scale: 3,
        backgroundColor: '#090b14',
        useCORS: true,
        logging: false,
      });
      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/png')
      );
    } finally {
      topbar.classList.remove('is-hidden-for-capture');
      grainEl.classList.remove('is-hidden-for-capture');
      target.classList.remove('is-capturing-poster');
      target.classList.remove('is-capturing');
    }
  };

  const triggerDownloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  // Topbar: Save currently visible poster (Slides 1..12)
  btnSaveCurrent.addEventListener('click', async () => {
    const currentSlide = slideEls[activeIndex];
    if (!currentSlide) return;
    const orig = btnSaveCurrent.textContent ?? '📸 Save';
    btnSaveCurrent.disabled = true;
    btnSaveCurrent.textContent = '...';
    try {
      const blob = await renderElementToBlob(currentSlide, true);
      if (blob) {
        triggerDownloadBlob(
          blob,
          `instawrapped-${report.year}-poster-${activeIndex + 1}.png`
        );
      }
    } catch (err) {
      console.error('Failed to save current poster:', err);
    } finally {
      btnSaveCurrent.disabled = false;
      btnSaveCurrent.textContent = orig;
    }
  });

  // Slide 12: Download Poster PNG & Native Share
  const downloadBtn = phoneContainer.querySelector<HTMLButtonElement>('#btn-download-png');
  const shareBtn = phoneContainer.querySelector<HTMLButtonElement>('#btn-share-poster');
  const exportCard = phoneContainer.querySelector<HTMLElement>('#personality-export-card');

  if (downloadBtn && exportCard) {
    downloadBtn.addEventListener('click', async () => {
      const originalText = downloadBtn.textContent ?? 'Save Poster PNG';
      downloadBtn.disabled = true;
      downloadBtn.textContent = 'Rendering Poster PNG...';
      try {
        const blob = await renderElementToBlob(exportCard, false);
        if (blob) {
          triggerDownloadBlob(blob, `instawrapped-poster-${report.year}.png`);
        }
      } catch (err) {
        console.error('Failed to export PNG:', err);
      } finally {
        downloadBtn.disabled = false;
        downloadBtn.textContent = originalText;
      }
    });
  }

  if (shareBtn && exportCard) {
    shareBtn.addEventListener('click', async () => {
      const originalText = shareBtn.textContent ?? '↗ Share';
      shareBtn.disabled = true;
      shareBtn.textContent = '...';
      try {
        const blob = await renderElementToBlob(exportCard, false);
        if (blob) {
          const filename = `instawrapped-poster-${report.year}.png`;
          const file = new File([blob], filename, { type: 'image/png' });
          const nav = navigator as Navigator & {
            canShare?: (data: ShareData) => boolean;
          };
          if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
            await nav.share({
              title: `My ${report.year} InstaWrapped`,
              text: `${report.personality.title} — InstaWrapped ${report.year}`,
              files: [file],
            });
          } else {
            triggerDownloadBlob(blob, filename);
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          console.error('Failed to share poster:', err);
        }
      } finally {
        shareBtn.disabled = false;
        shareBtn.textContent = originalText;
      }
    });
  }

  return () => {
    stopAutoPlay();
    observer.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    activeCharts.forEach((c) => c.destroy());
    if (desktopControlsContainer) {
      desktopControlsContainer.innerHTML = '';
    }
  };
}
