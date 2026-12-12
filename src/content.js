// Page-world UI for velocity badges, bookmark counts, and the leaderboard.
// Reads GraphQL bodies the page has already requested. Does not add new API
// calls and does not read authorization headers.
(function () {
  'use strict';

  if (window.__xvmZhInstalled) return;
  window.__xvmZhInstalled = true;

  var XVM = window.XVM;
  if (!XVM) return;

  var GRAPHQL_RE = /\/i\/api\/graphql\//i;
  var store = new Map();
  var settings = XVM.normalizeSettings(null);
  var board = null;
  var corner = null;
  var restore = null;
  var cornerSettings = null;
  var pageSettings = null;
  var pageVersion = '';
  var rewardUrl = '';
  var boardDismissed = false;
  var tip = null;
  var selectedId = '';
  var savedScroll = null;
  var scheduled = false;
  var started = false;

  try {
    if (document.documentElement) document.documentElement.dataset.xvmZh = 'on';
  } catch (err) {}

  function nowMs() {
    return Number.isFinite(window.__XVM_NOW) ? window.__XVM_NOW : Date.now();
  }

  function postSave(patch) {
    try {
      window.postMessage({ source: 'xvm-zh-page', type: 'save', patch: patch }, '*');
    } catch (err) {}
  }

  function extractUrl(input) {
    try {
      if (typeof input === 'string') return input;
      if (input instanceof URL) return input.href;
      if (input && typeof input.url === 'string') return input.url;
      if (input && typeof input.href === 'string') return input.href;
    } catch (err) {}
    return '';
  }

  function ingest(payload) {
    var rows = XVM.collectTweets(payload);
    for (var i = 0; i < rows.length; i++) store.set(rows[i].id, rows[i]);
    if (rows.length) schedule();
    return rows.length;
  }

  function ingestText(text) {
    try {
      return ingest(JSON.parse(text));
    } catch (err) {
      return 0;
    }
  }

  function installHook() {
    if (typeof window.fetch === 'function' && !window.fetch.__xvmZh) {
      var originalFetch = window.fetch;
      var wrappedFetch = function () {
        var args = arguments;
        var url = extractUrl(args[0]);
        var pending = originalFetch.apply(this, args);
        if (url && GRAPHQL_RE.test(url)) {
          Promise.resolve(pending).then(function (response) {
            try {
              if (!response || typeof response.clone !== 'function') return;
              response.clone().text().then(ingestText).catch(function () {});
            } catch (err) {}
          }).catch(function () {});
        }
        return pending;
      };
      wrappedFetch.__xvmZh = true;
      window.fetch = wrappedFetch;
    }

    var proto = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
    if (proto && typeof proto.open === 'function' && !proto.open.__xvmZh) {
      var originalOpen = proto.open;
      var wrappedOpen = function (method, url) {
        var href = extractUrl(url);
        try {
          this.addEventListener('load', function () {
            try {
              if (!href || !GRAPHQL_RE.test(href)) return;
              var responseType = this.responseType || '';
              if (responseType === 'json' && this.response && typeof this.response === 'object') {
                ingest(this.response);
                return;
              }
              if (typeof this.responseText === 'string' && this.responseText) ingestText(this.responseText);
            } catch (err) {}
          });
        } catch (err) {}
        return originalOpen.apply(this, arguments);
      };
      wrappedOpen.__xvmZh = true;
      proto.open = wrappedOpen;
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    var run = function () {
      scheduled = false;
      render();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  function owned(article, selector) {
    return Array.from(article.querySelectorAll(selector)).filter(function (node) {
      return node.closest('article') === article;
    });
  }

  function idFromLink(link) {
    var match = String(link && link.getAttribute('href') || '').match(/\/status\/(\d+)/);
    return match ? match[1] : '';
  }

  function postArticles() {
    var classic = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
    if (classic.length) return classic;
    return Array.from(document.querySelectorAll('article')).filter(function (article) {
      var parentArticle = article.parentElement && article.parentElement.closest('article');
      if (parentArticle) return false;
      return owned(article, 'a[href*="/status/"]').length > 0;
    });
  }

  function articleId(article) {
    var links = owned(article, 'a[href*="/status/"]');
    var timeLink = null;
    for (var i = 0; i < links.length; i++) {
      var idAttr = links[i].getAttribute('id') || '';
      if (links[i].querySelector('time') || /-time$/.test(idAttr)) {
        timeLink = links[i];
        break;
      }
    }
    if (timeLink) {
      var preferred = idFromLink(timeLink);
      if (preferred) return preferred;
    }
    for (var j = 0; j < links.length; j++) {
      var id = idFromLink(links[j]);
      if (id && store.has(id)) return id;
    }
    for (var k = 0; k < links.length; k++) {
      var fallback = idFromLink(links[k]);
      if (fallback) return fallback;
    }
    return '';
  }

  function headerCaret(article) {
    var classic = owned(article, '[data-testid="caret"]')[0];
    if (classic) return classic;
    var triggers = owned(article, 'button[data-slot="xds-menu-trigger"], button[aria-label="More"], button[aria-label="更多"]');
    for (var i = 0; i < triggers.length; i++) {
      if (!triggers[i].closest('[role="group"]')) return triggers[i];
    }
    return null;
  }

  function authorAnchor(article) {
    return owned(article, '[data-testid="User-Name"]')[0]
      || owned(article, '.x-middot-group')[0]
      || owned(article, '[id$="-author"]')[0]
      || owned(article, '[data-anchor-to-hovered-child]')[0]
      || null;
  }

  function isFlexRow(el) {
    var cs = window.getComputedStyle(el);
    return (cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexDirection.indexOf('row') === 0;
  }

  function directChild(parent, node) {
    while (node && node.parentElement !== parent) node = node.parentElement;
    return node;
  }

  // row: the header line holding the author block and the header buttons.
  // before: the direct child of row that holds the buttons; the badge goes
  // right in front of it so it sits next to Grok / "...".
  // after: the node the velocity bar is placed after (directly under the author line).
  function headerParts(article) {
    var caret = headerCaret(article);
    var author = authorAnchor(article);
    if (caret && author) {
      var node = caret.parentElement;
      while (node && node !== article && !node.contains(author)) node = node.parentElement;
      if (node && node !== article) {
        if (isFlexRow(node)) return { row: node, before: directChild(node, caret), after: node };
        var group = caret.parentElement;
        return { row: group, before: group.firstElementChild, after: directChild(node, author) || node };
      }
    }
    if (caret) {
      var g = caret.parentElement;
      return { row: g, before: g.firstElementChild, after: author || g };
    }
    if (author && author.parentElement) return { row: author.parentElement, before: null, after: author };
    return null;
  }

  function headerRow(article) {
    var parts = headerParts(article);
    return parts ? parts.row : null;
  }

  function readAuthor(article) {
    var block = owned(article, '[data-testid="User-Name"]')[0];
    var name = '';
    var screenName = '';
    if (!block) {
      var texts = owned(article, 'span, a');
      for (var t = 0; t < texts.length; t++) {
        var raw = String(texts[t].textContent || '').trim();
        if (/^@[A-Za-z0-9_]{1,20}$/.test(raw)) {
          screenName = raw.slice(1);
          break;
        }
      }
      if (!screenName) {
        var timeLink = owned(article, 'a[id$="-time"][href*="/status/"]')[0];
        var href = timeLink && timeLink.getAttribute('href') || '';
        var hm = href.match(/^\/([A-Za-z0-9_]{1,20})\/status\/\d+/);
        if (hm) screenName = hm[1];
      }
      return { name: name, screenName: screenName };
    }
    var spans = block.querySelectorAll('span');
    for (var i = 0; i < spans.length; i++) {
      var text = String(spans[i].textContent || '').trim();
      if (!screenName && text.charAt(0) === '@') screenName = text.slice(1);
      else if (!name && text && text !== '·' && text.charAt(0) !== '@') name = text;
      if (name && screenName) break;
    }
    return { name: name, screenName: screenName };
  }

  function buttonCount(article, selector) {
    var button = owned(article, selector)[0];
    if (!button) return null;
    var label = button.getAttribute('aria-label') || '';
    if (!/\d/.test(label)) return null;
    return XVM.parseLooseCount(label);
  }

  function readArticle(article, id) {
    var timeEl = owned(article, 'time')[0];
    var createdAt = (timeEl && timeEl.getAttribute('datetime')) || XVM.snowflakeToIso(id);
    if (!createdAt) return null;
    var groups = owned(article, '[role="group"]');
    var labeled = { replies: null, retweets: null, likes: null, bookmarks: null, views: null };
    for (var g = 0; g < groups.length; g++) {
      var parsed = XVM.parseLabeledCounts(groups[g].getAttribute('aria-label') || '');
      if (parsed.views) { labeled = parsed; break; }
      if (!labeled.views && (parsed.likes || parsed.replies)) labeled = parsed;
    }
    var analytics = owned(article, 'a[href*="/analytics"]')[0];
    var views = 0;
    if (analytics) views = XVM.parseLooseCount(analytics.getAttribute('aria-label') || analytics.textContent || '');
    if (!views) views = labeled.views || 0;
    if (!views) {
      var viewNodes = owned(article, '[aria-label*="view"], [aria-label*="查看"], [aria-label*="浏览"]');
      for (var v = 0; v < viewNodes.length; v++) {
        var fromLabel = XVM.parseLabeledCounts(viewNodes[v].getAttribute('aria-label') || '');
        if (fromLabel.views) { views = fromLabel.views; break; }
      }
    }
    if (!views) return null;
    var author = readAuthor(article);
    var textEl = owned(article, '[data-testid="tweetText"]')[0];
    return {
      id: String(id),
      views: views,
      likes: buttonCount(article, 'button[data-testid="like"], button[data-testid="unlike"]') ?? labeled.likes ?? 0,
      retweets: buttonCount(article, 'button[data-testid="retweet"], button[data-testid="unretweet"]') ?? labeled.retweets ?? 0,
      replies: buttonCount(article, 'button[data-testid="reply"]') ?? labeled.replies ?? 0,
      bookmarks: labeled.bookmarks ?? buttonCount(article, 'button[data-testid="bookmark"], button[data-testid="removeBookmark"]') ?? 0,
      createdAt: createdAt,
      text: textEl ? String(textEl.textContent || '').trim() : '',
      authorName: author.name,
      authorScreenName: author.screenName,
      source: 'dom',
    };
  }

  function displayName(data, article) {
    if (data.authorScreenName) return '@' + data.authorScreenName;
    var author = readAuthor(article);
    if (author.screenName) return '@' + author.screenName;
    if (data.authorName) return data.authorName;
    if (author.name) return author.name;
    return '帖子';
  }

  function tipText(data, scored, tier) {
    var meta = XVM.TIER_META[tier];
    var parts = scored.parts;
    var num = function (value) { return Number(value || 0).toLocaleString('zh-CN'); };
    var one = function (value) { return (Math.round(value * 10) / 10).toLocaleString('zh-CN'); };
    return [
      '浏览量：' + num(data.views),
      '点赞：' + num(data.likes),
      '转发：' + num(data.retweets),
      '回复：' + num(data.replies),
      '收藏：' + num(data.bookmarks),
      '流速：' + XVM.formatCompact(scored.velocity) + '/h · ' + meta.label,
      '爆帖指数：' + scored.score + '/100',
      '流速 ' + one(parts.velocity) + ' · 互动 ' + one(parts.engagement) + ' · 转发 ' + one(parts.repost) + ' · 收藏 ' + one(parts.bookmark),
      '发布：' + XVM.formatPosted(data.createdAt),
    ].join('\n');
  }

  function ensureTip() {
    if (tip) return tip;
    tip = document.createElement('div');
    tip.className = 'xvm-tip';
    tip.hidden = true;
    document.body.appendChild(tip);
    return tip;
  }

  function showTip(badge) {
    var el = ensureTip();
    el.textContent = badge.dataset.tip || '';
    el.hidden = false;
    var rect = badge.getBoundingClientRect();
    var width = el.offsetWidth || 240;
    var height = el.offsetHeight || 120;
    var top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 8);
    var left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    el.style.top = top + 'px';
    el.style.left = left + 'px';
  }

  function hideTip() {
    if (tip) tip.hidden = true;
  }

  function renderBadge(article, data, scored) {
    var parts = headerParts(article);
    if (!parts) return;
    var row = parts.row;
    var tier = XVM.tierForVelocity(scored.velocity, settings);
    var meta = XVM.TIER_META[tier];
    var badge = null;
    var found = owned(article, '.xvm-badge');
    for (var i = 0; i < found.length; i++) {
      if (!badge && found[i].parentElement === row) badge = found[i];
      else found[i].remove();
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'xvm-badge';
      badge.addEventListener('mouseenter', function () { showTip(badge); });
      badge.addEventListener('mouseleave', hideTip);
    }
    var before = parts.before && parts.before.parentElement === row ? parts.before : null;
    if (before) {
      if (badge.parentElement !== row || badge.nextElementSibling !== before) row.insertBefore(badge, before);
    } else if (badge.parentElement !== row) {
      row.appendChild(badge);
    }
    var alignItems = window.getComputedStyle(row).alignItems;
    badge.classList.toggle('xvm-badge--top', alignItems === 'flex-start' || alignItems === 'start');
    renderBar(article, parts, scored, tier, meta);
    var label = meta.icon + ' ' + XVM.formatCompact(scored.velocity) + '/h';
    badge.dataset.tip = tipText(data, scored, tier);
    badge.dataset.tier = tier;
    badge.dataset.score = String(scored.score);
    badge.dataset.velocity = String(Math.round(scored.velocity));
    var stamp = tier + '|' + label + '|' + scored.score;
    if (badge.dataset.stamp === stamp) return;
    badge.dataset.stamp = stamp;
    badge.className = 'xvm-badge xvm-badge--' + tier + (badge.classList.contains('xvm-badge--top') ? ' xvm-badge--top' : '');
    badge.textContent = label;
    badge.title = meta.label + ' · 每小时浏览 ' + XVM.formatCompact(scored.velocity);
    badge.setAttribute('aria-label', badge.title);
  }

  // Short pill under the author line: width grows with velocity on a log scale,
  // fitted to the earlier reference (about 32% of the text column at 1.3k/h,
  // about 48% at 14.1k/h), never wider than 58% of the column, never narrower
  // than its own label.
  function barWidth(velocity, columnWidth, minWidth) {
    var v = Math.max(0, Number(velocity) || 0);
    var ratio = -0.165 + 0.1546 * Math.log10(1 + v);
    ratio = Math.max(0.12, Math.min(0.58, ratio));
    var w = Math.round(columnWidth * ratio);
    w = Math.max(w, Math.ceil(minWidth));
    return Math.min(w, Math.round(columnWidth * 0.58));
  }

  function renderBar(article, parts, scored, tier, meta) {
    var anchor = parts.after;
    if (!anchor || !anchor.parentElement) return;
    var host = anchor.parentElement;
    var bar = null;
    var found = owned(article, '.xvm-bar');
    for (var i = 0; i < found.length; i++) {
      if (!bar && found[i].parentElement === host && found[i].previousElementSibling === anchor) bar = found[i];
      else found[i].remove();
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'xvm-bar';
      bar.innerHTML = '<span class="xvm-bar-fill"></span><span class="xvm-bar-text"></span>';
      host.insertBefore(bar, anchor.nextSibling);
    }
    var text = meta.icon + ' ' + XVM.formatCompact(scored.velocity) + '/h';
    var columnWidth = host.getBoundingClientRect().width || anchor.getBoundingClientRect().width || 0;
    var stamp = tier + '|' + text + '|' + Math.round(scored.velocity) + '|' + Math.round(columnWidth);
    if (bar.dataset.stamp === stamp) return;
    bar.dataset.stamp = stamp;
    bar.className = 'xvm-bar xvm-bar--' + tier;
    bar.firstChild.style.width = '100%';
    bar.lastChild.textContent = text;
    bar.style.width = '';
    var label = bar.lastChild;
    var cs = window.getComputedStyle(bar);
    var minWidth = label.scrollWidth + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 2;
    if (columnWidth > 0) bar.style.width = barWidth(scored.velocity, columnWidth, minWidth) + 'px';
    else bar.style.width = Math.ceil(minWidth) + 'px';
    bar.title = meta.label + ' · 每小时浏览 ' + XVM.formatCompact(scored.velocity);
  }

  function renderBookmark(article, data) {
    var button = owned(article, 'button[data-testid="bookmark"], button[data-testid="removeBookmark"], [data-engagement-action="bookmark"] button')[0];
    if (!button) return;
    var count = Math.max(0, Number(data.bookmarks) || 0);
    var node = null;
    for (var i = 0; i < button.children.length; i++) {
      if (button.children[i].classList && button.children[i].classList.contains('xvm-bm-count')) {
        node = button.children[i];
        break;
      }
    }
    if (!count) {
      if (node) node.remove();
      return;
    }
    var text = XVM.formatCompact(count);
    if (!node) {
      node = document.createElement('span');
      node.className = 'xvm-bm-count';
      node.setAttribute('aria-label', '收藏 ' + count);
      button.appendChild(node);
    }
    if (node.textContent !== text) node.textContent = text;
  }

  function isVisible(article) {
    if (typeof article.getBoundingClientRect !== 'function') return false;
    var rect = article.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    return rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
  }

  function clearLink() {
    var linked = document.querySelectorAll('article.xvm-linked');
    for (var i = 0; i < linked.length; i++) linked[i].classList.remove('xvm-linked');
    selectedId = '';
    if (board) {
      var rows = board.querySelectorAll('.xvm-lb-item-selected');
      for (var j = 0; j < rows.length; j++) rows[j].classList.remove('xvm-lb-item-selected');
    }
  }

  function applyBoardPosition() {
    if (!board || !settings.leaderboardPos) return;
    var left = settings.leaderboardPos.left;
    var top = settings.leaderboardPos.top;
    var width = board.offsetWidth || 300;
    var height = board.offsetHeight || 160;
    var offscreen = left > window.innerWidth - 48 || top > window.innerHeight - 48 || left + width < 48 || top + height < 24;
    if (offscreen) {
      board.style.left = '';
      board.style.top = '';
      board.style.right = '';
      return;
    }
    board.style.left = left + 'px';
    board.style.top = top + 'px';
    board.style.right = 'auto';
  }

  function applyPanelOpacity() {
    if (!board) return;
    board.style.opacity = String(settings.panelOpacity);
  }

  function ensureCorner() {
    if (!corner) {
      corner = document.createElement('div');
      corner.className = 'xvm-corner';
      restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'xvm-restore';
      restore.textContent = '本页流速';
      restore.title = '展开流速排行';
      restore.addEventListener('click', function () {
        boardDismissed = false;
        schedule();
      });
      cornerSettings = document.createElement('button');
      cornerSettings.type = 'button';
      cornerSettings.className = 'xvm-open-settings';
      cornerSettings.textContent = '设置';
      cornerSettings.addEventListener('click', function () {
        boardDismissed = false;
        settings.leaderboard = true;
        postSave({ leaderboard: true });
        showBoardSettings(true);
        schedule();
      });
      corner.append(restore, cornerSettings);
      document.body.appendChild(corner);
    }
    var showPanelButton = settings.leaderboard && boardDismissed;
    var showSettingsButton = !settings.leaderboard || boardDismissed;
    restore.hidden = !showPanelButton;
    cornerSettings.hidden = !showSettingsButton;
    corner.hidden = !showPanelButton && !showSettingsButton;
    return corner;
  }

  var boardSettingsOpen = false;

  function fillPageSettings() {
    if (!board) return;
    var panel = board.querySelector('.xvm-lb-settings-panel');
    if (!panel) return;
    panel.querySelector('.xvm-set-version').textContent = pageVersion || chromeVersionFallback();
    var toggle = panel.querySelector('.xvm-set-float');
    toggle.checked = settings.leaderboard !== false;
    var opacity = panel.querySelector('.xvm-set-opacity');
    var percent = Math.round((Number(settings.panelOpacity) || 1) * 100);
    opacity.value = String(percent);
    panel.querySelector('.xvm-set-opacity-label').textContent = percent + '%';
    var image = panel.querySelector('.xvm-set-reward');
    if (rewardUrl && image.getAttribute('src') !== rewardUrl) {
      image.hidden = true;
      image.src = rewardUrl;
    }
  }

  function chromeVersionFallback() {
    return '1.0.6';
  }

  function showBoardSettings(open) {
    boardSettingsOpen = !!open;
    var panel = ensureBoard();
    var list = panel.querySelector('.xvm-lb-list');
    var legend = panel.querySelector('.xvm-lb-legend');
    var settingsPanel = panel.querySelector('.xvm-lb-settings-panel');
    var settingsButton = panel.querySelector('.xvm-lb-settings');
    list.hidden = boardSettingsOpen;
    legend.hidden = boardSettingsOpen;
    settingsPanel.hidden = !boardSettingsOpen;
    settingsButton.textContent = boardSettingsOpen ? '返回' : '设置';
    if (boardSettingsOpen) {
      panel.hidden = false;
      fillPageSettings();
    }
  }

  function openPageSettings() {
    boardDismissed = false;
    showBoardSettings(true);
  }

  function installDrag(panel) {
    var head = panel.querySelector('.xvm-lb-head');
    var drag = null;
    head.addEventListener('mousedown', function (event) {
      if (event.button !== 0 || (event.target.closest && event.target.closest('button'))) return;
      var rect = panel.getBoundingClientRect();
      drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
      panel.classList.add('xvm-lb-dragging');
      event.preventDefault();
    });
    window.addEventListener('mousemove', function (event) {
      if (!drag) return;
      var width = panel.offsetWidth || 300;
      var height = panel.offsetHeight || 180;
      var left = Math.min(Math.max(8, event.clientX - drag.dx), Math.max(8, window.innerWidth - width - 8));
      var top = Math.min(Math.max(8, event.clientY - drag.dy), Math.max(8, window.innerHeight - height - 8));
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
      panel.style.right = 'auto';
    });
    window.addEventListener('mouseup', function () {
      if (!drag) return;
      drag = null;
      panel.classList.remove('xvm-lb-dragging');
      var left = Number.parseFloat(panel.style.left);
      var top = Number.parseFloat(panel.style.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) return;
      settings.leaderboardPos = { left: left, top: top };
      postSave({ leaderboardPos: settings.leaderboardPos });
    });
  }

  function ensureBoard() {
    if (board) return board;
    board = document.createElement('aside');
    board.className = 'xvm-lb';
    board.setAttribute('aria-label', '本页流速排行');
    board.innerHTML = ''
      + '<div class="xvm-lb-head" title="按住标题拖动">'
      + '<span class="xvm-lb-grip" aria-hidden="true">⋮⋮</span>'
      + '<span class="xvm-lb-title">本页流速</span>'
      + '<span class="xvm-lb-count">0</span>'
      + '<button type="button" class="xvm-lb-settings">设置</button>'
      + '<button type="button" class="xvm-lb-back" hidden>返回</button>'
      + '<button type="button" class="xvm-lb-close" aria-label="暂时收起" title="暂时收起。点右上角「本页流速」或「设置」">×</button>'
      + '</div>'
      + '<ol class="xvm-lb-list"></ol>'
      + '<p class="xvm-lb-legend">🌱 正常 · 🚀 有热度 · 🔥 爆帖</p>'
      + '<div class="xvm-lb-settings-panel" hidden>'
      + '<section><h3>目前版本</h3><p class="xvm-set-version">读取中</p></section>'
      + '<section><h3>赞赏码</h3><p>觉得好用的话，可以投喂一下作者</p><p>用微信扫一扫下面的赞赏码</p>'
      + '<img class="xvm-set-reward" alt="微信赞赏码" hidden></section>'
      + '<section><h3>悬浮开关</h3><label class="xvm-set-check"><input class="xvm-set-float" type="checkbox"> 显示本页流速</label></section>'
      + '<section><h3>透明度调节</h3><label>透明度 <strong class="xvm-set-opacity-label">100%</strong>'
      + '<input class="xvm-set-opacity" type="range" min="35" max="100" step="5" value="100"></label></section>'
      + '</div>';
    document.body.appendChild(board);
    installDrag(board);
    applyBoardPosition();
    applyPanelOpacity();
    board.querySelector('.xvm-lb-settings').addEventListener('mousedown', function (event) {
      event.stopPropagation();
    });
    board.querySelector('.xvm-lb-settings').addEventListener('click', function (event) {
      event.stopPropagation();
      showBoardSettings(!boardSettingsOpen);
    });
    var rewardImage = board.querySelector('.xvm-set-reward');
    rewardImage.addEventListener('load', function () {
      if (rewardImage.naturalWidth > 0) rewardImage.hidden = false;
    });
    rewardImage.addEventListener('error', function () {
      rewardImage.hidden = true;
    });
    board.querySelector('.xvm-set-float').addEventListener('change', function (event) {
      settings.leaderboard = event.target.checked;
      if (settings.leaderboard) boardDismissed = false;
      postSave({ leaderboard: settings.leaderboard });
      fillPageSettings();
      schedule();
    });
    board.querySelector('.xvm-set-opacity').addEventListener('input', function (event) {
      var percent = Number(event.target.value);
      settings.panelOpacity = percent / 100;
      board.querySelector('.xvm-set-opacity-label').textContent = percent + '%';
      applyPanelOpacity();
      postSave({ panelOpacity: settings.panelOpacity });
    });
    board.querySelector('.xvm-lb-close').addEventListener('click', function (event) {
      event.stopPropagation();
      boardDismissed = true;
      board.hidden = true;
      clearLink();
      ensureCorner();
    });
    board.querySelector('.xvm-lb-back').addEventListener('click', function (event) {
      event.stopPropagation();
      if (savedScroll == null) return;
      var top = savedScroll;
      savedScroll = null;
      clearLink();
      board.querySelector('.xvm-lb-back').hidden = true;
      window.scrollTo({ top: top, behavior: 'smooth' });
    });
    board.querySelector('.xvm-lb-list').addEventListener('click', function (event) {
      var row = event.target.closest ? event.target.closest('.xvm-lb-item') : null;
      if (!row) return;
      event.stopPropagation();
      var id = row.dataset.id || '';
      var article = null;
      var articles = postArticles();
      for (var i = 0; i < articles.length; i++) {
        if (articles[i].dataset.xvmId === id) {
          article = articles[i];
          break;
        }
      }
      if (!article) return;
      if (selectedId === id) {
        clearLink();
        return;
      }
      clearLink();
      if (savedScroll == null) {
        savedScroll = window.scrollY || window.pageYOffset || 0;
        board.querySelector('.xvm-lb-back').hidden = false;
      }
      selectedId = id;
      row.classList.add('xvm-lb-item-selected');
      article.classList.add('xvm-linked');
      article.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return board;
  }

  function renderBoard(items) {
    applyPanelOpacity();
    if (!settings.leaderboard) {
      if (board) board.hidden = true;
      ensureCorner();
      return;
    }
    if (boardDismissed) {
      if (board) board.hidden = true;
      ensureCorner();
      return;
    }
    if (corner) corner.hidden = true;
    var panel = ensureBoard();
    panel.hidden = false;
    if (boardSettingsOpen) {
      showBoardSettings(true);
      panel.querySelector('.xvm-lb-count').textContent = String(items.length);
      return;
    }
    panel.querySelector('.xvm-lb-count').textContent = String(items.length);
    var list = panel.querySelector('.xvm-lb-list');
    var sig = items.map(function (item) {
      return item.id + ':' + item.tier + ':' + Math.round(item.scored.velocity);
    }).join('|');
    if (list.dataset.sig === sig) {
      var selected = list.querySelector('.xvm-lb-item[data-id="' + selectedId + '"]');
      if (selected) selected.classList.add('xvm-lb-item-selected');
      return;
    }
    list.dataset.sig = sig;
    list.replaceChildren();
    if (!items.length) {
      var empty = document.createElement('li');
      empty.className = 'xvm-lb-empty';
      empty.textContent = '正在读取本页帖子的流速';
      list.appendChild(empty);
      return;
    }
    items.forEach(function (item, index) {
      var li = document.createElement('li');
      li.className = 'xvm-lb-item xvm-tier-' + item.tier + (item.id === selectedId ? ' xvm-lb-item-selected' : '');
      li.dataset.id = item.id;
      var rank = document.createElement('span');
      rank.className = 'xvm-lb-rank';
      rank.textContent = String(index + 1);
      var icon = document.createElement('span');
      icon.className = 'xvm-lb-icon';
      icon.textContent = XVM.TIER_META[item.tier].icon;
      var name = document.createElement('span');
      name.className = 'xvm-lb-name';
      name.textContent = item.name;
      var vel = document.createElement('span');
      vel.className = 'xvm-lb-vel';
      vel.textContent = XVM.formatCompact(item.scored.velocity) + '/h';
      li.title = String(item.data.text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      li.append(rank, icon, name, vel);
      list.appendChild(li);
    });
  }

  function onBookmarkClick(event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var button = target.closest('button[data-testid="bookmark"], button[data-testid="removeBookmark"], [data-engagement-action="bookmark"] button');
    if (!button) return;
    var article = button.closest('article');
    if (!article) return;
    var id = article.dataset.xvmId || articleId(article);
    var data = id && store.get(id);
    if (!data) return;
    var removing = button.getAttribute('data-testid') === 'removeBookmark' || button.getAttribute('aria-pressed') === 'true';
    data.bookmarks = Math.max(0, (Number(data.bookmarks) || 0) + (removing ? -1 : 1));
    renderBookmark(article, data);
  }

  function render() {
    if (typeof document === 'undefined' || !document || !document.body) return;
    var articles = postArticles();
    var ranked = [];
    for (var i = 0; i < articles.length; i++) {
      var article = articles[i];
      try {
        var id = articleId(article);
        if (!id) continue;
        if (!store.has(id)) {
          var fallback = readArticle(article, id);
          if (fallback) store.set(id, fallback);
        }
        var data = store.get(id);
        if (!data) continue;
        var scored = XVM.scoreParts(data, nowMs());
        if (!scored) continue;
        article.dataset.xvmId = id;
        renderBadge(article, data, scored);
        renderBookmark(article, data);
        if (isVisible(article)) {
          ranked.push({
            id: id,
            data: data,
            scored: scored,
            velocity: scored.velocity,
            tier: XVM.tierForVelocity(scored.velocity, settings),
            name: displayName(data, article),
          });
        }
      } catch (err) {
        window.__xvmZhLastError = String((err && err.stack) || err);
      }
    }
    ranked = XVM.rankItems(ranked).slice(0, settings.leaderboardLimit);
    renderBoard(ranked);
  }

  function onSettingsMessage(event) {
    if (event.source && event.source !== window) return;
    var msg = event.data;
    if (!msg || msg.source !== 'xvm-zh-bridge' || msg.type !== 'settings') return;
    if (msg.version) pageVersion = String(msg.version);
    if (typeof msg.rewardUrl === 'string' && msg.rewardUrl) rewardUrl = msg.rewardUrl;
    var next = XVM.normalizeSettings(msg.settings);
    if (next.leaderboard && !settings.leaderboard) boardDismissed = false;
    settings = next;
    applyPanelOpacity();
    fillPageSettings();
    if (board) {
      board.hidden = boardDismissed || !settings.leaderboard;
      applyBoardPosition();
      var list = board.querySelector('.xvm-lb-list');
      if (list) list.dataset.sig = '';
    }
    document.querySelectorAll('.xvm-badge, .xvm-bar').forEach(function (badge) {
      delete badge.dataset.stamp;
    });
    schedule();
  }

  function start() {
    if (started || !document.body || typeof MutationObserver !== 'function') return;
    started = true;
    var observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener('click', onBookmarkClick, true);
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    setInterval(render, 2000);
    render();
  }

  installHook();
  if (typeof window.addEventListener === 'function') window.addEventListener('message', onSettingsMessage);
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });

  window.XVMPage = {
    ingest: ingest,
    render: render,
    getTweet: function (id) { return store.get(String(id)) || null; },
    settings: function () { return settings; },
  };
})();
