// Independent implementation of the public X velocity rules used by
// Icy-Cat/x-viral-monitor (MIT). Tiers and the 40/25/20/15 score weights were
// checked against that project's content.js computeScore and the userscript
// copy of the same function. This file does not include their source.
(function (global) {
  'use strict';

  var TWITTER_EPOCH_MS = 1288834974657;
  var HOUR_MS = 3600000;
  var MIN_AGE_HOURS = 0.1;
  var DEFAULT_THRESHOLDS = { trending: 1000, viral: 10000 };

  var TIER_META = {
    green: {
      icon: '🌱',
      label: '正常',
      badgeColor: '#dcfce7',
      badgeBackground: '#166534',
      accent: '#4ade80',
    },
    orange: {
      icon: '🚀',
      label: '有热度',
      badgeColor: '#ffedd5',
      badgeBackground: '#9a3412',
      accent: '#fb923c',
    },
    red: {
      icon: '🔥',
      label: '爆帖',
      badgeColor: '#fee2e2',
      badgeBackground: '#991b1b',
      accent: '#f87171',
    },
  };

  function clampInt(value, min, max, fallback) {
    var parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  function validPos(pos) {
    if (!pos || typeof pos !== 'object') return null;
    var left = Number(pos.left);
    var top = Number(pos.top);
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { left: left, top: top };
  }

  function clampOpacity(value) {
    var parsed = Number(value);
    if (!Number.isFinite(parsed)) return 1;
    var clamped = Math.min(1, Math.max(0.35, parsed));
    return Math.round(clamped * 100) / 100;
  }

  function normalizeSettings(input) {
    var source = input && typeof input === 'object' ? input : {};
    var trending = clampInt(source.trending, 1, 1000000000, DEFAULT_THRESHOLDS.trending);
    var viral = clampInt(source.viral, 2, 1000000000, DEFAULT_THRESHOLDS.viral);
    if (viral <= trending) viral = trending + 1;
    return {
      leaderboard: source.leaderboard !== false,
      trending: trending,
      viral: viral,
      leaderboardLimit: clampInt(source.leaderboardLimit, 1, 50, 10),
      leaderboardPos: validPos(source.leaderboardPos),
      panelOpacity: clampOpacity(source.panelOpacity),
    };
  }

  function ageHours(createdAt, now) {
    var created = Date.parse(createdAt);
    if (!Number.isFinite(created)) return null;
    var at = Number.isFinite(now) ? now : Date.now();
    return Math.max((at - created) / HOUR_MS, MIN_AGE_HOURS);
  }

  function viewVelocity(views, createdAt, now) {
    var count = Number(views);
    if (!Number.isFinite(count) || count <= 0) return null;
    var hours = ageHours(createdAt, now);
    if (hours == null) return null;
    return count / hours;
  }

  function tierForVelocity(velocity, thresholds) {
    var limits = thresholds || DEFAULT_THRESHOLDS;
    var trending = Number(limits.trending);
    var viral = Number(limits.viral);
    if (!Number.isFinite(trending)) trending = DEFAULT_THRESHOLDS.trending;
    if (!Number.isFinite(viral)) viral = DEFAULT_THRESHOLDS.viral;
    if (!Number.isFinite(velocity)) return 'green';
    if (velocity >= viral) return 'red';
    if (velocity >= trending) return 'orange';
    return 'green';
  }

  function scoreParts(data, now) {
    if (!data) return null;
    var velocity = viewVelocity(data.views, data.createdAt, now);
    if (velocity == null) return null;
    var views = Number(data.views) || 0;
    var likes = Number(data.likes) || 0;
    var retweets = Number(data.retweets) || 0;
    var replies = Number(data.replies) || 0;
    var bookmarks = Number(data.bookmarks) || 0;
    var engagements = likes + retweets + replies;
    var engagementRate = views > 0 ? engagements / views : 0;
    var repostRatio = likes > 0 ? retweets / likes : 0;
    var bookmarkRatio = likes > 0 ? bookmarks / likes : 0;
    var parts = {
      velocity: Math.min(velocity / 50000, 1) * 40,
      engagement: Math.min(engagementRate / 0.1, 1) * 25,
      repost: Math.min(repostRatio / 0.5, 1) * 20,
      bookmark: Math.min(bookmarkRatio / 0.3, 1) * 15,
    };
    var raw = parts.velocity + parts.engagement + parts.repost + parts.bookmark;
    return {
      velocity: velocity,
      score: Math.min(100, Math.round(raw)),
      parts: parts,
      engagementRate: engagementRate,
      repostRatio: repostRatio,
      bookmarkRatio: bookmarkRatio,
    };
  }

  function formatCompact(value) {
    var amount = Number(value);
    if (!Number.isFinite(amount)) return '0';
    var sign = amount < 0 ? '-' : '';
    var abs = Math.abs(amount);
    if (abs >= 1000000) return sign + (abs / 1000000).toFixed(1) + 'M';
    if (abs >= 1000) return sign + (abs / 1000).toFixed(1) + 'k';
    return sign + String(Math.round(abs));
  }

  function formatPosted(createdAt) {
    var time = Date.parse(createdAt);
    if (!Number.isFinite(time)) return '';
    var date = new Date(time);
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
      + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function snowflakeToIso(id) {
    var text = String(id || '');
    if (!/^\d{15,22}$/.test(text)) return '';
    try {
      var ms = Number((BigInt(text) >> 22n) + BigInt(TWITTER_EPOCH_MS));
      var max = TWITTER_EPOCH_MS + 100 * 365.25 * 24 * HOUR_MS;
      if (!Number.isFinite(ms) || ms < TWITTER_EPOCH_MS || ms > max) return '';
      return new Date(ms).toISOString();
    } catch (err) {
      return '';
    }
  }

  function parseLooseCount(raw) {
    var text = String(raw || '').replace(/[\u00a0\u202f]/g, ' ');
    var match = text.match(/(\d+(?:[.,]\d+)*)\s*([万亿kKmMbB])?/);
    if (!match) return 0;
    var num = match[1];
    var unit = match[2] || '';
    if (unit) {
      num = num.replace(/,/g, '.');
      var pieces = num.split('.');
      if (pieces.length > 2) num = pieces.slice(0, -1).join('') + '.' + pieces[pieces.length - 1];
    } else if (/^\d{1,3}(,\d{3})+$/.test(num)) {
      num = num.replace(/,/g, '');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(num)) {
      num = num.replace(/\./g, '');
    } else {
      num = num.replace(/,/g, '');
    }
    var value = Number.parseFloat(num);
    if (!Number.isFinite(value)) return 0;
    var key = unit.toLowerCase();
    if (unit === '万') value *= 10000;
    else if (unit === '亿') value *= 100000000;
    else if (key === 'k') value *= 1000;
    else if (key === 'm') value *= 1000000;
    else if (key === 'b') value *= 1000000000;
    return Math.round(value);
  }

  function parseLabeledCounts(label) {
    var source = String(label || '');
    var specs = [
      ['replies', '回复|回覆|replies|reply'],
      ['retweets', '转帖|转发|转推|reposts|repost|retweets|retweet'],
      ['likes', '喜欢|点赞|likes|like'],
      ['bookmarks', '书签|收藏|bookmarks|bookmark'],
      ['views', '次查看|次浏览|浏览量|浏览|查看|views|view'],
    ];
    var out = { replies: null, retweets: null, likes: null, bookmarks: null, views: null };
    for (var i = 0; i < specs.length; i++) {
      var key = specs[i][0];
      var word = specs[i][1];
      var re = new RegExp('(\\d[\\d.,]*\\s*[万亿kKmMbB]?)\\s*(?:次)?\\s*(?:' + word + ')', 'i');
      var found = source.match(re);
      out[key] = found ? parseLooseCount(found[1]) : null;
    }
    return out;
  }

  function asCount(value) {
    var parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function unwrapTweet(result) {
    var current = result;
    for (var i = 0; i < 3; i++) {
      if (current && current.tweet && typeof current.tweet === 'object' && !current.legacy) {
        current = current.tweet;
        continue;
      }
      break;
    }
    return current || null;
  }

  function extractTweet(result) {
    var tweet = unwrapTweet(result);
    var legacy = tweet && tweet.legacy;
    if (!legacy && tweet && tweet.details) {
      legacy = {
        id_str: tweet.rest_id,
        created_at: tweet.details.created_at_ms ? new Date(Number(tweet.details.created_at_ms)).toISOString() : '',
        full_text: tweet.details.full_text || '',
        favorite_count: tweet.counts && tweet.counts.favorite_count,
        retweet_count: tweet.counts && tweet.counts.retweet_count,
        reply_count: tweet.counts && tweet.counts.reply_count,
        bookmark_count: tweet.counts && tweet.counts.bookmark_count,
      };
    }
    if (!legacy) return null;
    if (legacy.promotedMetadata || legacy.promoted_metadata || tweet.promotedMetadata || tweet.promoted_metadata) {
      return null;
    }
    var views = tweet.views;
    if (!views || views.count == null || views.count === '') return null;
    if (views.state && views.state !== 'EnabledWithCount') return null;
    var viewCount = Number.parseInt(views.count, 10);
    if (!Number.isFinite(viewCount) || viewCount <= 0) return null;
    var id = String(legacy.id_str || tweet.rest_id || '');
    if (!/^\d+$/.test(id)) return null;
    var user = (tweet.core && tweet.core.user_results && tweet.core.user_results.result) || {};
    var userLegacy = user.legacy || {};
    var userCore = user.core || {};
    var note = tweet.note_tweet && tweet.note_tweet.note_tweet_results
      && tweet.note_tweet.note_tweet_results.result
      && tweet.note_tweet.note_tweet_results.result.text;
    return {
      id: id,
      views: viewCount,
      likes: asCount(legacy.favorite_count),
      retweets: asCount(legacy.retweet_count),
      replies: asCount(legacy.reply_count),
      bookmarks: asCount(legacy.bookmark_count),
      createdAt: legacy.created_at || '',
      text: note || legacy.full_text || '',
      authorName: userLegacy.name || userCore.name || '',
      authorScreenName: userLegacy.screen_name || userCore.screen_name || '',
    };
  }

  function isPromotedEntry(node) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
    if (typeof node.entryId === 'string' && /^promoted-/i.test(node.entryId)) return true;
    var nested = (node.content && node.content.itemContent) || node.itemContent || null;
    if (nested && (nested.promotedMetadata || nested.promoted_metadata)) return true;
    var marked = node.promotedMetadata || node.promoted_metadata;
    return !!(marked && (node.tweet_results || node.tweetResult || node.tweetResults || node.legacy || node.views));
  }

  function collectTweets(root) {
    var found = new Map();
    var seen = new WeakSet();
    var stack = [root];
    while (stack.length) {
      var node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      if (seen.has(node)) continue;
      seen.add(node);
      if (isPromotedEntry(node)) continue;
      var direct = extractTweet(node);
      if (direct) found.set(direct.id, direct);
      var result = (node.tweet_results && node.tweet_results.result)
        || (node.tweetResult && node.tweetResult.result)
        || (node.tweetResults && node.tweetResults.result)
        || (node.quoted_status_result && node.quoted_status_result.result);
      if (result && typeof result === 'object') {
        var data = extractTweet(result);
        if (data) found.set(data.id, data);
      }
      if (Array.isArray(node)) {
        for (var i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      } else {
        var keys = Object.keys(node);
        for (var k = keys.length - 1; k >= 0; k--) stack.push(node[keys[k]]);
      }
    }
    return Array.from(found.values());
  }

  function rankItems(items) {
    return items.slice().sort(function (a, b) {
      return (Number(b.velocity) || 0) - (Number(a.velocity) || 0);
    });
  }

  var api = {
    TWITTER_EPOCH_MS: TWITTER_EPOCH_MS,
    MIN_AGE_HOURS: MIN_AGE_HOURS,
    DEFAULT_THRESHOLDS: DEFAULT_THRESHOLDS,
    TIER_META: TIER_META,
    normalizeSettings: normalizeSettings,
    ageHours: ageHours,
    viewVelocity: viewVelocity,
    tierForVelocity: tierForVelocity,
    scoreParts: scoreParts,
    formatCompact: formatCompact,
    formatPosted: formatPosted,
    snowflakeToIso: snowflakeToIso,
    parseLooseCount: parseLooseCount,
    parseLabeledCounts: parseLabeledCounts,
    extractTweet: extractTweet,
    collectTweets: collectTweets,
    rankItems: rankItems,
  };

  global.XVM = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
