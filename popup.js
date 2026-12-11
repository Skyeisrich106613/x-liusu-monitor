(function () {
  'use strict';

  document.getElementById('open-settings').addEventListener('click', function () {
    chrome.runtime.openOptionsPage();
  });
})();
