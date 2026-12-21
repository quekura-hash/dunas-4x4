/* Dunas 4x4 - dibujo, controles e interfaz. La fisica esta en physics.js */
(function () {
  'use strict';
  var D = window.Dunas;
  var $ = function (id) { return document.getElementById(id); };
  var clamp = D.clamp;

  var HDT = 1 / 120;
  // etapas: cada una con su recorrido, sus medallas y sus records (la etapa 1 conserva las claves de siempre)
  var STAGES = {
    1: { length: 1200, key: '', len: '1,200', tag: 'ETAPA 1 \u00B7 DESIERTO', sub: '70% dunas \u00B7 30% whoops \u00B7 1,200 m',
         medals: [{ n: 'Oro', t: 120, b: 80 }, { n: 'Plata', t: 135, b: 40 }, { n: 'Bronce', t: 160, b: 20 }],
         build: function () { return D.buildStage(1200, 11); } },
    2: { length: 1800, key: '.l2', len: '1,800', tag: 'ETAPA 2 \u00B7 DUNAS BRAVAS', sub: '85% dunas \u00B7 15% whoops \u00B7 1,800 m',
         medals: [{ n: 'Oro', t: 170, b: 80 }, { n: 'Plata', t: 190, b: 40 }, { n: 'Bronce', t: 225, b: 20 }],   // provisionales
         build: function () { return D.buildStage2(); } }
  };
  var stageId = 1;
  try { if (localStorage.getItem('dunas4x4.level') === '2') stageId = 2; } catch (e) { }
  var LENGTH = STAGES[stageId].length;
  function key(name) { return 'dunas4x4.' + name + STAGES[stageId].key; }
  var cv = $('cv'), ctx = cv.getContext('2d');
  var W = 0, H = 0, DPR = 1, S = 30, S0 = 30, OX = 0, OY = 0, viewM = 15;

  // suspension: un solo paquete de 8 mejoras (0 = de fabrica). #s0 a #s8 en la direccion lo fuerza para probar.
  function readLevels() {
    var m = /^#s([0-8])$/.exec(window.location.hash || '');
    return m ? +m[1] : 0;
  }
  var hashLv = /^#s[0-8]$/.test(window.location.hash || '');
  // progreso guardado: monedas y mejoras compradas
  var save = { wallet: 0, eng: 0, tire: 0, fuel: 0, susp: 0 };
  try {
    var sv = JSON.parse(localStorage.getItem('dunas4x4.save') || 'null');
    if (sv && typeof sv.wallet === 'number') {
      save = sv;
      if (Array.isArray(save.susp)) save.susp = Math.min(8, Math.round(save.susp.reduce(function (a, b) { return a + b; }, 0) * 8 / 12));   // progreso de la version de 4 ajustes
      else if (typeof save.susp !== 'number' || save.susp < 0 || save.susp > 8) save.susp = 0;
    }
  } catch (e) { }
  function persist() { try { localStorage.setItem('dunas4x4.save', JSON.stringify(save)); } catch (e) { } }
  function mods() { return { eng: save.eng, tire: save.tire, fuel: save.fuel }; }
  var levels = hashLv ? readLevels() : save.susp;
  var stage = STAGES[stageId].build();
  var psi = 20, gear = 1, state = 'menu', endTimer = 0;
  var car = D.makeCar(stage, psi, gear, levels, mods());
  var cam = { x: car.x + 5, y: car.y + 0.5 };
  var parts = [];
  var keys = { gas: false, brake: false }, touch = { gas: false, brake: false };
  var crestChk = 0, lastCrest = -1;
  var shown = {}, lastToastT = -99, clock = 0, prevOver = false, lowFuelShown = false;
  var best = null, bestSplits = null, runs = [];
  var splitSeen = 0;
  function loadRecords() {
    try { bestSplits = JSON.parse(localStorage.getItem(key('bestsplits')) || 'null'); } catch (e) { bestSplits = null; }
    try { runs = JSON.parse(localStorage.getItem(key('runs')) || '[]') || []; } catch (e) { runs = []; }
    try { best = parseFloat(localStorage.getItem(key('best'))) || null; } catch (e) { best = null; }
  }
  loadRecords();

  /* colores */
  function hex(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function mix(a, b, t) {
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
  }
  var SAND_SH = hex('#b98650'), SAND_LI = hex('#f1d29a');
  var DIRT_SH = hex('#7a4627'), DIRT_LI = hex('#b4713f');

  /* ---------- tamano ---------- */
  function resize() {
    var r = cv.getBoundingClientRect();
    W = Math.max(100, Math.round(r.width || window.innerWidth)); H = Math.max(100, Math.round(r.height || window.innerHeight));
    DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    S0 = H / 15; S = H / viewM; OX = W * 0.38; OY = H * 0.56;
    if (typeof miniBase !== 'undefined') miniBase = null;
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 150); setTimeout(resize, 600); });
  if (window.ResizeObserver) { try { new ResizeObserver(function () { resize(); }).observe(cv); } catch (e) { } }
  resize();

  /* ---------- mapa de progreso con el relieve ---------- */
  var miniCv = $('mini'), mctx = miniCv.getContext('2d'), miniBase = null, MW = 0, MH = 0, MY0 = 0, MY1 = 1;
  function miniX(x) { return clamp(x / LENGTH, 0, 1) * MW; }
  function miniY(h) { return MH - 4 - (h - MY0) / (MY1 - MY0) * (MH - 10); }
  function miniBuild() {
    var r = miniCv.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    if (!r.width) return;
    MW = Math.round(r.width * dpr); MH = Math.round(r.height * dpr);
    miniCv.width = MW; miniCv.height = MH;
    var N = 260, hs = [], i, mn = 1e9, mx = -1e9;
    for (i = 0; i <= N; i++) {
      var xm = i * LENGTH / N, h = stage.heightAt(xm);
      if (!stage.materialAt(xm)) {   // whoops: se exageran para que se vean en el mapa
        var s = 0, q; for (q = -12; q <= 12; q++) s += stage.heightAt(xm + q * 0.5);
        h = s / 25 + (h - s / 25) * 7;
      }
      hs.push(h); if (h < mn) mn = h; if (h > mx) mx = h;
    }
    MY0 = mn - 0.3; MY1 = mx + 1.2;
    miniBase = document.createElement('canvas'); miniBase.width = MW; miniBase.height = MH;
    var c = miniBase.getContext('2d');
    for (i = 0; i < N; i++) {
      var x0 = i / N * MW, x1 = (i + 1) / N * MW, yy = miniY(hs[i]);
      c.fillStyle = stage.materialAt(i * LENGTH / N) ? '#ebc98f' : '#b9794a';
      c.fillRect(x0, yy, x1 - x0 + 1, MH - yy);
    }
    c.strokeStyle = '#2b1e2e'; c.lineWidth = Math.max(1.5, dpr * 1.2); c.lineJoin = 'round'; c.beginPath();
    for (i = 0; i <= N; i++) { var px = i / N * MW, py = miniY(hs[i]); if (i) c.lineTo(px, py); else c.moveTo(px, py); }
    c.stroke();
    // parciales y meta
    c.fillStyle = 'rgba(43,30,46,.45)';
    stage.splitXs.forEach(function (sx0) { c.fillRect(miniX(sx0), 0, Math.max(1, dpr * 0.8), MH); });
  }
  function miniDraw() {
    if (!miniBase) { miniBuild(); if (!miniBase) return; }
    var dpr = Math.min(3, window.devicePixelRatio || 1);
    mctx.clearRect(0, 0, MW, MH);
    mctx.drawImage(miniBase, 0, 0);
    var cx = miniX(car.x);
    mctx.fillStyle = 'rgba(43,30,46,.38)'; mctx.fillRect(0, 0, cx, MH);          // lo ya recorrido
    for (var i = 0; i < stage.cans.length; i++) {                                // bidones
      var cn = stage.cans[i]; if (cn.taken) continue;
      mctx.fillStyle = '#2f8f6b'; mctx.fillRect(miniX(cn.x) - dpr * 1.5, miniY(stage.heightAt(cn.x)) - dpr * 7, dpr * 3, dpr * 6);
    }
    mctx.fillStyle = '#f4ebd8'; mctx.fillRect(MW - dpr * 3, 0, dpr * 3, MH);       // meta
    var cy = miniY(clamp(car.y - 0.4, MY0, MY1));
    mctx.fillStyle = '#f4ebd8'; mctx.fillRect(cx - dpr * 0.8, 0, dpr * 1.6, MH);
    mctx.beginPath(); mctx.arc(cx, cy, dpr * 5, 0, 6.2832); mctx.fillStyle = '#c9502b'; mctx.fill();
    mctx.lineWidth = dpr * 2; mctx.strokeStyle = '#f4ebd8'; mctx.stroke();
  }
  window.addEventListener('resize', function () { miniBase = null; });

  /* ---------- controles ---------- */
  function holdBtn(el, name) {
    function on(e) { e.preventDefault(); touch[name] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (x) { } }
    function off(e) { touch[name] = false; el.classList.remove('down'); }
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off);
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  holdBtn($('gas'), 'gas'); holdBtn($('brake'), 'brake');

  function setGear(g) {
    gear = g; car.gear = g;
    var bs = document.querySelectorAll('.chips button');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', String(+bs[i].getAttribute('data-gear') === g));
  }
  function setPsi(p) {
    psi = clamp(Math.round(p), D.PSI_MIN, D.PSI_MAX); car.psi = psi;
    $('psiVal').textContent = psi;
  }
  Array.prototype.forEach.call(document.querySelectorAll('.chips button'), function (b) {
    b.addEventListener('click', function () { setGear(+b.getAttribute('data-gear')); });
  });
  function repeater(el, delta) {
    var t1 = null, t2 = null;
    function stop() { clearTimeout(t1); clearInterval(t2); t1 = t2 = null; }
    el.addEventListener('pointerdown', function (e) {
      e.preventDefault(); setPsi(psi + delta); stop();
      t1 = setTimeout(function () { t2 = setInterval(function () { setPsi(psi + delta); }, 90); }, 350);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (n) { el.addEventListener(n, stop); });
  }
  repeater($('psiDn'), -1); repeater($('psiUp'), 1);

  window.addEventListener('keydown', function (e) {
    var k = e.code;
    if (k === 'ArrowRight' || k === 'KeyD' || k === 'ArrowUp' || k === 'KeyW') keys.gas = true;
    else if (k === 'ArrowLeft' || k === 'KeyA' || k === 'ArrowDown' || k === 'KeyS') keys.brake = true;
    else if (k === 'Digit1') setGear(0); else if (k === 'Digit2') setGear(1); else if (k === 'Digit3') setGear(2);
    else if (k === 'BracketLeft') setPsi(psi - 1); else if (k === 'BracketRight') setPsi(psi + 1);
    else if (k === 'Space') { e.preventDefault(); if (state === 'menu') startRun(); else if (state === 'over') startRun(); else togglePause(); }
    else return;
    if (k.indexOf('Arrow') === 0) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) {
    var k = e.code;
    if (k === 'ArrowRight' || k === 'KeyD' || k === 'ArrowUp' || k === 'KeyW') keys.gas = false;
    if (k === 'ArrowLeft' || k === 'KeyA' || k === 'ArrowDown' || k === 'KeyS') keys.brake = false;
  });
  window.addEventListener('blur', function () { keys.gas = keys.brake = touch.gas = touch.brake = false; if (state === 'run') togglePause(); });

  /* ---------- flujo ---------- */
  // vehiculos: por ahora uno; cada uno trae sus imagenes de inicio y garaje (se agregaran mas)
  var VEHICLES = [{ id: 'land-cruiser', name: 'Totoya Land Cruiser', startImg: 'truck_start.png', garageImg: 'truck_garage.png' }];
  var vehicle = VEHICLES[0];
  function applyVehicle() { $('heroImg').src = vehicle.startImg; $('gTruck').src = vehicle.garageImg; $('heroImg').alt = $('gTruck').alt = vehicle.name; }
  applyVehicle();
  function setBest() {
    $('walletTag').textContent = save.wallet;
    var lr = runs.length ? runs[runs.length - 1] : null;
    $('lastBar').innerHTML = lr
      ? '<b>\u00DALTIMA CARRERA</b><i></i><span>' + (lr.fin ? lr.t.toFixed(1) + ' s' : Math.round(lr.x) + ' m') + ' \u00B7 ' + lr.pts.toLocaleString('es-MX') + ' PTS \u00B7 ' + lr.coins + ' monedas' + (best ? ' \u00B7 R\u00E9cord ' + best.toFixed(1) + ' s' : '') + '</span>'
      : '<span>Tu primera aventura empieza aqu\u00ED</span>';
  }
  window.addEventListener('hashchange', function () { hashLv = /^#s[0-8]$/.test(window.location.hash || ''); if (state === 'menu') { levels = hashLv ? readLevels() : save.susp; setBest(); } });
  function showStage() {
    var L = STAGES[stageId];
    $('stageTag').textContent = L.tag; $('stageSub').textContent = L.sub; $('lenTxt').textContent = L.len;
    $('lv1').setAttribute('aria-pressed', String(stageId === 1)); $('lv2').setAttribute('aria-pressed', String(stageId === 2));
  }
  function setStage(n) {
    if (n === stageId) return;
    stageId = n; LENGTH = STAGES[n].length;
    try { localStorage.setItem('dunas4x4.level', String(n)); } catch (e) { }
    stage = STAGES[n].build(); car = D.makeCar(stage, psi, gear, levels, mods());
    cam.x = car.x + 5; cam.y = car.y + 0.5; miniBase = null; parts.length = 0;
    loadRecords(); showStage(); setBest();
  }
  $('lv1').addEventListener('click', function () { setStage(1); });
  $('lv2').addEventListener('click', function () { setStage(2); });
  showStage();
  setBest();

  var toastEl = $('toast'), toastTimer = 0;
  function pulse(score) {
    var el = $(score ? 'scoreW' : 'coinW'); if (!el) return;
    el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  }
  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'on' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.className = ''; }, 2800);
    lastToastT = clock;
  }
  // velocidad (km/h) hasta la que no se volco en las pruebas de whoops, por nivel de suspension (con un piloto automatico simple: orientativo)
  var WHOOP_SAFE = [22, 22, 36, 36, 36, 36, 36, 58, 58];
  function hint(key, msg) {
    if (shown[key] || clock - lastToastT < 5) return;
    shown[key] = true; toast(msg);
  }

  /* ---------- garaje ---------- */
  var UPG = [
    { k: 'susp', name: 'Suspensi\u00F3n', max: 8, wide: true, price: [40, 70, 110, 160, 220, 290, 380, 500], info: function (l) { return D.SUSP.tiers[l] + ' \u00B7 ' + Math.round(D.SUSP.travel[l] * 100) + ' cm'; } },
    { k: 'eng', name: 'Motor', max: 4, price: [80, 160, 300, 500], info: function (l) { return '+' + 9 * l + '% de fuerza'; } },
    { k: 'tire', name: 'Llantas', max: 3, price: [60, 120, 220], info: function (l) { return '+' + 5 * l + '% de agarre'; } },
    { k: 'fuel', name: 'Combustible', max: 3, price: [50, 100, 180], info: function (l) { return '-' + 12 * l + '% de consumo'; } },
  ];
  function lvOf(u) { return save[u.k]; }
  var UPG_IC = { susp: 'ic_shock.png', eng: 'ic_engine.png', tire: 'ic_tire.png', fuel: 'ic_jerry.png' };
  var UPG_NEXT = {
    susp: function (l) { return D.SUSP.tiers[l + 1]; },
    eng: function () { return '+9% fuerza'; },
    tire: function () { return '+5% agarre'; },
    fuel: function () { return '\u221212% consumo'; }
  };
  function renderGarage() {
    $('gWallet').textContent = save.wallet;
    var out = '', tot = 0, parts = [];
    UPG.forEach(function (u, i) {
      var l = lvOf(u), full = l >= u.max, pr = full ? 0 : u.price[l], pips = '', short = !full && save.wallet < pr;
      tot += l; parts.push((u.k === 'susp' ? 'SUSP ' : u.k === 'eng' ? 'MOTOR ' : u.k === 'tire' ? 'LLANTAS ' : 'COMB ') + l);
      for (var q = 0; q < u.max; q++) pips += '<u' + (q < l ? ' class="on"' : '') + '></u>';
      out += '<div class="gc' + (full ? ' max' : '') + (short ? ' short' : '') + '"><img class="gi" src="' + UPG_IC[u.k] + '" alt="">' +
        '<div class="gm"><div class="gh"><b class="gt">' + u.name + '</b></div><div class="gp"><div class="pips">' + pips + '</div><span class="gn">' + l + '/' + u.max + '</span></div>' +
        '<p class="gf">' + (full ? 'Completo' : UPG_NEXT[u.k](l)) + '</p></div>' +
        '<button class="buy" data-i="' + i + '"' + (full || short ? ' disabled' : '') + ' aria-label="' + u.name + (full ? ' al m\u00E1ximo' : ', mejorar por ' + pr + ' monedas') + '">' +
        (full ? 'M\u00C1X.' : '<i class="cdot"></i>' + pr) + '</button></div>';
    });
    $('gList').innerHTML = out;
    $('gLabel').textContent = tot ? parts.join(' \u00B7 ') : 'CONFIGURACI\u00D3N DE F\u00C1BRICA';
  }
  $('howBtn').addEventListener('click', function () { $('how').classList.add('on'); });
  $('howClose').addEventListener('click', function () { $('how').classList.remove('on'); });
  $('gList').addEventListener('click', function (e) {
    var c = e.target.closest ? e.target.closest('.gc') : null, b = c ? c.querySelector('.buy') : null; if (!b || b.disabled) return;
    var u = UPG[+b.getAttribute('data-i')], l = lvOf(u);
    if (l >= u.max || save.wallet < u.price[l]) return;
    save.wallet -= u.price[l];
    save[u.k]++;
    persist(); tone(880, 1320, 0.15, 0.2, 'triangle'); audioInit(); renderGarage(); setBest();
    levels = hashLv ? readLevels() : save.susp;
  });
  var garFrom = 'start';
  function openGarage(from) { garFrom = from; audioInit(); renderGarage(); $(from).classList.remove('on'); $('garage').classList.add('on'); }
  $('garBtn').addEventListener('click', function () { openGarage('start'); });
  $('endGar').addEventListener('click', function () { openGarage('end'); });
  $('garClose').addEventListener('click', function () { $('garage').classList.remove('on'); $(garFrom).classList.add('on'); levels = hashLv ? readLevels() : save.susp; setBest(); });
  function goMenu() {
    state = 'menu'; $('end').classList.remove('on'); $('pauseOv').classList.remove('on'); $('lights').classList.remove('on'); $('goTxt').textContent = '';
    $('app').classList.add('menu'); $('start').classList.add('on'); $('pause').classList.remove('paused');
    levels = hashLv ? readLevels() : save.susp; setBest();
  }
  $('endMenu').addEventListener('click', goMenu);
  $('pauseMenu').addEventListener('click', goMenu);
  $('resume').addEventListener('click', function () { togglePause(); });

  var hintAcc = { psi: 0, low: 0 };
  function hintsTick(dt) {
    if (state !== 'run' || car.dead || car.finished) return;
    var sl = stage.slopeAt(car.x), spd = Math.abs(car.vx), grounded = car.wheels[0].grounded || car.wheels[1].grounded;
    var pushing = car.thr > 0.5 && grounded && sl > 0.28 && spd < 2.6;
    hintAcc.psi = (pushing && psi >= 17) ? hintAcc.psi + dt : Math.max(0, hintAcc.psi - dt * 2);
    hintAcc.low = (pushing && psi <= 16 && gear !== 2) ? hintAcc.low + dt : Math.max(0, hintAcc.low - dt * 2);
    if (hintAcc.psi > 1.2 && !shown.psiHint) { shown.psiHint = true; toast('Intenta bajar la presi\u00F3n de las llantas (\u2212 junto a PSI)'); }
    else if (hintAcc.low > 1.6 && !shown.lowHint) { shown.lowHint = true; toast('Duna empinada: intenta poner 4L'); }
  }
  var countT = 0, countStep = -1;
  function lightsTick(dt) {
    countT += dt;
    var lamps = $('lights').querySelectorAll('i'), s = Math.min(3, Math.floor(countT / 0.8));
    if (s !== countStep) {
      countStep = s; $('lights').classList.add('on');
      for (var i = 0; i < 3; i++) lamps[i].className = s >= 3 ? 'g' : (i < s + 1 && s < 3 ? 'r' : '');
      if (s < 3) tone(520, 520, 0.2, 0.3, 'square');
      else { tone(1040, 1040, 0.6, 0.3, 'square'); $('goTxt').textContent = '\u00A1YA!'; state = 'run'; }
    }
    if (state === 'run' && countT > 3.6) { $('lights').classList.remove('on'); $('goTxt').textContent = ''; }
  }
  function startRun() {
    stage = STAGES[stageId].build();
    levels = hashLv ? readLevels() : save.susp;
    car = D.makeCar(stage, psi, gear, levels, mods());
    hintAcc.psi = hintAcc.low = 0; miniBase = null; parts.length = 0; splitSeen = 0; $('dlt').textContent = ''; shown = {}; prevOver = false; lowFuelShown = false; endTimer = 0;
    cam.x = car.x + 5; cam.y = car.y + 0.5; viewM = 15; S = H / viewM;
    $('start').classList.remove('on'); $('end').classList.remove('on'); $('app').classList.remove('menu');
    state = 'count'; countT = 0; countStep = -1; keys.gas = keys.brake = false;
    audioInit(); AU.prevGround = true; AU.prevVy = 0; AU.prevThr = 0; RP.rpm = 900; RP.g = 1; RP.shift = 0;
    playCrank(0); if (!AU.crank) { var tz = clock; setTimeout(function () { if (state === 'count') playCrank(Math.min(2.2, clock - tz)); }, 350); }
  }
  ['pointerdown', 'keydown'].forEach(function (ev) { window.addEventListener(ev, function () { audioInit(); }, { once: true, passive: true }); });
  $('go').addEventListener('click', startRun);
  $('again').addEventListener('click', startRun);

  var pausedFrom = 'run';
  function togglePause() {
    if (state === 'run' || state === 'count') {
      pausedFrom = state; state = 'pause'; $('pauseOv').classList.add('on'); $('lights').classList.remove('on');
      if (pausedFrom === 'run') countT = 9;
    } else if (state === 'pause') {
      state = pausedFrom; $('pauseOv').classList.remove('on');
      if (pausedFrom === 'count') { countStep = Math.min(3, Math.floor(countT / 0.8)); $('lights').classList.add('on'); }
    }
  }
  $('pause').addEventListener('click', togglePause);

  function finish() {
    state = 'over';
    $('lights').classList.remove('on'); $('goTxt').textContent = '';
    if (car.finished) sfx.win(); else if (car.dead === 'volcadura') sfx.crash();
    var st = car.stats, fin = car.finished;
    var title, kicker;
    if (fin) { title = '\u00A1Meta!'; kicker = 'Etapa completada'; }
    else if (car.dead === 'volcadura') { title = 'Volcadura'; kicker = 'Fin de la carrera'; }
    else if (car.dead === 'atascado') { title = 'Atascado'; kicker = 'Fin de la carrera'; }
    else { title = 'Sin combustible'; kicker = 'Fin de la carrera'; }
    var prev = runs.length ? runs[runs.length - 1] : null, prevBest = best, newBest = false;
    if (fin && (!best || car.t < best)) {
      newBest = true; best = car.t; bestSplits = car.splits.slice();
      try { localStorage.setItem(key('best'), String(best)); localStorage.setItem(key('bestsplits'), JSON.stringify(bestSplits)); } catch (e) { }
    }
    runs.push({ t: +car.t.toFixed(2), fin: !!fin, x: Math.round(car.x), pts: car.score, coins: car.coins, lv: String(levels), psi: psi, gear: gear });
    if (runs.length > 8) runs.shift();
    try { localStorage.setItem(key('runs'), JSON.stringify(runs)); } catch (e) { }
    setBest();
    $('endKicker').textContent = kicker;
    $('endTitle').textContent = title;
    var pct = Math.min(100, Math.round(car.x / LENGTH * 100));
    $('endStats').innerHTML =
      '<div><b>' + Math.max(0, Math.round(car.x)) + ' m</b><small>Distancia (' + pct + '%)</small></div>' +
      '<div><b>' + car.t.toFixed(1) + ' s</b><small>Tiempo</small></div>' +
      '<div><b>' + Math.round(st.topSpeed * 3.6) + '</b><small>km/h m\u00E1xima</small></div>' +
      '<div><b>' + car.score.toLocaleString('es-MX') + '</b><small>Puntos</small></div>' +
      '<div><b>' + car.coins + '</b><small>Monedas</small></div>' +
      '<div><b>' + st.flips + '</b><small>Flips</small></div>';
    var cmp = '';
    if (fin && prevBest && !newBest) cmp = '+' + (car.t - prevBest).toFixed(1) + ' s vs tu mejor';
    else if (newBest) cmp = prevBest ? '\u00A1Nuevo r\u00E9cord! ' + (car.t - prevBest).toFixed(1) + ' s' : '\u00A1Primer r\u00E9cord!';
    if (prev) {
      var dp = car.score - prev.pts;
      cmp += (cmp ? ' \u00B7 ' : '') + (dp >= 0 ? '+' : '') + dp.toLocaleString('es-MX') + ' pts vs la anterior';
    }
    var medal = null, MEDALS = STAGES[stageId].medals, gold = MEDALS[0].t;
    if (fin) for (var mi = 0; mi < MEDALS.length; mi++) if (car.t <= MEDALS[mi].t) { medal = MEDALS[mi]; break; }
    var reward = car.coins + Math.floor(Math.max(0, car.x) / 40) + (fin ? 40 : 0) + (medal ? medal.b : 0);
    save.wallet += reward; persist(); setBest();
    $('endGain').innerHTML = '+' + reward + ' monedas para mejoras (tienes ' + save.wallet + ')';
    cmp += (cmp ? ' \u00B7 ' : '') + (medal ? 'Medalla ' + medal.n : (fin ? 'Sin medalla (oro ' + Math.floor(gold / 60) + ':' + ('0' + gold % 60).slice(-2) + ')' : ''));
    $('endKicker').textContent = kicker; $('endCmp').textContent = cmp;

    var tips = [];
    function add(h, t) { tips.push('<li><b>' + h + '</b>' + t + '</li>'); }
    var inWhoops = stage.materialAt(car.x) === 0 && car.x > 60;
    if (car.dead === 'volcadura' && inWhoops) add('Whoops', 'Volcaste en los whoops. Con tu suspensi\u00F3n actual el l\u00EDmite seguro ronda los ' + WHOOP_SAFE[levels] + ' km/h: m\u00E1s r\u00E1pido sales volando de cresta en cresta. Suelta el gas al entrar' + (levels < 8 ? ' o mejora la suspensi\u00F3n.' : '.'));
    else if (car.dead === 'volcadura') add('Volcadura', 'Llegaste a la cresta con demasiada velocidad o caíste inclinado. Suelta el gas antes de coronar y usa gas o freno en el aire para quedar paralelo a la pendiente.');
    if (car.dead === 'atascado') add('Atascado', 'Las dunas grandes piden impulso: toma velocidad en el valle y no levantes el gas a mitad de la subida. Con menos presi\u00F3n la llanta no se entierra tanto.');
    if (car.dead === 'sincombustible') add('Combustible', 'Recoge los bidones del camino. Acelerar de m\u00E1s y usar 4L gasta m\u00E1s.');
    if (st.spinSandHighPsiT > 3) add('Patinaje en arena', 'Patinaste ' + Math.round(st.spinSandHighPsiT) + ' s en arena con m\u00E1s de 20 PSI. Menos presi\u00F3n agranda la huella y mejora la tracci\u00F3n.');
    if (st.beads > 0) add('Tal\u00F3n zafado', 'Pas\u00F3 ' + st.beads + (st.beads > 1 ? ' veces' : ' vez') + ': con menos de 11 PSI un impacto fuerte puede sacar la llanta del rin.');
    if (st.overT > 0 || st.lowT > 10) add('4L y temperatura', '4L da fuerza a baja velocidad pero calienta el motor. \u00DAsala en tramos lentos y t\u00E9cnicos, no en dunas r\u00E1pidas.');
    if (levels >= 7 && st.whoopT > 6 && st.slowWhoopT > st.fastWhoopT * 1.5) add('Whoops', 'Con tu suspensi\u00F3n actual aguantas whoops hasta cerca de ' + WHOOP_SAFE[levels] + ' km/h. Ibas m\u00E1s lento: puedes ganar tiempo.');
    if (gear === 0 && st.sandT > 5) add('2H en arena', 'Con 2H solo empujan las ruedas traseras. En arena suave 4H reparte la tracci\u00F3n entre los dos ejes.');
    if (!tips.length) add('Buena t\u00E9cnica', 'Presi\u00F3n y tracci\u00F3n bien elegidas para el terreno. Prueba bajar tu tiempo mejorando la l\u00EDnea en las dunas.');
    $('endTips').innerHTML = tips.slice(0, 3).join('');
    setTimeout(function () { if (state === 'over') $('end').classList.add('on'); }, 800);
  }

  /* ---------- actualizacion ---------- */
  function spawnDust(dt) {
    if (parts.length > 200) return;
    for (var i = 0; i < 2; i++) {
      var w = car.wheels[i];
      if (!w.grounded) continue;
      var spd = Math.abs(car.vx);
      var rate = (w.spin ? 70 : 0) + spd * 3.2;
      var n = rate * dt + Math.random();
      if (n < 1 || rate < 6) continue;
      var cs = Math.cos(car.ang), sn = Math.sin(car.ang);
      var ly = D.CAR.attachY - w.s;
      var cx = car.x + w.lx * cs - ly * sn, cy = car.y + w.lx * sn + ly * cs - D.CAR.R * 0.9;
      var sand = stage.materialAt(cx) === 1;
      parts.push({ x: cx, y: cy, vx: -car.vx * 0.25 + (Math.random() - 0.5) * 2, vy: 0.8 + Math.random() * 1.8 + (w.spin ? 1.5 : 0),
        life: 0, max: 0.6 + Math.random() * 0.6, size: (sand ? 0.3 : 0.2) + Math.random() * 0.3, sand: sand });
    }
  }
  function updateParts(dt) {
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i]; p.life += dt;
      if (p.life > p.max) { parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= 1.5 * dt; p.vx *= (1 - 0.8 * dt);
    }
  }

  function handleEvents() {
    for (var i = 0; i < car.events.length; i++) {
      var ev = car.events[i];
      if (ev.type === 'bead') { toast(ev.msg, true); sfx.warn(); }
      else if (ev.type === 'can') { toast('+30 combustible'); sfx.can(); }
      else if (ev.type === 'coin') { sfx.coin(ev.tier); pulse(); pops.push({ x: ev.x, y: ev.y, v: ev.val, tier: ev.tier, t0: clock }); }
      else if (ev.type === 'jump') {
        var parts2 = [];
        if (ev.flips) parts2.push((ev.flips > 1 ? ev.flips + ' FLIPS' : 'FLIP'));
        parts2.push(Math.round(ev.dist) + ' m');
        if (ev.h >= 1) parts2.push(ev.h.toFixed(1) + ' m de altura');
        toast('Brinco ' + parts2.join(' \u00B7 ') + ' \u00B7 +' + ev.pts.toLocaleString('es-MX'));
        sfx.jump(ev.flips); pulse(true);
      }
    }
    car.events.length = 0;
    if (car.over && !prevOver) { toast('Motor caliente: potencia reducida. Suelta el gas o sal de 4L.', true); sfx.warn(); }
    prevOver = car.over;
    if (!lowFuelShown && car.fuel < 15 && car.fuel > 0) { lowFuelShown = true; toast('Poco combustible: busca un bid\u00F3n', true); }
    if (clock - crestChk > 0.2) {
      crestChk = clock;
      if (car.thr > 0.3 && car.vx > 11 && clock - lastToastT > 2.5) {
        for (var d = 4; d <= 22; d += 2) {
          if (stage.slopeAt(car.x + d) > 0.05 && stage.slopeAt(car.x + d + 2) < -0.05 &&
              stage.heightAt(car.x + d) - stage.heightAt(car.x + d + 16) > 3.5) {
            var id = Math.round((car.x + d) / 10);
            if (id !== lastCrest) { lastCrest = id; toast('Cresta adelante: suelta el gas antes de coronar', true); }
            break;
          }
        }
      }
    }
    if (!shown.gold && clock - lastToastT > 3) {
      for (var gi = 0; gi < stage.coins.length; gi++) {
        var gc = stage.coins[gi];
        if (gc.tier === 2 && !gc.taken && gc.x > car.x + 4 && gc.x < car.x + 34) { shown.gold = true; toast('Moneda dorada muy alta: necesitar\u00E1s un veh\u00EDculo mejorado para alcanzarla'); break; }
      }
    }
    // parciales cada 300 m contra el mejor intento
    while (splitSeen < car.splits.length) {
      var si = splitSeen++, tt = car.splits[si], bs0 = bestSplits && bestSplits[si];
      var dd = bs0 != null ? tt - bs0 : null;
      var dl = $('dlt');
      if (dd != null) { dl.textContent = (dd >= 0 ? '+' : '') + dd.toFixed(1); dl.className = dd <= 0 ? 'up' : 'dn'; }
      toast('Parcial ' + stage.splitXs[si] + ' m \u00B7 ' + fmt(tt) + (dd != null ? ' (' + (dd >= 0 ? '+' : '') + dd.toFixed(1) + ' s)' : ''));
    }
    if (car.x > 30) {
      var m = stage.materialAt(car.x);
      if (m === 1 && psi > 20) hint('sand', 'Arena suave: baja la presi\u00F3n para ganar tracci\u00F3n.');
      if (m === 0 && car.x > 60 && psi < 12) hint('whoopLow', 'Whoops con poca presi\u00F3n: un impacto fuerte puede zafar el tal\u00F3n.');
      if (m === 0 && car.x > 60 && Math.abs(car.vx) * 3.6 > WHOOP_SAFE[levels] + 7) hint('whoopFast', 'Whoops muy r\u00E1pido para tu suspensi\u00F3n: suelta el gas o puedes volcar.');
    }
  }

  // camara: se aleja con la velocidad y cuando hay una duna grande adelante
  function updateCam(dt) {
    var rise = 0;
    for (var d = 4; d <= 48; d += 4) { var r = stage.heightAt(car.x + d) - car.y; if (r > rise) rise = r; }
    var sp = clamp(Math.abs(car.vx) / 28, 0, 1);
    var target = 15 + 4 * sp + 0.55 * clamp(rise - 3, 0, 10);
    viewM += (target - viewM) * Math.min(1, 1.6 * dt);
    S = H / viewM;
    var tx = car.x + 5 + clamp(car.vx, 0, 30) * 0.45;
    cam.x += (tx - cam.x) * Math.min(1, 5 * dt);
    var ty = car.y + 0.5 + 0.4 * clamp(rise - 1, 0, 8);
    if (stageId === 2) {   // baja la vista lo necesario para que el fondo de lo que viene no quede tras los controles
      var lo = 1e9;
      for (var q = -2; q <= 20; q += 2) lo = Math.min(lo, stage.heightAt(car.x + q));
      ty = Math.min(ty, lo + (H * 0.7 - OY) / S);
    }
    cam.y += (ty - cam.y) * Math.min(1, 4 * dt);
    // el vehiculo nunca queda detras de los pedales ni de los controles
    var scx = OX + (car.x - cam.x) * S, scy = OY - (car.y - cam.y) * S;
    if (scy > H * 0.66) cam.y -= (scy - H * 0.66) / S;
    var topY = H * (stageId === 2 ? 0.36 : 0.2);   // etapa 2: que no quede bajo el minimapa
    if (scy < topY) cam.y += (topY - scy) / S;
    if (scx < W * 0.3) cam.x -= (W * 0.3 - scx) / S;
    if (scx > W * 0.62) cam.x += (scx - W * 0.62) / S;
  }

  /* ---------- dibujo ---------- */
  function sx(x) { return OX + (x - cam.x) * S; }
  function sy(y) { return OY - (y - cam.y) * S; }

  function ridge(par, base, amp, col, off) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H);
    for (var x = 0; x <= W + 16; x += 14) {
      var u = (x + cam.x * S0 * par) * 0.0042 + off;
      var y = base - cam.y * S0 * par * 0.2 - amp * (0.55 * Math.sin(u) + 0.3 * Math.sin(u * 2.1 + 1.3) + 0.15 * Math.sin(u * 4.7 + 2.2));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W + 16, H); ctx.closePath(); ctx.fill();
  }

  function drawSky() {
    var g = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    g.addColorStop(0, '#5d4474'); g.addColorStop(0.45, '#e58a6c'); g.addColorStop(1, '#fbd7a0');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    var sxn = W * 0.74, syn = H * 0.36, rg = ctx.createRadialGradient(sxn, syn, 4, sxn, syn, H * 0.45);
    rg.addColorStop(0, 'rgba(255,238,200,.95)'); rg.addColorStop(0.12, 'rgba(255,214,150,.55)'); rg.addColorStop(1, 'rgba(255,200,140,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff3d6'; ctx.beginPath(); ctx.arc(sxn, syn, H * 0.045, 0, 6.2832); ctx.fill();
    ridge(0.06, H * 0.52, H * 0.07, '#9a6a8a', 0.5);
    ridge(0.14, H * 0.6, H * 0.08, '#c58270', 2.1);
    ridge(0.28, H * 0.68, H * 0.09, '#d89a68', 4.3);
  }

  function drawTerrain() {
    var step = 4, pts = [], i, x;
    for (x = -8; x <= W + 8; x += step) {
      var wx = cam.x + (x - OX) / S;
      pts.push({ x: x, wx: wx, y: sy(stage.heightAt(wx)), sl: stage.slopeAt(wx), m: stage.materialAt(wx) });
    }
    // base
    ctx.fillStyle = '#9a6a3c'; ctx.beginPath(); ctx.moveTo(pts[0].x, H + 4);
    for (i = 0; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y + 2);
    ctx.lineTo(pts[pts.length - 1].x, H + 4); ctx.closePath(); ctx.fill();
    // franjas por pendiente y material
    for (i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var lit = clamp(0.5 - (a.sl + b.sl) * 0.5 * 1.15, 0, 1);
      ctx.fillStyle = a.m ? mix(SAND_SH, SAND_LI, lit) : mix(DIRT_SH, DIRT_LI, lit);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x + 0.6, b.y); ctx.lineTo(b.x + 0.6, H + 4); ctx.lineTo(a.x, H + 4); ctx.closePath(); ctx.fill();
    }
    // sombra de profundidad
    var gd = ctx.createLinearGradient(0, H * 0.55, 0, H);
    gd.addColorStop(0, 'rgba(43,30,46,0)'); gd.addColorStop(1, 'rgba(43,30,46,.55)');
    ctx.fillStyle = gd; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    // marcas del viento
    ctx.lineWidth = 1.5;
    for (var k = 1; k <= 3; k++) {
      ctx.strokeStyle = 'rgba(43,30,46,' + (0.13 - k * 0.025) + ')';
      ctx.beginPath();
      for (i = 0; i < pts.length; i++) { var yy = pts[i].y + k * H * 0.035; if (i === 0) ctx.moveTo(pts[i].x, yy); else ctx.lineTo(pts[i].x, yy); }
      ctx.stroke();
    }
    // borde iluminado
    ctx.strokeStyle = 'rgba(255,244,214,.6)'; ctx.lineWidth = 2.2; ctx.beginPath();
    for (i = 0; i < pts.length; i++) { if (i === 0) ctx.moveTo(pts[i].x, pts[i].y); else ctx.lineTo(pts[i].x, pts[i].y); }
    ctx.stroke();
  }

  function drawSigns() {
    // salida y meta
    function post(x, label, checker) {
      var px = sx(x); if (px < -80 || px > W + 80) return;
      var gy = sy(stage.heightAt(x)), h = 4.6 * S;
      ctx.strokeStyle = '#2b1e2e'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(px, gy); ctx.lineTo(px, gy - h); ctx.stroke();
      var bw = 3.4 * S, bh = 1.3 * S, bx = px, by = gy - h;
      if (checker) {
        var n = 8, cw = bw / n;
        for (var i = 0; i < n; i++) for (var j = 0; j < 3; j++) {
          ctx.fillStyle = (i + j) % 2 ? '#2b1e2e' : '#f4ebd8'; ctx.fillRect(bx + i * cw, by + j * (bh / 3), cw, bh / 3);
        }
        ctx.strokeStyle = '#2b1e2e'; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
      } else {
        ctx.fillStyle = '#c9502b'; ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = '#f4ebd8'; ctx.font = '700 ' + Math.round(bh * 0.5) + 'px Bungee, Impact, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + bw / 2, by + bh / 2 + 1);
      }
    }
    post(0.5, 'SALIDA', false);
    post(LENGTH, 'META', true);
    // monedas
    var cs = stage.coins, cr = S * 0.42;
    for (var ci = 0; ci < cs.length; ci++) {
      var cn = cs[ci]; if (cn.taken) continue;
      var cpx = sx(cn.x); if (cpx < -20 || cpx > W + 20) continue;
      var cpy = sy(cn.y + Math.sin(clock * 2.4 + ci) * 0.1);
      var sq = 0.25 + 0.75 * Math.abs(Math.cos(clock * 3 + ci * 0.7));
      if (cn.tier === 2) {
        ctx.strokeStyle = 'rgba(255,226,140,' + (0.35 + 0.25 * Math.sin(clock * 4 + ci)) + ')'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cpx, cpy, cr * 1.7, 0, 6.2832); ctx.stroke();
      }
      ctx.fillStyle = ['#c9753a', '#d3dae2', '#f0b44a'][cn.tier];
      ctx.beginPath(); ctx.ellipse(cpx, cpy, cr * sq, cr, 0, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = '#2b1e2e'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = ['#e6a06a', '#f5f8fb', '#fff0b0'][cn.tier];
      ctx.beginPath(); ctx.ellipse(cpx, cpy, cr * sq * 0.45, cr * 0.45, 0, 0, 6.2832); ctx.fill();
    }
    // bidones
    for (var i = 0; i < stage.cans.length; i++) {
      var c = stage.cans[i]; if (c.taken) continue;
      var px = sx(c.x); if (px < -40 || px > W + 40) continue;
      var py = sy(stage.heightAt(c.x) + 1.0 + Math.sin(clock * 3 + i) * 0.12), u = S * 0.5;
      ctx.fillStyle = '#c9502b'; ctx.fillRect(px - u * 0.7, py - u * 0.9, u * 1.4, u * 1.8);
      ctx.fillStyle = '#7d2f16'; ctx.fillRect(px - u * 0.7, py - u * 0.1, u * 1.4, u * 0.18);
      ctx.fillStyle = '#f4ebd8'; ctx.fillRect(px - u * 0.18, py - u * 1.25, u * 0.36, u * 0.4);
      ctx.strokeStyle = '#2b1e2e'; ctx.lineWidth = 1.5; ctx.strokeRect(px - u * 0.7, py - u * 0.9, u * 1.4, u * 1.8);
    }
  }

  // vehiculo con ilustracion: carroceria sin ruedas + rueda que se dibuja en la posicion real de la suspension
  var SPR = { body: new Image(), wheel: new Image(), ok: 0 };
  SPR.body.onload = SPR.wheel.onload = function () { SPR.ok = (SPR.body.complete && SPR.body.naturalWidth && SPR.wheel.complete && SPR.wheel.naturalWidth) ? 1 : 0; };
  SPR.body.src = 'car_body.png'; SPR.wheel.src = 'car_wheel.png';
  var KX = 0.00288, KY = 0.0026, WC_Y = -0.35;   // metros por pixel de la ilustracion original; altura nominal del centro de rueda
  function drawWheel(w) {
    var R = D.CAR.R, t = (car.psi - D.PSI_MIN) / (D.PSI_MAX - D.PSI_MIN);
    var flat = 1 - t;
    var cy = D.CAR.attachY - w.s;
    ctx.save(); ctx.translate(w.lx, cy);
    // resorte y amortiguador: se ven comprimirse y estirarse
    var top = D.CAR.attachY - cy, segs = 7;
    ctx.strokeStyle = '#c9502b'; ctx.lineWidth = 0.09; ctx.lineJoin = 'miter'; ctx.beginPath(); ctx.moveTo(0, top);
    for (var z = 1; z < segs; z++) ctx.lineTo((z % 2 ? 0.1 : -0.1), top * (1 - z / segs));
    ctx.lineTo(0, 0); ctx.stroke();
    ctx.strokeStyle = '#2b1e2e'; ctx.lineWidth = 0.05; ctx.beginPath(); ctx.moveTo(-0.17, top); ctx.lineTo(-0.17, top * 0.35); ctx.stroke();
    ctx.scale(1 + 0.05 * flat, 1 - 0.06 * flat);
    if (SPR.ok) { ctx.rotate(-w.rot); var dw = R * 2.06; ctx.drawImage(SPR.wheel, -dw / 2, -dw / 2, dw, dw); ctx.restore(); return; }
    ctx.fillStyle = '#1b1620'; ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.2832); ctx.fill();
    ctx.rotate(-w.rot);
    ctx.fillStyle = '#1b1620';
    for (var k = 0; k < 18; k++) { ctx.save(); ctx.rotate(k * 6.2832 / 18); ctx.fillRect(R - 0.02, -0.055, 0.1, 0.11); ctx.restore(); }
    ctx.fillStyle = '#2d2533'; ctx.beginPath(); ctx.arc(0, 0, R * (0.68 + 0.04 * t), 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#d6c08f'; ctx.beginPath(); ctx.arc(0, 0, R * 0.46, 0, 6.2832); ctx.fill();
    ctx.strokeStyle = '#8c6a45'; ctx.lineWidth = 0.05;
    for (var j = 0; j < 5; j++) { ctx.save(); ctx.rotate(j * 6.2832 / 5); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 0.44, 0); ctx.stroke(); ctx.restore(); }
    ctx.fillStyle = '#2b1e2e'; ctx.beginPath(); ctx.arc(0, 0, R * 0.1, 0, 6.2832); ctx.fill();
    ctx.restore();
  }

  function poly(pts, fill) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }

  function drawCarSprite() {
    ctx.save();
    ctx.translate(sx(car.x), sy(car.y)); ctx.scale(S, -S); ctx.rotate(car.ang);
    // fondo oscuro de los arcos (fijo en el chasis), luego ruedas, luego carroceria encima
    ctx.fillStyle = '#231c26';
    var wxs = [-1.35, 1.35];
    for (var i = 0; i < 2; i++) { ctx.beginPath(); ctx.arc(wxs[i], WC_Y + 0.02, 0.58, 0, 6.2832); ctx.fill(); }
    drawWheel(car.wheels[0]); drawWheel(car.wheels[1]);
    var x0 = (35 - 941.5) * KX, wM = 1687 * KX, hM = 858 * KY, yTop = WC_Y + (705 - 24) * KY;
    ctx.save(); ctx.scale(1, -1); ctx.drawImage(SPR.body, x0, -yTop, wM, hM); ctx.restore();
    // piloto con casco
    ctx.fillStyle = '#e1a77a'; ctx.beginPath(); ctx.arc(-0.12, 0.93, 0.15, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#c9502b'; ctx.beginPath(); ctx.arc(-0.12, 0.97, 0.17, 3.14, 6.2832); ctx.fill();
    ctx.restore();
  }

  function drawCar() {
    if (SPR.ok) { drawCarSprite(); return; }
    ctx.save();
    ctx.translate(sx(car.x), sy(car.y)); ctx.scale(S, -S); ctx.rotate(car.ang);
    ctx.lineJoin = 'round';
    // sombra
    // llanta de refaccion
    ctx.fillStyle = '#1b1620'; ctx.beginPath(); ctx.arc(-2.28, 0.28, 0.36, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#d6c08f'; ctx.beginPath(); ctx.arc(-2.28, 0.28, 0.17, 0, 6.2832); ctx.fill();
    // carroceria
    poly([[-2.05, -0.4], [2.05, -0.4], [2.13, 0.0], [2.06, 0.4], [0.8, 0.46], [-2.05, 0.46]], '#f4ebd8');
    poly([[-1.55, 0.46], [-1.45, 1.08], [0.5, 1.08], [0.88, 0.46]], '#f4ebd8');
    ctx.fillStyle = '#c9502b'; ctx.fillRect(-2.05, 0.02, 4.16, 0.15);
    ctx.fillStyle = '#2b1e2e'; ctx.fillRect(-2.05, -0.4, 4.1, 0.1);
    // ventanas
    poly([[-1.3, 0.56], [-1.26, 0.98], [0.36, 0.98], [0.64, 0.56]], '#3f6f78');
    ctx.fillStyle = '#f4ebd8'; ctx.fillRect(-0.42, 0.56, 0.1, 0.44);
    // piloto
    ctx.fillStyle = '#e1a77a'; ctx.beginPath(); ctx.arc(-0.1, 0.78, 0.17, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#c9502b'; ctx.beginPath(); ctx.arc(-0.1, 0.84, 0.19, 3.14, 6.2832); ctx.fill();
    // portaequipaje y barra de luces
    ctx.strokeStyle = '#2b1e2e'; ctx.lineWidth = 0.06;
    ctx.beginPath(); ctx.moveTo(-1.35, 1.08); ctx.lineTo(-1.35, 1.2); ctx.lineTo(0.4, 1.2); ctx.lineTo(0.4, 1.08); ctx.stroke();
    ctx.fillStyle = '#f0b44a'; ctx.fillRect(0.0, 1.2, 0.4, 0.07);
    // faro y defensa
    ctx.fillStyle = '#f0b44a'; ctx.beginPath(); ctx.arc(2.04, 0.2, 0.09, 0, 6.2832); ctx.fill();
    ctx.fillStyle = '#2b1e2e'; ctx.fillRect(1.98, -0.38, 0.2, 0.18);
    // arcos y ruedas
    ctx.fillStyle = '#2b1e2e';
    for (var i = 0; i < 2; i++) { ctx.beginPath(); ctx.arc(car.wheels[i].lx, D.CAR.attachY - car.wheels[i].s, D.CAR.R + 0.1, 0, 6.2832); ctx.fill(); }
    drawWheel(car.wheels[0]); drawWheel(car.wheels[1]);
    ctx.restore();
  }

  function drawParts() {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], k = p.life / p.max;
      ctx.globalAlpha = (1 - k) * 0.55;
      ctx.fillStyle = p.sand ? '#f1d29a' : '#b4713f';
      ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), (p.size + k * 0.5) * S, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    drawSky(); drawTerrain(); drawSigns(); drawCar(); drawParts(); drawPops();
  }
  // "+valor" que sube y se desvanece donde se agarro la moneda
  var pops = [];
  function drawPops() {
    for (var i = pops.length - 1; i >= 0; i--) {
      var p = pops[i], a = clock - p.t0;
      if (a > 0.9 || a < 0) { pops.splice(i, 1); continue; }
      var e = a / 0.9, sc = e < 0.2 ? 0.6 + 2 * e : 1 + 0.0 * e, px = sx(p.x), py = sy(p.y) - 14 - 46 * (1 - Math.pow(1 - e, 2));
      ctx.save(); ctx.globalAlpha = e < 0.6 ? 1 : 1 - (e - 0.6) / 0.4; ctx.translate(px, py); ctx.scale(sc, sc);
      ctx.font = '800 italic ' + (p.tier === 2 ? 26 : p.tier === 1 ? 23 : 20) + 'px "Barlow Condensed",Impact,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(40,18,4,.9)'; ctx.lineJoin = 'round'; ctx.strokeText('+' + p.v, 0, 0);
      ctx.fillStyle = p.tier === 2 ? '#ffe28a' : p.tier === 1 ? '#f7c95a' : '#f0b44a'; ctx.fillText('+' + p.v, 0, 0);
      ctx.restore();
    }
  }

  /* ---------- HUD ---------- */
  var spdEl = $('spd'), dstEl = $('dst'), terr = $('terr');
  var lastTerr = '';
  var clkEl = $('clk'), coinEl = $('coinN'), scoreEl = $('scoreN');
  function fmt(t) { var m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }

  /* ---- instrumentos analogicos (SVG) ---- */
  var NS = 'http://www.w3.org/2000/svg';
  function se(tag, at, par) { var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]); if (par) par.appendChild(e); return e; }
  function pol(r, a) { var t = a * Math.PI / 180; return [50 + r * Math.sin(t), 50 - r * Math.cos(t)]; }
  function arcD(r, a, b) { var p = pol(r, a), q = pol(r, b); return 'M' + p[0].toFixed(2) + ' ' + p[1].toFixed(2) + 'A' + r + ' ' + r + ' 0 ' + (b - a > 180 ? 1 : 0) + ' 1 ' + q[0].toFixed(2) + ' ' + q[1].toFixed(2); }
  function dialDefs() {
    var s = se('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, document.body), d = se('defs', {}, s), g1;
    g1 = se('linearGradient', { id: 'gBezel', x1: 0, y1: 0, x2: 1, y2: 1 }, d);
    [['0', '#7b7b84'], ['.35', '#1b1b1f'], ['.6', '#5a5a62'], ['1', '#17171a']].forEach(function (q) { se('stop', { offset: q[0], 'stop-color': q[1] }, g1); });
    g1 = se('radialGradient', { id: 'gFace', cx: .5, cy: .42, r: .62 }, d);
    [['0', '#161619'], ['.8', '#080809'], ['1', '#2a1a07']].forEach(function (q) { se('stop', { offset: q[0], 'stop-color': q[1] }, g1); });
    g1 = se('linearGradient', { id: 'gGlass', x1: 0, y1: 0, x2: 0, y2: 1 }, d);
    se('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': .16 }, g1); se('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, g1);
  }
  // o: a0,a1 (grados), min,max, div (divisiones), every (cada cuantas es mayor), labels[], red[v0,v1], lr (radio de rotulos), fs (tam. letra), nl (largo aguja)
  function buildDial(svg, o) {
    svg.setAttribute('viewBox', '0 0 100 100');
    function ang(v) { return o.a0 + (v - o.min) / (o.max - o.min) * (o.a1 - o.a0); }
    se('circle', { cx: 50, cy: 50, r: 49, fill: 'url(#gBezel)' }, svg);
    se('circle', { cx: 50, cy: 50, r: 45.6, fill: '#050506' }, svg);
    se('circle', { cx: 50, cy: 50, r: 44.2, fill: 'url(#gFace)' }, svg);
    if (o.red) se('path', { d: arcD(40.2, ang(o.red[0]), ang(o.red[1])), fill: 'none', stroke: '#e8322a', 'stroke-width': 3.4 }, svg);
    var i, a, p, q, major, mid, inner;
    for (i = 0; i <= o.div; i++) {
      a = o.a0 + i / o.div * (o.a1 - o.a0); major = i % o.every === 0; mid = !major && o.mid && i % o.mid === 0;
      inner = major ? 33.5 : (mid ? 36.5 : 38.5);
      p = pol(42, a); q = pol(inner, a);
      se('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: '#efe6cf', 'stroke-width': major ? 1.7 : (mid ? 1.1 : .8), 'stroke-linecap': 'round' }, svg);
      if (major && o.labels[i / o.every]) {
        p = pol(o.lr, a);
        var t = se('text', { x: p[0], y: p[1], 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#efe6cf', 'font-family': "'Barlow Condensed','Arial Narrow',sans-serif", 'font-weight': 700, 'font-size': o.fs }, svg);
        t.textContent = o.labels[i / o.every];
      }
    }
    if (o.icon) { var ic = se('g', { class: 'ico', transform: 'translate(50 70) scale(1.2)' }, svg); o.icon(ic); }
    se('ellipse', { cx: 50, cy: 27, rx: 33, ry: 17, fill: 'url(#gGlass)' }, svg);
    var gn = se('g', { transform: 'rotate(' + o.a0 + ' 50 50)' }, svg);
    se('polygon', { points: '50,' + (50 - o.nl) + ' 52.1,50 51,' + (50 + 9) + ' 49,' + (50 + 9) + ' 47.9,50', fill: '#e8322a', stroke: '#4a0b08', 'stroke-width': .4 }, gn);
    se('circle', { cx: 50, cy: 50, r: 4.4, fill: '#18181b', stroke: '#74747c', 'stroke-width': 1 }, svg);
    return { g: gn, a: o.a0, ang: ang, svg: svg };
  }
  function pumpIcon(g) {
    se('rect', { x: -6, y: -8, width: 8.5, height: 15, rx: 1.2 }, g); se('rect', { x: -4, y: -5.5, width: 4.5, height: 4 }, g);
    se('path', { d: 'M2.5 -3 h3 v7.5 a1.6 1.6 0 0 0 3.2 0 v-9.5 l-2.2 -2.2' }, g);
  }
  function tempIcon(g) {
    se('path', { d: 'M-1.7 -8 v9.2 a3.3 3.3 0 1 0 3.4 0 v-9.2 a1.7 1.7 0 0 0 -3.4 0z' }, g);
    se('path', { d: 'M5 -3 h3 M5 0 h3 M-8.5 8.6 q2 -2 4 0 t4 0 t4 0 t4 0' }, g);
  }
  var DL = null;
  function initDials() {
    dialDefs();
    DL = {
      spd: buildDial($('dSpd'), { a0: -122, a1: 122, min: 0, max: 120, div: 24, every: 4, mid: 2, labels: ['0', '', '40', '', '80', '', '120'], lr: 28.5, fs: 10, nl: 36 }),
      fuel: buildDial($('dFuel'), { a0: -60, a1: 60, min: 0, max: 1, div: 8, every: 4, mid: 2, labels: ['E', '', 'F'], red: [0, .15], lr: 28, fs: 15, nl: 35, icon: pumpIcon }),
      temp: buildDial($('dTemp'), { a0: -60, a1: 60, min: 0, max: 1, div: 8, every: 4, mid: 2, labels: ['C', '', 'H'], red: [.84, 1], lr: 28, fs: 15, nl: 35, icon: tempIcon })
    };
  }
  initDials();
  var hudT = 0;
  function needle(n, v, dt) {   // la aguja se suaviza; los numeros digitales no
    var tg = n.ang(v); n.a += (tg - n.a) * (1 - Math.exp(-dt * 9));
    n.g.setAttribute('transform', 'rotate(' + n.a.toFixed(2) + ' 50 50)');
  }
  var dFuelEl = $('dFuel'), dTempEl = $('dTemp');
  function updateHud() {
    var now = performance.now(), dt = Math.min(0.1, Math.max(0.001, (now - (hudT || now - 16)) / 1000)); hudT = now;
    var kmh = Math.abs(car.vx) * 3.6, tp = clamp((car.temp - 0.15) / 0.85, 0, 1);
    needle(DL.spd, clamp(kmh, 0, 124), dt);
    needle(DL.fuel, clamp(car.fuel / 100, 0, 1), dt);
    needle(DL.temp, tp, dt);
    dFuelEl.setAttribute('class', 'dial' + (car.fuel < 15 ? ' warn' : ''));
    dTempEl.setAttribute('class', 'dial' + (car.temp > 0.95 || car.over ? ' hot' : (car.temp > 0.7 ? ' warn' : '')));
    spdEl.textContent = Math.round(kmh);
    clkEl.textContent = fmt(state === 'menu' ? 0 : car.t);
    coinEl.textContent = (car.coins < 10 ? '0' : '') + car.coins;
    scoreEl.textContent = car.score < 1000 ? ('00' + car.score).slice(-3) : car.score.toLocaleString('es-MX');
    dstEl.textContent = Math.max(0, Math.round(car.x));
    miniDraw();
    var label;
    if (car.x < 30) label = 'Salida';
    else label = stage.materialAt(car.x) ? '<b>Duna</b> &middot; arena suave' : '<b>Whoops</b> &middot; tierra compacta';
    if (label !== lastTerr) { terr.innerHTML = label; lastTerr = label; }
  }


  /* ---------- sonido: motor de 6 cilindros sintetizado ---------- */
  // En un 6 cilindros de 4 tiempos hay 3 explosiones por vuelta del cigueñal:
  // frecuencia de encendido = rpm / 60 x 3. Se suman armonicos, una onda un poco desafinada,
  // un sub-orden grave, saturacion de escape y una modulacion de volumen al ritmo del encendido.
  var AU = { ctx: null, muted: false, master: null, eng: null, noise: null, prevGround: true, prevVy: 0, prevThr: 0 };
  var RP = { rpm: 900, g: 1, shift: 0 };
  var RATIO = [0, 520, 300, 205, 150, 112]; // rpm por cada m/s, en cada cambio
  try { AU.muted = localStorage.getItem('dunas4x4.mute') === '1'; } catch (e) { }

  function makeNoiseBuf(c) {
    var len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  function buildEngine(c, dest, noiseBuf) {
    var amps = [0, 0.5, 1.0, 0.9, 0.72, 0.6, 0.46, 0.36, 0.3, 0.22, 0.18, 0.14, 0.1, 0.08, 0.06];
    var re = new Float32Array(15), im = new Float32Array(15), i;
    for (i = 1; i < 15; i++) im[i] = amps[i];
    var wave = c.createPeriodicWave(re, im);
    var o1 = c.createOscillator(), o2 = c.createOscillator(), o3 = c.createOscillator();
    o1.setPeriodicWave(wave); o2.setPeriodicWave(wave); o2.detune.value = 11; o3.type = 'sine';
    var g1 = c.createGain(), g2 = c.createGain(), g3 = c.createGain();
    g1.gain.value = 0.5; g2.gain.value = 0.32; g3.gain.value = 0.3;
    var sh = c.createWaveShaper(), cv = new Float32Array(512);
    for (i = 0; i < 512; i++) cv[i] = Math.tanh(2.4 * (i / 256 - 1));
    sh.curve = cv;
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7; lp.frequency.value = 900;
    var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 70;
    var am = c.createGain(); am.gain.value = 0.82;
    var lfo = c.createOscillator(), lg = c.createGain(); lg.gain.value = 0.18; lfo.connect(lg); lg.connect(am.gain);
    var out = c.createGain(); out.gain.value = 0;
    o1.connect(g1); o2.connect(g2); o3.connect(g3);
    g1.connect(sh); g2.connect(sh); g3.connect(sh);
    sh.connect(lp); lp.connect(hp); hp.connect(am); am.connect(out); out.connect(dest);
    var ns = c.createBufferSource(); ns.buffer = noiseBuf; ns.loop = true;
    var nbp = c.createBiquadFilter(); nbp.type = 'bandpass'; nbp.Q.value = 0.8; nbp.frequency.value = 700;
    var ng = c.createGain(); ng.gain.value = 0;
    ns.connect(nbp); nbp.connect(ng); ng.connect(out);
    var ot = c.createOscillator(); ot.type = 'sine'; ot.frequency.value = 2000;
    var gt = c.createGain(); gt.gain.value = 0; ot.connect(gt); gt.connect(out);
    [o1, o2, o3, lfo, ns, ot].forEach(function (n) { n.start(); });
    return { g1: g1, g2: g2, g3: g3, o1: o1, o2: o2, o3: o3, lfo: lfo, lp: lp, out: out, nbp: nbp, ng: ng, ot: ot, gt: gt };
  }
  function setEngine(e, t, rpm, thr, vol, tier) {
    tier = tier || 0;
    var f = rpm / 60 * 3;
    e.o1.frequency.setTargetAtTime(f, t, 0.03); e.o2.frequency.setTargetAtTime(f, t, 0.03);
    e.o3.frequency.setTargetAtTime(f * 0.5, t, 0.03); e.lfo.frequency.setTargetAtTime(f, t, 0.03);
    e.lp.frequency.setTargetAtTime(520 + rpm * 0.34 + thr * (1100 + 260 * tier), t, 0.05);
    e.ot.frequency.setTargetAtTime(1900 + rpm * 0.95, t, 0.06);
    e.gt.gain.setTargetAtTime(tier >= 2 ? 0.025 * (tier - 1) * thr * clamp((rpm - 2200) / 3000, 0, 1) : 0, t, 0.08);
    e.out.gain.setTargetAtTime(vol, t, 0.04);
    e.nbp.frequency.setTargetAtTime(400 + rpm * 0.25, t, 0.05);
    e.ng.gain.setTargetAtTime(0.15 * thr + 0.03, t, 0.05);
  }

  // ---------- volumen (musica y efectos) ----------
  var VOL = { mus: 0.75, sfx: 0.7 };
  try { var sv = JSON.parse(localStorage.getItem('dunas4x4.vol') || 'null'); if (sv) { VOL.mus = Math.min(1, Math.max(0, +sv.mus)); VOL.sfx = Math.min(1, Math.max(0, +sv.sfx)); } } catch (e) { }
  function applyVol() {
    if (AU.master) AU.master.gain.value = AU.muted ? 0 : 0.786 * VOL.sfx;
    if (AU.mus) AU.mus.gain.value = AU.muted ? 0 : VOL.mus;
  }
  function audioInit() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!AU.ctx) {
        var c = AU.ctx = new AC({ latencyHint: 'playback' });   // bufer mas amplio: menos cortes en telefonos
        // todo pasa por un limitador para que la suma de musica, motor y efectos no truene
        var lim = c.createDynamicsCompressor();
        lim.threshold.value = -8; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.2;
        var head = c.createGain(); head.gain.value = 0.6; head.connect(lim); lim.connect(c.destination);
        AU.master = c.createGain(); AU.master.connect(head);
        AU.mus = c.createGain(); AU.mus.connect(head); applyVol();
        var nb = makeNoiseBuf(c);
        AU.eng = buildEngine(c, AU.master, nb);
        // siseo de arena y viento
        var ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true;
        var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
        var ng = c.createGain(); ng.gain.value = 0;
        ns.connect(bp); bp.connect(ng); ng.connect(AU.master); ns.start();
        AU.noise = { bp: bp, g: ng, buf: nb };
        loadSamples(c); setTimeout(function () { loadVoice('ohno'); loadVoice('alaverga'); }, 0);
      }
      if (AU.ctx.state !== 'running' && !document.hidden) AU.ctx.resume();
    } catch (e) { AU.ctx = null; }
  }
  // ---------- musica: intro (menu), garaje y juego; se cruzan con un fundido ----------
  var MUS = { intro: { src: 'music_intro.mp3', vol: 0.66 }, garage: { src: 'music_garage.mp3', vol: 0.66 }, game: { src: 'music_game.mp3', vol: 0.62 } };
  var musicReady = false, musicWant = '', musicGain = 1;
  function musicInit() {
    if (musicReady || !AU.ctx) return;
    try {
      Object.keys(MUS).forEach(function (k) {
        var m = MUS[k], a = new Audio(m.src); a.loop = true; a.preload = 'auto'; a.crossOrigin = 'anonymous';
        var g = AU.ctx.createGain(); g.gain.value = 0;
        AU.ctx.createMediaElementSource(a).connect(g); g.connect(AU.mus);
        m.el = a; m.g = g; m.cur = 0;
      });
      musicReady = true;
    } catch (e) { }
  }
  function musicScene() {
    if ($('garage').classList.contains('on')) return 'garage';
    if ($('app').classList.contains('menu') || $('end').classList.contains('on')) return 'intro';
    return 'game';
  }
  function musicTick() {
    if (!musicReady || document.hidden) return;   // en segundo plano no se vuelve a arrancar
    var want = musicScene(), paused = $('pauseOv').classList.contains('on');
    Object.keys(MUS).forEach(function (k) {
      var m = MUS[k], target = k === want ? m.vol * (k === 'game' && paused ? 0.35 : 1) : 0;
      m.cur += (target - m.cur) * 0.12; if (Math.abs(target - m.cur) < 0.004) m.cur = target;
      m.g.gain.value = m.cur;
      if (m.cur > 0 && m.el.paused) { var p = m.el.play(); if (p && p.catch) p.catch(function () { }); }
      else if (m.cur === 0 && !m.el.paused) m.el.pause();
    });
  }
  setInterval(musicTick, 80);
  var primed = false;
  function unlockMusic() {
    audioInit(); musicInit();
    if (primed || !musicReady) return;
    // dentro del gesto del jugador: arranca y detiene cada pista para que el navegador deje reproducirlas despues
    primed = true;
    Object.keys(MUS).forEach(function (k) { var p = MUS[k].el.play(); if (p && p.then) p.then(function () { if (MUS[k].cur === 0) MUS[k].el.pause(); }).catch(function () { primed = false; }); });
  }
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach(function (ev) { window.addEventListener(ev, unlockMusic, true); });
  // al salir de la app o del navegador se apaga todo el audio; al volver se reanuda
  function audioSleep() {
    Object.keys(MUS).forEach(function (k) { if (MUS[k].el) MUS[k].el.pause(); });
    if (AU.ctx) AU.ctx.suspend();
  }
  function audioWake() { if (AU.ctx && !document.hidden) AU.ctx.resume(); }
  document.addEventListener('visibilitychange', function () { if (document.hidden) audioSleep(); else audioWake(); });
  window.addEventListener('pagehide', audioSleep);
  window.addEventListener('pageshow', audioWake);

  // Motor con tus grabaciones, por sintesis granular sincrona al ciclo del motor (como en los juegos de carreras):
  // cada "grano" es un ciclo completo del motor (6 encendidos) recortado en su fase exacta y reproducido
  // al ritmo que pide el RPM, con ventana de Hann y 50% de traslape. Asi no hay costuras de loop.
  var HANN = (function () { var a = new Float32Array(64); for (var i = 0; i < 64; i++) a[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 63); return a; })();
  function b64buf(s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }
  function pickCycle(S, F) {
    var T = S.T, n = T.length - 2, cand = [], k;
    for (k = 0; k < n; k++) {
      if (S.bad[k] || S.bad[k + 1]) continue;
      var f = 6 / (T[k + 1] - T[k]);
      cand.push({ k: k, d: Math.abs(Math.log(f / F)) });
    }
    cand.sort(function (a, b) { return a.d - b.d; });
    var top = cand.slice(0, 5), i;
    if (S.prev >= 0) for (i = 0; i < top.length; i++) if (top[i].k === S.prev + 1 && Math.random() < 0.6) return top[i].k;
    var pick = top[Math.floor(Math.random() * Math.min(4, top.length))].k;
    return pick === S.prev ? top[(Math.floor(Math.random() * 3) + 1) % top.length].k : pick;
  }
  function scheduleGrains(c, S, untilT, Fat) {
    while (S.next < untilT) {
      var F = Fat(S.next), Pt = 6 / F, k = pickCycle(S, F), t0 = S.T[k], dur = S.T[k + 2] - t0;
      var src = c.createBufferSource(); src.buffer = S.buf; src.playbackRate.value = dur / (2 * Pt);
      var g = c.createGain(); g.gain.value = 0; src.connect(g); g.connect(S.bus);
      g.gain.setValueCurveAtTime(HANN, S.next, 2 * Pt);
      src.start(S.next, t0); src.stop(S.next + 2 * Pt + 0.01);
      S.prev = k; S.next += Pt;
    }
  }
  function buildGranular(c, dest, buf, D0) {
    var bus = c.createGain(); bus.gain.value = 0;
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6000; lp.Q.value = 0.5;
    bus.connect(lp); lp.connect(dest);
    var bad = {}; D0.bad.forEach(function (i) { bad[i] = true; });
    return { buf: buf, T: D0.T, bad: bad, bus: bus, lp: lp, next: 0, prev: -1, F: 32.5 };
  }
  function loadSamples(c) {
    var D0 = window.ENGINE_DATA; if (!D0) return;
    try {
      c.decodeAudioData(b64buf(D0.srcB64), function (buf) {
        var S = buildGranular(c, AU.master, buf, D0);
        AU.samp = S;
        S.timer = setInterval(function () {
          if (!AU.ctx) return;
          var now = AU.ctx.currentTime;
          if (S.next < now) S.next = now + 0.03;
          scheduleGrains(AU.ctx, S, now + 0.14, function () { return S.F; });
        }, 25);
        AU.eng.g1.gain.value = 0; AU.eng.g2.gain.value = 0; AU.eng.g3.gain.value = 0;
      }, function () { });
      c.decodeAudioData(b64buf(D0.crankB64), function (b) { AU.crank = b; }, function () { });
    } catch (e) { }
  }
  function playCrank(off) {
    if (!AU.ctx || !AU.crank || AU.muted) return;
    var c = AU.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = AU.crank; g.gain.value = 0.9; s.connect(g); g.connect(AU.master); s.start(0, off || 0); AU.crankSrc = s;
  }
  function sampleUpdate(t, rpm, thr, vol) {
    var S = AU.samp; if (!S) return false;
    var sr = 650 + (clamp(rpm, 900, 6300) - 900) / 5400 * 1350;   // rango de tu grabacion (unas 650 a 2,000 rpm)
    S.F = sr / 20;
    S.bus.gain.setTargetAtTime(vol, t, 0.05);
    S.lp.frequency.setTargetAtTime(2600 + thr * 4800 + 350 * save.eng, t, 0.06);
    return true;
  }
  function tone(freq, endFreq, dur, vol, type) {
    if (!AU.ctx || AU.muted) return;
    var c = AU.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(AU.master); o.start(t); o.stop(t + dur + 0.05);
  }
  function burst(dur, vol, freq) {
    if (!AU.ctx || AU.muted) return;
    var c = AU.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = AU.noise.buf; f.type = 'lowpass'; f.frequency.value = freq || 700;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(AU.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  // voz "¡Ohh noo!" con la voz del telefono (sintesis de voz del navegador; cambia segun el dispositivo)
  function ohNoTTS() {
    try {
      if (AU.muted || !window.speechSynthesis || VOL.sfx <= 0) return;
      var u = new SpeechSynthesisUtterance('\u00A1Ohh, noo!'); u.lang = 'es-MX'; u.pitch = 1.5; u.rate = 0.8; u.volume = Math.min(1, VOL.sfx * 1.3);
      var vs = speechSynthesis.getVoices(), v = null;
      for (var i = 0; i < vs.length && !v; i++) if (/^es[-_]MX/i.test(vs[i].lang)) v = vs[i];
      for (var j = 0; j < vs.length && !v; j++) if (/^es/i.test(vs[j].lang)) v = vs[j];
      if (v) u.voice = v;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch (e) { }
  }
  // ---------- sonido de volcadura (el jugador escoge) ----------
  var CRASH = { kind: 'choque', vsel: 'alaverga' };
  try { var sc = JSON.parse(localStorage.getItem('dunas4x4.crash') || 'null'); if (sc) { CRASH.kind = sc.kind || 'choque'; CRASH.vsel = sc.vsel || (sc.voice === false ? 'ninguna' : 'alaverga'); } } catch (e) { }
  function clang(t0, n) { for (var i = 0; i < n; i++) (function (k) { setTimeout(function () { var f = 280 + Math.random() * 1500; tone(f, f * (0.85 + Math.random() * 0.2), 0.12 + Math.random() * 0.2, 0.1 + Math.random() * 0.08, Math.random() < 0.5 ? 'square' : 'sawtooth'); burst(0.08, 0.25, 3000 + Math.random() * 4000); }, t0 + k * (45 + Math.random() * 70)); })(i); }
  function playCrash(kind, withVoice) {
    if (withVoice) ohNo();   // la voz sale en el mismo instante de la volcadura
    if (kind === 'ninguno') return;
    if (kind === 'choque') {        // choque de lamina: golpe, chasquidos metalicos y rebotes
      burst(0.55, 0.9, 6000); tone(95, 28, 0.5, 0.7, 'sine'); clang(40, 9); setTimeout(function () { burst(0.3, 0.45, 2500); tone(70, 30, 0.3, 0.4, 'sine'); }, 380); setTimeout(function () { burst(0.2, 0.3, 3500); clang(0, 3); }, 620);
    } else if (kind === 'vidrios') { // choque con vidrios rotos
      burst(0.4, 0.8, 5000); tone(100, 30, 0.45, 0.65, 'sine'); clang(30, 5);
      for (var i = 0; i < 14; i++) (function (k) { setTimeout(function () { burst(0.05, 0.28, 8000 + Math.random() * 3000); tone(3000 + Math.random() * 3000, 2200, 0.05, 0.05, 'triangle'); }, 60 + k * (30 + Math.random() * 50)); })(i);
    } else if (kind === 'golpe') {   // golpe sordo y arrastre en la arena
      burst(0.35, 0.8, 1200); tone(80, 25, 0.6, 0.8, 'sine'); setTimeout(function () { burst(0.6, 0.35, 700); }, 150); setTimeout(function () { tone(60, 28, 0.35, 0.5, 'sine'); }, 420);
    } else {                         // jingle retro de "perdiste"
      burst(0.5, 0.5, 900); tone(110, 30, 0.5, 0.45, 'sine');
      [784, 740, 698, 659, 622, 587].forEach(function (f, i) { setTimeout(function () { tone(f, f * 0.98, 0.1, 0.16, 'square'); }, 250 + i * 95); });
      setTimeout(function () { tone(554, 140, 0.7, 0.18, 'square'); }, 250 + 6 * 95);
    }
  }
  // voces grabadas por el jugador (se cargan una vez y suenan por el bus de efectos)
  var VOICES = { ohno: { src: 'voz_ohno.mp3' }, alaverga: { src: 'voz_alaverga.mp3' } };
  function loadVoice(k) {
    var v = VOICES[k]; if (!v || v.buf || v.loading || !AU.ctx) return; v.loading = true;
    fetch(v.src).then(function (r) { return r.arrayBuffer(); }).then(function (ab) {
      return new Promise(function (ok, no) { AU.ctx.decodeAudioData(ab, ok, no); });
    }).then(function (b) { v.buf = b; v.loading = false; }).catch(function () { v.loading = false; });
  }
  function ohNo() {
    var k = CRASH.vsel;
    if (k === 'ninguna' || AU.muted) return;
    if (k === 'telefono') { ohNoTTS(); return; }
    var v = VOICES[k]; if (!v || !AU.ctx) return;
    if (!v.buf) { loadVoice(k); return; }
    var s = AU.ctx.createBufferSource(), gn = AU.ctx.createGain(); s.buffer = v.buf; gn.gain.value = 1.6;
    s.connect(gn); gn.connect(AU.master); s.start();
  }
  var sfx = {
    land: function (power) { var p = clamp(power, 0, 1); tone(95, 38, 0.28, 0.5 * p + 0.1, 'sine'); burst(0.22, 0.35 * p + 0.05, 500); },
    can: function () { tone(660, 660, 0.12, 0.25, 'triangle'); setTimeout(function () { tone(990, 990, 0.2, 0.25, 'triangle'); }, 90); },
    warn: function () { tone(180, 150, 0.35, 0.22, 'sawtooth'); },
    crash: function () { playCrash(CRASH.kind, true); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone(f, f, 0.25, 0.28, 'triangle'); }, i * 110); }); },
    coin: function (tier) {
      // "ding" de dos notas estilo videojuego de plataformas: nota corta y nota alta que se sostiene
      var k = [1, 1.122, 1.26][tier] || 1;
      tone(988 * k, 988 * k, 0.07, 0.2, 'square');
      setTimeout(function () { tone(1319 * k, 1319 * k, 0.32, 0.2, 'square'); }, 65);
    },
    jump: function (flips) {
      var n = flips ? 4 : 2;
      for (var i = 0; i < n; i++) (function (k) { setTimeout(function () { tone(440 * Math.pow(1.26, k), 440 * Math.pow(1.26, k), 0.18, 0.2, 'triangle'); }, k * 80); })(i);
    },
    blow: function () { burst(0.28, 0.12 + 0.02 * save.eng, 6000); },
    pop: function () { burst(0.06, 0.3, 1500); tone(140, 70, 0.07, 0.18, 'square'); }
  };

  function audioUpdate(dt) {
    if (!AU.ctx) return;
    var t = AU.ctx.currentTime, e = AU.eng, n = AU.noise;
    var live = (state === 'run' && !car.dead && !car.finished) || (state === 'count' && countT > 1.9);
    if (!live) { e.out.gain.setTargetAtTime(0, t, 0.08); n.g.gain.setTargetAtTime(0, t, 0.08); if (AU.samp) AU.samp.bus.gain.setTargetAtTime(0, t, 0.08); return; }
    var v = Math.abs(car.vx), thr = car.thr;
    var grounded = car.wheels[0].grounded || car.wheels[1].grounded;
    var spin = car.wheels[0].spin || car.wheels[1].spin;
    var low = car.gear === 2, rev = car.gear === 3;
    var k = rev ? 380 : (low ? 260 : RATIO[RP.g]);
    var wheelRpm = Math.max(900, v * k);
    if (thr > 0.25) wheelRpm = Math.max(wheelRpm, 1400 + thr * 1700);
    if (RP.shift > 0) RP.shift -= dt;
    else if (!rev && !low) {
      if (wheelRpm > 5300 && RP.g < 5) { RP.g++; RP.shift = 0.2; }
      else if (RP.g > 1 && (wheelRpm < 1900 || (thr > 0.85 && wheelRpm < 2700))) { RP.g--; RP.shift = 0.2; }
    }
    var target = wheelRpm;
    AU.airT = grounded ? 0 : (AU.airT || 0) + dt;
    AU.spinT = spin ? 0.4 : Math.max(0, (AU.spinT || 0) - dt);
    if (AU.airT > 0.25 || AU.spinT > 0) target = Math.max(target, 1000 + thr * 3300);   // motor libre: sube, sin saltos
    if (RP.shift > 0) target = Math.max(1400, target * 0.62); // cae el motor al cambiar
    if (car.fuel <= 0) target = 0;
    var rate = target > RP.rpm ? 0.16 : 0.32;
    RP.rpm += (target - RP.rpm) * Math.min(1, dt / rate);
    if (RP.rpm > 6250) RP.rpm = 6250;
    var vol = car.fuel <= 0 ? 0 : 0.10 + 0.17 * thr + 0.04 * clamp((RP.rpm - 900) / 5000, 0, 1);
    if (RP.shift > 0) vol *= 0.4;
    if (RP.rpm >= 6150 && Math.floor(clock * 16) % 2 === 0) vol *= 0.2;   // limitador de revoluciones
    if (car.over) vol *= 0.85;
    var sv = (0.55 + 0.45 * thr) * (RP.shift > 0 ? 0.75 : 1) * (RP.rpm >= 6150 ? 0.9 : 1) * (car.fuel <= 0 ? 0 : 1) * (car.over ? 0.85 : 1) * (state === 'count' ? 0.8 : 1);
    var usedSamples = sampleUpdate(t, state === 'count' ? 900 : RP.rpm, thr, 1.1 * sv * (1 + 0.05 * save.eng));
    setEngine(e, t, Math.max(RP.rpm, 300), thr, usedSamples ? vol * 0.55 : vol * (1 + 0.06 * save.eng), save.eng);
    // petardeo al soltar el gas con revoluciones altas
    if (AU.prevThr > 0.6 && thr < 0.12 && RP.rpm > 3500 && save.eng >= 2) sfx.blow();
    if (AU.prevThr > 0.6 && thr < 0.12 && RP.rpm > 3500 && Math.random() < 0.7) {
      for (var q = 0; q < 3 + (save.eng >= 3 ? 3 : 0); q++) setTimeout(sfx.pop, 50 + q * 90 + Math.random() * 50);
    }
    AU.prevThr = thr;
    var hiss = grounded ? clamp(v / 22, 0, 1) * 0.10 + (spin ? 0.08 : 0) : 0.02 + clamp(v / 30, 0, 1) * 0.03;
    n.g.gain.setTargetAtTime(hiss, t, 0.08);
    n.bp.frequency.setTargetAtTime(500 + v * 40, t, 0.1);
    if (grounded && !AU.prevGround && AU.prevVy < -3) sfx.land((-AU.prevVy - 3) / 9);
    AU.prevGround = grounded; AU.prevVy = car.vy;
  }
  function setMuted(m) {
    AU.muted = m;
    try { localStorage.setItem('dunas4x4.mute', m ? '1' : '0'); } catch (e) { }
    applyVol();
    $('mute').classList.toggle('off', m); $('mute').setAttribute('aria-pressed', String(!m)); $('mute').textContent = m ? 'SONIDO: DESACTIVADO' : 'SONIDO: ACTIVADO';
  }
  function syncVolUi() { $('volMus').value = Math.round(VOL.mus * 100); $('volSfx').value = Math.round(VOL.sfx * 100); $('volMusN').textContent = Math.round(VOL.mus * 100) + '%'; $('volSfxN').textContent = Math.round(VOL.sfx * 100) + '%'; }
  function saveVol() { try { localStorage.setItem('dunas4x4.vol', JSON.stringify(VOL)); } catch (e) { } }
  $('volMus').addEventListener('input', function () { VOL.mus = this.value / 100; audioInit(); applyVol(); syncVolUi(); saveVol(); });
  $('volSfx').addEventListener('input', function () { VOL.sfx = this.value / 100; audioInit(); applyVol(); syncVolUi(); saveVol(); });
  $('volSfx').addEventListener('change', function () { tone(660, 990, 0.12, 0.2, 'triangle'); });
  $('crashSel').value = CRASH.kind; $('crashVoice').value = CRASH.vsel;
  function saveCrash() { try { localStorage.setItem('dunas4x4.crash', JSON.stringify(CRASH)); } catch (e) { } }
  $('crashSel').addEventListener('change', function () { CRASH.kind = this.value; saveCrash(); audioInit(); playCrash(CRASH.kind, false); });
  $('crashVoice').addEventListener('change', function () { CRASH.vsel = this.value; saveCrash(); audioInit(); loadVoice(this.value); setTimeout(ohNo, 120); });
  // ---------- pantalla completa (solo si el navegador lo permite en este marco) ----------
  var FSE = document.fullscreenEnabled || document.webkitFullscreenEnabled;
  function inFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function toggleFs() {
    var d = document, el = d.documentElement;
    try {
      if (inFs()) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
      var r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
      var lock = function () { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () { }); } catch (e) { } };
      if (r && r.then) r.then(lock).catch(function () { }); else lock();
    } catch (e) { }
  }
  // ya abierto desde el icono de inicio: no hace falta el boton
  var APP_MODE = window.navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches);
  var FS_BTNS = ['fsStart', 'fsPause', 'fsHud'];
  if (!APP_MODE) FS_BTNS.forEach(function (id) { $(id).hidden = false; });
  // iPhone no permite pantalla completa desde la pagina: se explica como lograrla
  function fsPress() { if (FSE) toggleFs(); else $('fsHelp').classList.add('on'); }
  $('fsHelpClose').addEventListener('click', function () { $('fsHelp').classList.remove('on'); });
  $('fsStart').addEventListener('click', fsPress);
  $('fsPause').addEventListener('click', fsPress);
  $('fsHud').addEventListener('click', fsPress);
  function fsLabel() { $('fsPause').textContent = inFs() ? 'SALIR DE PANTALLA COMPLETA' : 'PANTALLA COMPLETA'; if (typeof resize === 'function') setTimeout(resize, 150); }
  document.addEventListener('fullscreenchange', fsLabel); document.addEventListener('webkitfullscreenchange', fsLabel);
  function openSnd() { audioInit(); syncVolUi(); $('sndOv').classList.add('on'); }
  $('sndBtn').addEventListener('click', openSnd);
  $('sndStart').addEventListener('click', openSnd);
  $('sndClose').addEventListener('click', function () { $('sndOv').classList.remove('on'); });
  syncVolUi();
  $('mute').addEventListener('click', function () { audioInit(); setMuted(!AU.muted); });
  $('mute').classList.toggle('off', AU.muted); $('mute').textContent = AU.muted ? 'SONIDO: DESACTIVADO' : 'SONIDO: ACTIVADO';

  /* ---------- bucle ---------- */
  var last = 0, acc = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts; clock += dt;
    if (Math.abs(cv.clientWidth - W) > 2 || Math.abs(cv.clientHeight - H) > 2) resize();
    if (state === 'count' || (countT > 0 && countT < 3.6 && state === 'run')) lightsTick(dt);
    if (state === 'run' || state === 'over') {
      if (state === 'run') { car.thrIn = (keys.gas || touch.gas) ? 1 : 0; car.brkIn = (keys.brake || touch.brake) ? 1 : 0; car.gear = gear; car.psi = psi; }
      else { car.thrIn = 0; car.brkIn = 0; }
      acc += dt; var n = 0;
      while (acc >= HDT && n < 8) { D.step(car, stage, HDT); acc -= HDT; n++; }
      if (n === 8) acc = 0;
      spawnDust(dt); handleEvents(); hintsTick(dt);
      if (state === 'run' && (car.dead || car.finished)) finish();
    }
    if (state !== 'pause') updateParts(dt);
    updateCam(state === 'pause' ? 0 : dt);
    audioUpdate(dt); draw(); updateHud();
  }
  requestAnimationFrame(frame);

  /* prueba desde la consola o scripts externos */
  window.__music = MUS; window.__voices = VOICES;
  window.__dunas = { sched: function (c, S, u, f) { scheduleGrains(c, S, u, f); }, build: buildGranular, get audio() { return AU; },  buildEngine: buildEngine, makeNoiseBuf: makeNoiseBuf,  get pops() { return pops; }, get clock() { return clock; }, get car() { return car; }, get state() { return state; }, startRun: startRun, setPsi: setPsi, setGear: setGear };
})();
