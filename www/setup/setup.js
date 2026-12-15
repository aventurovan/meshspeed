/* MeshSpeed — strona konfiguracji z linku (osobny plik, żeby strona działała ze ścisłą polityką CSP) */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.replace(/^#/, ''));
  var id = q.get('id') || h.get('id') || (!h.get('d') && !q.get('d') ? 'sf6' : null), d = q.get('d') || h.get('d');
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cfg = null;
  try {
    if (d) {
      var o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(d.replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); })));
      cfg = { name: String(o.n || 'Konfiguracja'), channels: (Array.isArray(o.c) ? o.c : []).map(function (c) { return { name: String(c[0]), secret: String(c[1] || '') }; }), radio: Array.isArray(o.r) ? { freqKhz: +o.r[0], bwHz: +o.r[1], sf: +o.r[2], cr: +o.r[3], pathBytes: +o.r[4] } : null };
    } else {
      if (!/^[a-z0-9_-]{1,32}$/.test(id)) throw new Error('zły identyfikator');
      var r = await fetch('./' + id + '.json', { cache: 'no-store' });
      if (!r.ok) throw new Error('brak pliku');
      cfg = await r.json();
    }
  } catch (e) {
    $('info').textContent = 'Nie udało się wczytać konfiguracji. Sprawdź, czy link jest cały.';
    return;
  }
  var num = function (v) { v = Number(v); return isFinite(v) ? v : 0; }; // liczby z linku/pliku nigdy nie trafiają na stronę jako tekst
  if (cfg.radio) cfg.radio = { freqKhz: num(cfg.radio.freqKhz), bwHz: num(cfg.radio.bwHz), sf: num(cfg.radio.sf), cr: num(cfg.radio.cr), pathBytes: num(cfg.radio.pathBytes) };
  if (d && !/^[A-Za-z0-9_-]+=*$/.test(d)) { $('info').textContent = 'Nie udało się wczytać konfiguracji. Sprawdź, czy link jest cały.'; return; }
  $('title').textContent = cfg.name || 'Konfiguracja MeshSpeed';
  $('info').textContent = cfg.info || 'Konfiguracja radia MeshCore do zastosowania w aplikacji MeshSpeed.';
  var rows = (cfg.channels || []).map(function (c) {
    var kind = c.name === 'Public' ? 'kanał publiczny' : /^#/.test(c.name) ? 'kanał hashtag' : 'kanał prywatny';
    return '<div class="row"><span>' + esc(c.name) + '</span><span>' + kind + '</span></div>';
  });
  if (cfg.radio) rows.push('<div class="row"><span>Radio</span><span>' + (cfg.radio.freqKhz / 1000).toFixed(3).replace('.', ',') + ' MHz · ' + String(cfg.radio.bwHz / 1000).replace('.', ',') + ' kHz · SF' + esc(cfg.radio.sf) + '</span></div>');
  $('list').innerHTML = rows.join(''); $('list').hidden = !rows.length;
  $('priv').hidden = !(cfg.channels || []).some(function (c) { return c.secret && !/^#/.test(c.name) && c.name !== 'Public'; });
  var tail = d ? 'd=' + encodeURIComponent(d) : 'id=' + encodeURIComponent(id);
  $('open').href = 'meshspeed://setup?' + tail;
  $('web').href = '../#' + (d ? 'd=' + encodeURIComponent(d) : 'setup=' + encodeURIComponent(id));
  var phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  $('phone').hidden = !phone; $('desk').hidden = phone;
  if (!phone) {
    try {
      var qr = qrcode(0, 'M'); qr.addData(location.origin + location.pathname + (d ? '#d=' + encodeURIComponent(d) : '?id=' + encodeURIComponent(id)), 'Byte'); qr.make();
      var n = qr.getModuleCount(), p = '';
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (qr.isDark(y, x)) p += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z';
      $('qr').innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 8) + ' ' + (n + 8) + '" shape-rendering="crispEdges" role="img" aria-label="Kod QR konfiguracji"><rect width="100%" height="100%" fill="#fff"/><path d="' + p + '" fill="#000"/></svg>';
    } catch (e) { $('qr').hidden = true; }
  }
})();
