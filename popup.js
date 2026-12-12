(function () {
  'use strict';

  var form = document.getElementById('settings');
  var status = document.getElementById('status');
  var fields = {
    leaderboard: document.getElementById('leaderboard'),
    trending: document.getElementById('trending'),
    viral: document.getElementById('viral'),
    limit: document.getElementById('limit'),
    opacity: document.getElementById('opacity'),
    opacityLabel: document.getElementById('opacity-label'),
  };
  var reward = document.getElementById('wechat-reward');

  function fill(settings) {
    var next = window.XVM.normalizeSettings(settings);
    fields.leaderboard.checked = next.leaderboard;
    fields.trending.value = String(next.trending);
    fields.viral.value = String(next.viral);
    fields.limit.value = String(next.leaderboardLimit);
    var percent = Math.round(next.panelOpacity * 100);
    fields.opacity.value = String(percent);
    fields.opacityLabel.textContent = percent + '%';
  }

  function note(text) {
    status.textContent = text;
  }

  chrome.storage.local.get(null, function (stored) {
    fill(stored);
  });

  fields.leaderboard.addEventListener('change', function () {
    chrome.storage.local.set({ leaderboard: fields.leaderboard.checked }, function () {
      note(fields.leaderboard.checked ? '排行榜已打开' : '排行榜已关闭');
    });
  });

  fields.opacity.addEventListener('input', function () {
    var percent = Number(fields.opacity.value);
    fields.opacityLabel.textContent = percent + '%';
    chrome.storage.local.set({ panelOpacity: percent / 100 }, function () {
      note('透明度已更新');
    });
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var next = window.XVM.normalizeSettings({
      leaderboard: fields.leaderboard.checked,
      trending: fields.trending.value,
      viral: fields.viral.value,
      leaderboardLimit: fields.limit.value,
      panelOpacity: Number(fields.opacity.value) / 100,
    });
    fill(next);
    chrome.storage.local.set({
      leaderboard: next.leaderboard,
      trending: next.trending,
      viral: next.viral,
      leaderboardLimit: next.leaderboardLimit,
      panelOpacity: next.panelOpacity,
    }, function () {
      note('已保存');
    });
  });

  reward.addEventListener('error', function () {
    reward.hidden = true;
  });
  reward.addEventListener('load', function () {
    if (reward.naturalWidth > 0) reward.hidden = false;
  });
  reward.src = chrome.runtime.getURL('icons/wechat-reward.png');

  var mainView = document.getElementById('main-view');
  var settingsView = document.getElementById('settings-view');
  var settingsToggle = document.getElementById('settings-leaderboard');
  var settingsOpacity = document.getElementById('settings-opacity');
  var settingsOpacityLabel = document.getElementById('settings-opacity-label');
  document.getElementById('version').textContent = chrome.runtime.getManifest().version;

  function syncSettingsView(stored) {
    var next = window.XVM.normalizeSettings(stored);
    settingsToggle.checked = next.leaderboard;
    var percent = Math.round(next.panelOpacity * 100);
    settingsOpacity.value = String(percent);
    settingsOpacityLabel.textContent = percent + '%';
  }

  document.getElementById('open-settings').addEventListener('click', function () {
    mainView.hidden = true;
    settingsView.hidden = false;
    chrome.storage.local.get(null, syncSettingsView);
  });
  document.getElementById('settings-back').addEventListener('click', function () {
    settingsView.hidden = true;
    mainView.hidden = false;
    chrome.storage.local.get(null, fill);
  });
  settingsToggle.addEventListener('change', function () {
    fields.leaderboard.checked = settingsToggle.checked;
    chrome.storage.local.set({ leaderboard: settingsToggle.checked });
  });
  settingsOpacity.addEventListener('input', function () {
    var percent = Number(settingsOpacity.value);
    settingsOpacityLabel.textContent = percent + '%';
    fields.opacity.value = String(percent);
    fields.opacityLabel.textContent = percent + '%';
    chrome.storage.local.set({ panelOpacity: percent / 100 });
  });
})();
