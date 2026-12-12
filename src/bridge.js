// Isolated-world bridge. The page script cannot touch chrome.storage, so
// settings travel through window messages. No tweet contents are stored here.
(function () {
  'use strict';

  var DEFAULTS = {
    leaderboard: true,
    trending: 1000,
    viral: 10000,
    leaderboardLimit: 10,
    panelOpacity: 1,
  };

  function publish() {
    chrome.storage.local.get(null, function (stored) {
      stored = stored || {};
      if (!stored.restoredFloatV5) {
        stored.leaderboard = true;
        chrome.storage.local.set({ leaderboard: true, restoredFloatV5: true });
      }
      var settings = Object.assign({}, DEFAULTS, stored);
      window.postMessage({
        source: 'xvm-zh-bridge',
        type: 'settings',
        settings: settings,
        version: chrome.runtime.getManifest().version,
        rewardUrl: chrome.runtime.getURL('icons/wechat-reward.png'),
      }, '*');
    });
  }

  try {
    if (document.documentElement) document.documentElement.dataset.xvmZhBridge = 'on';
  } catch (err) {}

  publish();
  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area === 'local') publish();
  });

  window.addEventListener('message', function (event) {
    if (event.source && event.source !== window) return;
    var msg = event.data;
    if (!msg || msg.source !== 'xvm-zh-page' || msg.type !== 'save') return;
    if (!msg.patch || typeof msg.patch !== 'object') return;
    var allowed = ['leaderboard', 'trending', 'viral', 'leaderboardLimit', 'leaderboardPos', 'panelOpacity'];
    var patch = {};
    for (var i = 0; i < allowed.length; i++) {
      var key = allowed[i];
      if (Object.prototype.hasOwnProperty.call(msg.patch, key)) patch[key] = msg.patch[key];
    }
    if (Object.keys(patch).length) chrome.storage.local.set(patch);
  });
})();
