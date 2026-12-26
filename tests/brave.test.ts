import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  createTab,
  hostOf,
  internalPageFromUrl,
  isDirectMediaUrl,
  prettyHost,
  resolveInput,
  titleForUrl,
} from '../src/components/android/apps/brave/model';
import { buildSiteShield, effectiveShieldPrefs } from '../src/components/android/apps/brave/shields';
import { vimeoIdOf, youtubeIdOf } from '../src/components/android/apps/brave/media';
import { estimateReadMinutes, stripMarkdown, summarizeText } from '../src/components/android/apps/brave/text';

test('resolveInput treats bare hosts as https URLs', () => {
  assert.equal(resolveInput('example.org', 'brave'), 'https://example.org');
  assert.equal(resolveInput('https://example.org/a?b=1', 'brave'), 'https://example.org/a?b=1');
  assert.equal(resolveInput('localhost:3000', 'brave'), 'http://localhost:3000');
});

test('resolveInput searches with the configured engine', () => {
  assert.match(resolveInput('brave shields', 'brave'), /^https:\/\/search\.brave\.com\/search\?q=brave%20shields$/);
  assert.match(resolveInput('brave shields', 'duckduckgo'), /^https:\/\/duckduckgo\.com\/\?q=/);
});

test('resolveInput supports Brave-style bangs', () => {
  assert.match(resolveInput('!w Brave browser', 'brave'), /^https:\/\/en\.m\.wikipedia\.org/);
  assert.match(resolveInput('!g brave vpn', 'brave'), /^https:\/\/www\.google\.com\/search/);
});

test('internal URLs round-trip to page ids', () => {
  assert.equal(internalPageFromUrl(''), 'newtab');
  assert.equal(internalPageFromUrl('brave://newtab'), 'newtab');
  assert.equal(internalPageFromUrl('brave://vpn'), 'vpn');
  assert.equal(internalPageFromUrl('brave://nope'), null);
  assert.equal(resolveInput('brave://rewards', 'brave'), 'brave://rewards');
  assert.equal(resolveInput('brave://unknown', 'brave'), 'brave://newtab');
});

test('titles and hosts are derived from URLs', () => {
  assert.equal(hostOf('https://www.youtube.com/watch?v=abc'), 'youtube.com');
  assert.equal(titleForUrl('brave://downloads'), 'Downloads');
  assert.equal(prettyHost('https://example.org/docs/'), 'example.org/docs');
  const tab = createTab('https://en.m.wikipedia.org/wiki/Brave', true);
  assert.equal(tab.private, true);
  assert.deepEqual(tab.history, ['https://en.m.wikipedia.org/wiki/Brave']);
  assert.equal(tab.historyIndex, 0);
});

test('media URL detection covers files and playlists', () => {
  assert.equal(isDirectMediaUrl('https://cdn.example/clip.mp4'), true);
  assert.equal(isDirectMediaUrl('https://cdn.example/song.flac'), true);
  assert.equal(isDirectMediaUrl('https://cdn.example/live.m3u8'), true);
  assert.equal(isDirectMediaUrl('https://cdn.example/page.html'), false);
});

test('youtube and vimeo ids are extracted from every URL shape', () => {
  assert.equal(youtubeIdOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeIdOf('https://youtu.be/dQw4w9WgXcQ?t=30'), 'dQw4w9WgXcQ');
  assert.equal(youtubeIdOf('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeIdOf('https://www.youtube.com/feed/subscriptions'), null);
  assert.equal(vimeoIdOf('https://vimeo.com/76979871'), '76979871');
  assert.equal(vimeoIdOf('https://player.vimeo.com/video/76979871'), '76979871');
});

test('shields are deterministic per host and honour global toggles', () => {
  const first = buildSiteShield('https://www.reddit.com/r/privacy', DEFAULT_SETTINGS, {});
  const second = buildSiteShield('https://www.reddit.com/r/other', DEFAULT_SETTINGS, {});
  assert.equal(first.total, second.total);
  assert.ok(first.total > 0);

  const off = buildSiteShield('https://www.reddit.com/', { ...DEFAULT_SETTINGS, blockAds: false }, {});
  assert.equal(off.counts.Ads, 0);
  assert.ok(off.total < first.total);

  const overridden = buildSiteShield('https://www.reddit.com/', DEFAULT_SETTINGS, {
    'reddit.com': { blockTrackers: false },
  });
  assert.equal(overridden.counts.Trackers, 0);
});

test('https upgrades are reflected in the shield state', () => {
  const shield = buildSiteShield('http://example.org/', DEFAULT_SETTINGS, {});
  assert.equal(shield.httpsUpgraded, true);
  assert.equal(shield.isSecure, true);
  const noUpgrade = buildSiteShield('http://example.org/', { ...DEFAULT_SETTINGS, httpsUpgrade: false }, {});
  assert.equal(noUpgrade.httpsUpgraded, false);
  assert.equal(noUpgrade.isSecure, false);
});

test('per-site overrides fall back to base domain settings', () => {
  const prefs = effectiveShieldPrefs(DEFAULT_SETTINGS, { 'example.org': { blockAds: false } }, 'www.example.org');
  assert.equal(prefs.blockAds, false);
  assert.equal(prefs.blockTrackers, true);
});

test('reader summariser stays within the requested sentence budget', () => {
  const text = Array.from({ length: 12 })
    .map((_, index) => `Shields blocked ${index} trackers on this privacy test page today.`)
    .join(' ');
  const summary = summarizeText(text, 4);
  const sentences = summary.split(/(?<=\.)\s+/);
  assert.equal(sentences.length, 4);
  assert.ok(summary.length < text.length);
  assert.ok(estimateReadMinutes(text) >= 1);
});

test('markdown stripping leaves readable prose', () => {
  const markdown = '# Title\n\n![hero](https://x/y.png)\n\n[Link](https://example.org) and **bold** text.';
  const plain = stripMarkdown(markdown);
  assert.ok(!plain.includes('](http'));
  assert.ok(plain.includes('Link'));
  assert.ok(plain.includes('bold'));
});
