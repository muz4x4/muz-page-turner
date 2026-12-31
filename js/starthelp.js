// Says so when the app doesn't open, instead of leaving an empty screen with dead buttons (v1.92.0).
// A plain script on purpose: it must still run when app.js, or a file app.js needs, is missing or wrong.
// app.js calls window.mptOpened() once the first screen shows. Nothing here touches songs or other saved data.
(function () {
  var box = null, opened = false;
  window.mptOpened = function () { opened = true; if (box) { box.remove(); box = null; } };

  function add(parent, tag, text, css) {
    var el = document.createElement(tag);
    el.textContent = text; el.style.cssText = css; parent.appendChild(el);
    return el;
  }
  function show() {
    if (opened || box) return;
    box = document.createElement('div');
    box.id = 'startHelp'; box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;z-index:999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;background:#121316;color:#f2f2f3;font:18px/1.45 system-ui,sans-serif;text-align:center';
    add(box, 'b', 'The app didn’t open', 'font-size:24px');
    add(box, 'span', 'Your songs have not been deleted. Keep the app on this device, because removing it deletes them.', 'max-width:30em');
    var btn = add(box, 'button', 'Open again', 'min-height:52px;padding:0 28px;border:0;border-radius:12px;background:#f5a623;color:#111;font:700 18px system-ui,sans-serif');
    add(box, 'span', 'If this keeps happening, connect to the internet and tap Open again.', 'max-width:30em;color:#c9cad0;font-size:16px');
    btn.addEventListener('click', function () { btn.disabled = true; btn.textContent = 'Getting the app…'; repair().catch(function () {}).then(function () { location.reload(); }); });
    document.body.appendChild(box);
  }

  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  // If a newer version can be fetched, let it take over before opening again.
  async function repair() {
    var reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    await Promise.race([reg.update().catch(function () {}), wait(15000)]);
    for (var i = 0; reg.installing && i < 180; i++) await wait(500);
    if (reg.waiting) { reg.waiting.postMessage('skipWaiting'); await wait(1500); }
  }

  // An error this early may be harmless, so give the first screen a moment to show anyway.
  function soon() { setTimeout(show, 3000); }
  window.addEventListener('error', function (e) { if (!opened && (!e.target || e.target === window || e.target.tagName === 'SCRIPT')) soon(); }, true);
  window.addEventListener('unhandledrejection', function () { if (!opened) soon(); });
  setTimeout(show, 20000);   // nothing went wrong that could be seen, and still no app
})();
