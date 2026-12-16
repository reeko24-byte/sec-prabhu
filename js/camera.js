/* A camera inside the app (v74, Billy 2026-12-16).
 *
 * The normal camera button hands over to the phone's own camera app. On a phone short of memory Android ends Chrome
 * while that app is open ("Tidak dapat menyelesaikan operasi sebelumnya karena sisa memori sedikit") and the picture
 * is lost -- and since photos are required, such a phone could send nothing. Here Chrome stays on the screen, so it is
 * the last thing Android ends. Beside the normal button on every phone since v75 (app.js, inAppCamera).
 *
 * The picture is one frame of the live view, at the size photo.js stores anyway (1600 px): no full-size photo is ever
 * held in memory. It can only be taken now, so it is a camera photo like any other.
 *
 * SA.camera.open(name) resolves to a JPEG File, or null when closed without one. One at a time.
 */
(function (SA) {

  var MAX = 1600;
  var $ = function (id) { return document.getElementById(id); };

  var done = null;          // resolves the open() under way
  var stream = null;
  var turn = 0;             // a camera that answers after it was closed belongs to an older turn
  var shot = null;          // { canvas, at } while the picture is being judged
  var torch = false;
  var selfie = false;       // the front camera (v76); every opening starts with the back one
  var ownBack = false;      // the history step back is ours, not the person's

  /* Which way up the phone is held (v75). The app is locked upright, so the live view of a phone held sideways is a
     picture lying on its side; the phone's camera app turns such a photo itself. Gravity says where up is: 0 = upright,
     90 = turned to the left (its right edge up), 270 = to the right, 180 = upside down. */
  var held = 0;

  function feel(event) {
    var g = event.accelerationIncludingGravity;
    if (!g || g.x == null || g.y == null) return;
    var sign = /iPhone|iPad|iPod/.test(navigator.userAgent) ? -1 : 1;      // iOS counts the other way
    var x = g.x * sign, y = g.y * sign;
    // Pointed at the ground there is no up; on the diagonal it is not clear: the last one stays
    if (Math.hypot(x, y) < 4 || Math.max(Math.abs(x), Math.abs(y)) < 1.3 * Math.min(Math.abs(x), Math.abs(y))) return;
    held = Math.abs(x) > Math.abs(y) ? (x > 0 ? 90 : 270) : (y > 0 ? 0 : 180);
    $('cam-hold').textContent = turnNeeded() % 180 ? 'Foto mendatar' : 'Foto tegak';
  }

  /** Degrees to the left that put the picture upright; a screen that turned along has done part of it. */
  function turnNeeded() {
    var screenTurn = (window.screen && screen.orientation && screen.orientation.angle) || 0;
    var left = (held - screenTurn + 360) % 360;
    // The front camera looks the other way: what is up at the phone's right edge is at the left of its picture
    return selfie ? (360 - left) % 360 : left;
  }

  /** The button names the camera it switches to. The live view of a selfie is a mirror, the way people expect it; the
      picture itself is not, or every word in it would be back to front. */
  function showSide() {
    $('cam-flip-text').textContent = selfie ? 'Kamera belakang' : 'Selfie';
    $('cam-video').classList.toggle('mirror', selfie);
  }

  /** Only where there are two cameras to switch between (known once the camera has been allowed). */
  function checkFlip(mine) {
    if (!navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (all) {
      if (mine !== turn) return;
      var n = all.filter(function (d) { return d.kind === 'videoinput'; }).length;
      $('cam-flip').classList.toggle('hidden', n === 1 && !selfie);
    }).catch(function () {});
  }

  /** Draws `source` (w x h) into the picture's canvas, turned to the left. */
  function paint(source, w, h, left) {
    var canvas = $('cam-shot');
    canvas.width = left % 180 ? h : w;
    canvas.height = left % 180 ? w : h;
    var context = canvas.getContext('2d');
    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate(-left * Math.PI / 180);
    context.drawImage(source, -w / 2, -h / 2, w, h);
  }

  function supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  function stop() {
    turn += 1;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
    torch = false;
    $('cam-video').srcObject = null;
  }

  function face(name) {
    ['live', 'review', 'error'].forEach(function (f) { $('cam-' + f).classList.toggle('hidden', f !== name); });
    $('cam-video').classList.toggle('hidden', name !== 'live');
    $('cam-shot').classList.toggle('hidden', name !== 'review');
  }

  function reason(error) {
    var name = (error && error.name) || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return 'Izin kamera ditolak. Buka Chrome → titik tiga → Setelan → Setelan situs → Kamera, izinkan situs ini, lalu coba lagi.';
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu coba lagi.';
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Kamera tidak ditemukan di HP ini.';
    return 'Kamera gagal dibuka' + (name ? ' (' + name + ')' : '') + '. Coba lagi.';
  }

  function start() {
    stop();
    var mine = turn;
    face('live');
    $('cam-shoot').disabled = true;
    $('cam-torch').classList.add('hidden');
    showSide();
    navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: selfie ? 'user' : 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      .then(function (got) {
        if (mine !== turn) { got.getTracks().forEach(function (t) { t.stop(); }); return null; }
        stream = got;
        var track = got.getVideoTracks()[0];
        // Taken away by the phone (a call, another app)
        track.onended = function () { if (mine === turn && !shot) fail({ name: 'NotReadableError' }); };
        var can = track.getCapabilities ? track.getCapabilities() : {};
        $('cam-torch').classList.toggle('hidden', !can.torch);
        $('cam-torch').setAttribute('aria-pressed', 'false');
        // Asked for the front camera, given the back one: this phone has no other, so not a mirror either
        var given = track.getSettings ? track.getSettings().facingMode : '';
        if (selfie && given === 'environment') { selfie = false; showSide(); }
        checkFlip(mine);
        var video = $('cam-video');
        video.srcObject = got;
        return video.play().then(function () { if (mine === turn) $('cam-shoot').disabled = !video.videoWidth; });
      }).catch(function (error) { if (mine === turn) fail(error); });
  }

  function fail(error) {
    stop();
    selfie = false;               // "Coba lagi" tries the back camera: a front one that fails must not be a dead end
    $('cam-why').textContent = reason(error);
    face('error');
    $('cam-retry').focus();
  }

  function shoot() {
    var video = $('cam-video');
    if (!stream || !video.videoWidth || $('cam-shoot').disabled) return;
    var scale = Math.min(1, MAX / Math.max(video.videoWidth, video.videoHeight));
    paint(video, Math.round(video.videoWidth * scale), Math.round(video.videoHeight * scale), turnNeeded());
    shot = { at: Date.now() };
    stop();                       // nothing held while the picture is judged
    face('review');
    $('cam-use').disabled = false;
    $('cam-use').focus();
  }

  /** By hand, a quarter to the right: a phone without the sensor, or pointed at the ground. */
  function turnByHand() {
    if (!shot || $('cam-use').disabled) return;
    var was = $('cam-shot');
    var copy = document.createElement('canvas');
    copy.width = was.width;
    copy.height = was.height;
    copy.getContext('2d').drawImage(was, 0, 0);
    paint(copy, copy.width, copy.height, 270);
    copy.width = copy.height = 0;
  }

  function use() {
    if (!shot || $('cam-use').disabled) return;
    $('cam-use').disabled = true;
    var at = shot.at;
    $('cam-shot').toBlob(function (blob) {
      close(blob ? new File([blob], 'kamera.jpg', { type: 'image/jpeg', lastModified: at }) : null);
    }, 'image/jpeg', 0.92);
  }

  function close(file, byBack) {
    if (!done) return;
    var finish = done;
    done = null;
    shot = null;
    stop();
    $('cam-shot').width = $('cam-shot').height = 0;
    window.removeEventListener('devicemotion', feel);
    $('cam').classList.add('hidden');
    document.documentElement.classList.remove('cam-open');
    if (!byBack && history.state && history.state.camera) { ownBack = true; history.back(); }
    finish(file || null);
  }

  function wire() {
    $('cam-shoot').addEventListener('click', shoot);
    $('cam-close').addEventListener('click', function () { close(null); });
    $('cam-again').addEventListener('click', function () { shot = null; start(); });
    $('cam-retry').addEventListener('click', start);
    $('cam-use').addEventListener('click', use);
    $('cam-turn').addEventListener('click', turnByHand);
    $('cam-flip').addEventListener('click', function () { selfie = !selfie; start(); });
    $('cam-torch').addEventListener('click', function () {
      var track = stream && stream.getVideoTracks()[0];
      if (!track) return;
      var want = !torch;
      track.applyConstraints({ advanced: [{ torch: want }] }).then(function () {
        torch = want;
        $('cam-torch').setAttribute('aria-pressed', String(want));
      }).catch(function () { $('cam-torch').classList.add('hidden'); });
    });
    // Android's Back closes the camera, not the app
    window.addEventListener('popstate', function () {
      if (ownBack) { ownBack = false; return; }
      close(null, true);
    });
    document.addEventListener('keydown', function (e) { if (done && e.key === 'Escape') close(null); });
    // Off while the app is in the background; back on when it returns
    document.addEventListener('visibilitychange', function () {
      if (!done || shot || !$('cam-error').classList.contains('hidden')) return;
      if (document.hidden) stop(); else start();
    });
  }
  var wired = false;

  SA.camera = {
    supported: supported,

    open: function (name) {
      if (done || !supported()) return Promise.resolve(null);
      if (!wired) { wire(); wired = true; }
      $('cam-name').textContent = name || 'Ambil foto';
      shot = null;
      selfie = false;
      $('cam-flip').classList.remove('hidden');
      held = (window.screen && screen.orientation && screen.orientation.angle) || 0;
      $('cam-hold').textContent = '';
      window.addEventListener('devicemotion', feel);
      // iPhone asks first, and only from a tap: this is one
      if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission) DeviceMotionEvent.requestPermission().catch(function () {});
      $('cam').classList.remove('hidden');
      document.documentElement.classList.add('cam-open');
      history.pushState({ camera: true }, '');
      return new Promise(function (resolve) { done = resolve; start(); });
    }
  };
}(window.SA));
