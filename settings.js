(function () {
  'use strict';

  var version = document.getElementById('version');
  var reward = document.getElementById('wechat-reward');
  var leaderboard = document.getElementById('leaderboard');
  var opacity = document.getElementById('opacity');
  var opacityLabel = document.getElementById('opacity-label');
  var status = document.getElementById('status');

  version.textContent = chrome.runtime.getManifest().version;

  reward.addEventListener('error', function () {
    reward.hidden = true;
  });

  function fill(stored) {
    var next = window.XVM.normalizeSettings(stored);
    leaderboard.checked = next.leaderboard;
    var percent = Math.round(next.panelOpacity * 100);
    opacity.value = String(percent);
    opacityLabel.textContent = percent + '%';
  }

  chrome.storage.local.get(null, fill);

  leaderboard.addEventListener('change', function () {
    chrome.storage.local.set({ leaderboard: leaderboard.checked }, function () {
      status.textContent = leaderboard.checked ? '悬浮窗已打开' : '悬浮窗已关闭';
    });
  });

  opacity.addEventListener('input', function () {
    var percent = Number(opacity.value);
    opacityLabel.textContent = percent + '%';
    chrome.storage.local.set({ panelOpacity: percent / 100 }, function () {
      status.textContent = '透明度已更新';
    });
  });
})();
