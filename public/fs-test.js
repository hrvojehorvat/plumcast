// TEMPORARY (2026-12-11): finds why iPhone Safari won't put Plumcast's video in full screen. Remove afterwards.
(function () {
  var log = document.getElementById('log');
  function note(text) {
    var li = document.createElement('li');
    li.textContent = text;
    log.appendChild(li);
  }
  var open = location.pathname.indexOf('fs-test-open') >= 0;
  document.getElementById('page').textContent =
    (open ? 'Page WITHOUT isolation headers' : 'Page WITH the app’s headers') + ', crossOriginIsolated: ' + window.crossOriginIsolated;
  var other = document.getElementById('other');
  other.href = open ? '/fs-test.html' : '/fs-test-open';
  other.textContent = open ? 'Same test with the app’s headers' : 'Same test without isolation headers';

  ['v1', 'v3', 'v4'].forEach(function (id) {
    var v = document.getElementById(id);
    v.addEventListener('webkitbeginfullscreen', function () { note(id + ': full screen OPENED'); });
    v.addEventListener('webkitendfullscreen', function () { note(id + ': full screen closed'); });
    v.addEventListener('webkitpresentationmodechanged', function () { note(id + ': mode ' + v.webkitPresentationMode); });
  });

  function enter(id) {
    var v = document.getElementById(id);
    try {
      v.webkitEnterFullscreen();
      note(id + ': asked, no error');
    } catch (e) {
      note(id + ': error ' + e.name + ' ' + e.message);
    }
    setTimeout(function () { note(id + ': 1 s later mode ' + v.webkitPresentationMode); }, 1000);
  }

  document.getElementById('b2').addEventListener('click', function () { enter('v1'); });
  document.getElementById('b3').addEventListener('click', function () {
    var v = document.getElementById('v3');
    v.play().catch(function (e) { note('v3 play: ' + e.name); });
    enter('v3');
  });
  note('ready, ' + navigator.userAgent);
})();
