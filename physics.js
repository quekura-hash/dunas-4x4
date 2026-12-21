/* Dunas 4x4 - terreno y fisica del vehiculo.
   Modelo simplificado tipo "raycast vehicle" en 2D. Las unidades son metros, segundos y newtons.
   Los valores de presion de llantas son del juego, no una recomendacion para un vehiculo real. */
(function (root) {
  'use strict';

  var G = 9.81;
  var PI = Math.PI;
  var PSI_MIN = 8;
  var PSI_MAX = 35;

  var CAR = {
    m: 2100, I: 2800, R: 0.45,
    attachY: 0.15, wheelX: 1.35,
    sMax: 0.78, sMin: 0.12,
    k: 50000, c: 6000, bump: 260000
  };

  /* Suspension: un solo paquete con 8 mejoras, del nivel 0 (de fabrica) al 8 (long travel pro).
     De fabrica es corta y golpeadora: poco recorrido, resorte duro, casi sin amortiguacion y topes secos.
     Las primeras mejoras son amortiguadores; despues resortes, topes y mas recorrido. El nivel 8
     equivale al maximo de la version anterior (recorrido 72 cm, resorte blando, amortiguacion alta). */
  var SUSP = {
    tiers:  ['De f\u00E1brica', 'Mejores amortiguadores', 'Amortiguadores de gas', 'Resortes m\u00E1s suaves', 'Topes hidr\u00E1ulicos',
             'Kit de m\u00E1s recorrido', 'Coilovers', 'Coilovers con reservorio', 'Long travel pro'],
    travel: [0.26, 0.26, 0.28, 0.34, 0.40, 0.48, 0.56, 0.64, 0.72],             // recorrido total de la rueda (m)
    freq:   [1.60, 1.60, 1.55, 1.45, 1.35, 1.25, 1.16, 1.09, 1.05],             // frecuencia del resorte (Hz): menor = mas blando
    zetaC:  [0.10, 0.18, 0.25, 0.28, 0.31, 0.34, 0.36, 0.37, 0.38],             // amortiguacion al comprimir
    zetaR:  [0.08, 0.20, 0.30, 0.34, 0.38, 0.43, 0.46, 0.49, 0.50],             // amortiguacion al extender (rebote)
    stopK:  [560000, 560000, 540000, 480000, 420000, 350000, 300000, 265000, 240000],  // dureza del tope al fondo (N/m)
    stopZ:  [0, 0, 0.01, 0.025, 0.04, 0.055, 0.07, 0.085, 0.09]                 // zona de tope progresivo (m)
  };
  var SUSP_MAX = 8;
  function makeSusp(tier) {
    tier = Math.max(0, Math.min(SUSP_MAX, tier | 0));
    var T = SUSP.travel[tier];
    var meff = CAR.m / 2;
    var k = meff * Math.pow(2 * PI * SUSP.freq[tier], 2);
    var root = Math.sqrt(k * meff);
    var s0 = 0.46 + 0.18 * T;
    return {
      k: k, sag: meff * G / k, s0: s0,
      sMax: s0 + 0.4 * T, sMin: s0 - 0.6 * T, sFree: s0 + meff * G / k,
      cc: 2 * SUSP.zetaC[tier] * root, cr: 2 * SUSP.zetaR[tier] * root,
      stopK: SUSP.stopK[tier], zone: SUSP.stopZ[tier], travel: T
    };
  }

  // drive: reparto de fuerza [delantero, trasero]
  var GEARS = [
    { id: '2H', F: 0.5 * CAR.m * G, vmax: 30, drive: [0, 1], heat: 1.0, fuel: 0.9 },
    { id: '4H', F: 0.5 * CAR.m * G, vmax: 28, drive: [0.5, 0.5], heat: 1.0, fuel: 1.0 },
    { id: '4L', F: 1.25 * CAR.m * G, vmax: 8.5, drive: [0.5, 0.5], heat: 2.1, fuel: 1.4 },
    { id: 'R', F: 0.9 * CAR.m * G, vmax: 9, drive: [0.5, 0.5], heat: 1.0, fuel: 1.2, rev: true }
  ];

  // puntos duros del chasis: panza y defensas
  var HARD = [
    { lx: -1.15, ly: -0.42 }, { lx: 0.0, ly: -0.42 }, { lx: 1.15, ly: -0.42 },
    { lx: 2.2, ly: -0.1 }, { lx: -2.35, ly: -0.1 }
  ];
  // techo: si toca el suelo, volcadura
  var ROOF = [
    { lx: 0.6, ly: 1.28 }, { lx: -0.9, ly: 1.28 }, { lx: -0.15, ly: 1.34 }
  ];

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sgn(v) { return clamp(v / 0.6, -1, 1); }

  /* ---------- terreno ---------- */
  // El relieve se genera como una rejilla de alturas (cada 0.2 m) y luego se suaviza:
  // asi las crestas quedan definidas pero redondeadas, sin esquinas artificiales.
  var WHEELBASE = 2 * CAR.wheelX; // 2.7 m

  function buildStage(length, seed, duneShare) {
    length = length || 1200;
    duneShare = duneShare == null ? 0.7 : duneShare;
    var rnd = mulberry32(seed || 7);
    var r = function (a, b) { return a + (b - a) * rnd(); };
    var DX = 0.2, X0 = -80;
    var raw = [], rad = [], sections = [], base = 0;
    var cx = function () { return X0 + raw.length * DX; };
    var push = function (h, rr) { raw.push(h); rad.push(Math.round(rr)); };
    function flat(L, rr) { var n = Math.round(L / DX); for (var i = 0; i < n; i++) push(base, rr); }

    // tipo 0: duna chica, 1: mediana, 2: grande. Subida larga, cresta definida, bajada inclinada.
    function addDune(kind, p) {
      var H, Lw, S, pre;
      if (kind === 0) { H = r(1.4, 2.4); Lw = r(10, 15); S = r(0.45, 0.6); pre = r(2, 6); }
      else if (kind === 1) { H = r(3.5, 5.5); Lw = r(18, 26); S = r(0.5, 0.66); pre = r(3, 9); }
      else { H = r(7.0, 10.0) + 5.5 * p * p; Lw = r(24, 32) + 8 * p; S = r(0.58, 0.74); pre = r(4, 12); }
      flat(pre, 14);
      var n = Math.round(Lw / DX), i;
      for (i = 0; i < n; i++) push(base + H * Math.pow(i / n, 1.55), 8);
      var endOff = clamp(r(-0.6, 0.9), -1.5 - base, 2.5 - base);
      var m = Math.round(((H - endOff) / S) / DX);
      for (i = 0; i < m; i++) push(base + H - S * i * DX, 7 + 9 * (i / m));
      base += endOff;
    }
    // whoops: la longitud de onda se calcula con la distancia entre ejes.
    // 2 x entre ejes = un eje en cresta mientras el otro esta en valle (cabeceo maximo).
    // 1 x entre ejes = los dos ejes golpean a la vez (rebote).
    function addWhoops(L, p) {
      var pitch = rnd() < 0.7;
      var lam = pitch ? WHEELBASE * r(1.8, 2.15) : WHEELBASE * r(1.1, 1.3);
      var amp = pitch ? r(0.3, 0.5) + 0.15 * p : r(0.22, 0.35) + 0.1 * p;
      var nb = Math.max(4, Math.floor(L / lam)), tot = nb * lam, n = Math.round(tot / DX);
      for (var i = 0; i < n; i++) {
        var d = i * DX, e = Math.min(1, d / (2.5 * lam), (tot - d) / (2.5 * lam));
        e = e * e * (3 - 2 * e);
        var w = Math.pow((1 - Math.cos(6.28318 * d / lam)) / 2, 1.15);
        push(base + amp * e * w, 1);
      }
    }

    while (cx() < 30) push(0, 0);
    sections.push({ x0: X0, x1: cx(), mat: 0 });
    var duneLen = 0, whoopLen = 0;
    while (cx() < length + 20) {
      var x0 = cx(), p = Math.min(1, x0 / length);
      var useDune = (duneLen + whoopLen === 0) ? true : (duneLen / (duneLen + whoopLen) < duneShare);
      if (useDune) {
        var tgt = r(170, 260);
        while (cx() - x0 < tgt) {
          var q = rnd(), pb = 0.10 + 0.55 * p, ps = 0.3 - 0.15 * p;
          addDune(q < pb ? 2 : (q < pb + ps ? 0 : 1), p);
        }
        sections.push({ x0: x0, x1: cx(), mat: 1 }); duneLen += cx() - x0;
      } else {
        addWhoops(r(70, 120), p);
        sections.push({ x0: x0, x1: cx(), mat: 0 }); whoopLen += cx() - x0;
      }
    }
    var xr = cx(); flat(150, 0); sections.push({ x0: xr, x1: cx(), mat: 0 });

    var out = finishStage(length, raw, rad, sections, X0, DX);
    out.cans = [0.18, 0.4, 0.62, 0.84].map(function (f) { return { x: Math.round(length * f), taken: false }; });
    out.duneShare = duneLen / (duneLen + whoopLen);
    return out;
  }

  function finishStage(length, raw, rad, sections, X0, DX) {
    // suavizado con radio variable (dos pasadas, promedio con sumas acumuladas)
    var n = raw.length, hs = raw.slice(), i, pass;
    // el radio cambia como maximo 1 muestra por muestra, para que no aparezcan escalones
    for (i = 1; i < n; i++) rad[i] = Math.min(rad[i], rad[i - 1] + 1);
    for (i = n - 2; i >= 0; i--) rad[i] = Math.min(rad[i], rad[i + 1] + 1);
    for (pass = 0; pass < 2; pass++) {
      var P = new Float64Array(n + 1);
      for (i = 0; i < n; i++) P[i + 1] = P[i] + hs[i];
      var out = new Array(n);
      for (i = 0; i < n; i++) {
        var a = Math.max(0, i - rad[i]), b = Math.min(n - 1, i + rad[i]);
        out[i] = (P[b + 1] - P[a]) / (b - a + 1);
      }
      hs = out;
    }
    var sl = new Array(n);
    for (i = 0; i < n; i++) {
      var i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
      sl[i] = (hs[i1] - hs[i0]) / ((i1 - i0) * DX);
    }

    function heightAt(x) {
      var f = (x - X0) / DX;
      if (f <= 0) return hs[0];
      if (f >= n - 1) return hs[n - 1];
      var k = f | 0, t = f - k, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * hs[k] + (t3 - 2 * t2 + t) * sl[k] * DX +
        (-2 * t3 + 3 * t2) * hs[k + 1] + (t3 - t2) * sl[k + 1] * DX;
    }
    function slopeAt(x) {
      var f = (x - X0) / DX;
      if (f <= 0 || f >= n - 1) return 0;
      var k = f | 0, t = f - k;
      return sl[k] + (sl[k + 1] - sl[k]) * t;
    }
    function materialAt(x) {
      for (var j = 0; j < sections.length; j++) {
        if (x >= sections[j].x0 && x < sections[j].x1) return sections[j].mat;
      }
      return 0;
    }
    // monedas en arcos de brinco desde las crestas. Las de oro (tier 2) estan altas:
    // piden llegar a la cresta con mucha velocidad, y eso se logra con un vehiculo mejorado.
    var coins = [];
    function arc(xc, yc, v, th, dxs, tier, val, minClear) {
      for (var a = 0; a < dxs.length; a++) {
        var dx = dxs[a];
        var y = yc + 0.9 + Math.tan(th) * dx - G * dx * dx / (2 * v * v * Math.cos(th) * Math.cos(th));
        if (y - heightAt(xc + dx) >= minClear) coins.push({ x: xc + dx, y: y, tier: tier, val: val, taken: false });
      }
    }
    var lastCrest = -99;
    for (var cxw = 45; cxw < length - 30; cxw += 0.5) {
      if (materialAt(cxw) !== 1 || cxw - lastCrest < 14) continue;
      if (slopeAt(cxw - 0.5) > 0.02 && slopeAt(cxw) <= 0) {
        var yc = heightAt(cxw), drop = yc - heightAt(cxw + 18);
        if (drop < 3) continue;
        lastCrest = cxw;
        arc(cxw, yc, 9.5, 0.10, [4, 7, 10, 13, 16], 0, 1, 1.2);
        if (drop >= 5) arc(cxw, yc, 13, 0.22, [6, 10, 14, 18, 22], 1, 5, 1.5);
        if (drop >= 8) arc(cxw, yc, 16.5, 0.36, [8, 13, 18, 23, 28], 2, 25, 3.0);
      }
    }
    coins.sort(function (a, b) { return a.x - b.x; });
    var splitXs = []; for (var sx = 300; sx < length; sx += 300) splitXs.push(sx); splitXs.push(length);

    return {
      length: length, sections: sections, cans: [], coins: coins, splitXs: splitXs,
      heightAt: heightAt, slopeAt: slopeAt, materialAt: materialAt,
      endX: X0 + (n - 1) * DX
    };
  }

  /* ---------- nivel 2: DUNAS BRAVAS ---------- */
  // Recorrido disenado a mano en seis sectores; la semilla fija solo varia los whoops.
  var L2_LENGTH = 1800, L2_SEED = 29;
  function buildStage2() {
    var rnd = mulberry32(L2_SEED);
    var r = function (a, b) { return a + (b - a) * rnd(); };
    var DX = 0.2, X0 = -80;
    var raw = [], rad = [], sections = [], base = 0, secX = X0, duneLen = 0, whoopLen = 0;
    var cx = function () { return X0 + raw.length * DX; };
    var push = function (h, rr) { raw.push(h); rad.push(Math.round(rr)); };
    function flat(L, rr) { var n = Math.round(L / DX); for (var i = 0; i < n; i++) push(base, rr); }
    function until(x, rr) { while (cx() < x - DX / 2) push(base, rr); }
    // duna: subida larga, cresta redondeada y bajada recta. H: altura, Lw: largo de subida,
    // S: pendiente de bajada, end: nivel en que termina, crest: radio de suavizado de la cresta
    function dune(H, Lw, S, end, crest) {
      var n = Math.round(Lw / DX), i, top = base + H, foot = end || 0;
      for (i = 0; i < n; i++) push(base + H * Math.pow(i / n, 1.55), i / n > 0.75 ? crest : 8);
      var m = Math.round(((top - foot) / S) / DX);
      for (i = 0; i < m; i++) push(top - S * i * DX, i < m * 0.3 ? crest : 7 + 9 * (i / m));
      base = foot;
    }
    // hoya: entrada y salida en curva de coseno (sin aristas) y fondo plano para tomar impulso
    function hollow(depth, Lin, floor, Lout) {
      var i, n = Math.round(Lin / DX), top = base;
      for (i = 0; i < n; i++) push(top - depth * (1 - Math.cos(PI * i / n)) / 2, 8);
      base = top - depth; flat(floor, 10);
      n = Math.round(Lout / DX);
      for (i = 0; i < n; i++) push(base + depth * (1 - Math.cos(PI * i / n)) / 2, 8);
      base = top;
    }
    function close(mat, x) {
      until(x, 14);
      sections.push({ x0: secX, x1: cx(), mat: mat });
      var len = cx() - Math.max(0, secX); if (mat) duneLen += len; else whoopLen += len;
      secX = cx();
    }

    until(30, 0); sections.push({ x0: X0, x1: cx(), mat: 0 }); secX = cx();

    // 0-300 ENTRADA: dunas medianas encadenadas
    flat(6, 12);
    dune(4.5, 22, 0.55, 0, 9); flat(8, 12); dune(6.0, 25, 0.58, 0, 9); flat(6, 12);
    dune(5.0, 20, 0.60, -0.5, 9); flat(6, 12); dune(7.5, 30, 0.60, 0, 9); flat(8, 12);
    dune(6.5, 26, 0.62, 0, 9); flat(5, 12); dune(8.0, 30, 0.60, 0, 9);
    close(1, 300);

    // 300-600 DUNAS GRANDES: valles amplios y subidas largas
    flat(34, 14); dune(19, 62, 0.56, 0, 16);
    flat(36, 16); dune(22, 74, 0.56, 0, 18);
    close(1, 600);

    // 600-900 HOYAS: dos depresiones profundas
    flat(32, 12); hollow(10, 25, 18, 26);
    flat(52, 12); hollow(12, 30, 20, 32);
    close(1, 900);

    // 900-1170 WHOOPS: tierra con ondulaciones irregulares
    flat(14, 4);
    while (cx() < 1150) {
      var q = rnd();
      var lam = q < 0.4 ? r(4.8, 5.8) : (q < 0.7 ? r(2.9, 3.5) : r(6.0, 8.5));
      var amp = q < 0.4 ? r(0.38, 0.6) : (q < 0.7 ? r(0.2, 0.34) : r(0.45, 0.75));
      var n = Math.round(lam / DX);
      for (var i = 0; i < n; i++) push(base + amp * Math.pow((1 - Math.cos(2 * PI * i / n)) / 2, 1.1), 1);
    }
    close(0, 1170);

    // 1170-1500 CRESTAS ENCADENADAS: alturas distintas y poco descanso
    flat(8, 10);
    dune(7.0, 27, 0.68, 0, 8); flat(3, 10); dune(12.5, 42, 0.62, 0, 10); flat(3, 10);
    dune(4.0, 13, 0.55, 0, 7); flat(2, 10); dune(5.0, 15, 0.58, 0, 7); flat(10, 12);
    dune(14.0, 48, 0.70, 0, 11); flat(5, 10); dune(9.0, 30, 0.72, 0, 9);
    close(1, 1500);

    // 1500-1800 LA GRAN DUNA: impulso, subida larga, bajada controlable y recta a meta
    flat(38, 16); dune(27, 96, 0.45, 0, 24);
    close(1, 1800);
    var xr = cx(); flat(150, 0); sections.push({ x0: xr, x1: cx(), mat: 0 });

    var out = finishStage(L2_LENGTH, raw, rad, sections, X0, DX);
    out.duneShare = duneLen / (duneLen + whoopLen);
    // bidones en terreno alcanzable, antes de cada sector exigente
    out.cans = [150, 312, 455, 612, 745, 890, 1035, 1165, 1330, 1515].map(function (x) { return { x: x, taken: false }; });
    // monedas de ruta en las hoyas (los arcos de salto ya salen de las crestas)
    for (var hx = 640; hx <= 870; hx += 7) {
      if (Math.abs(out.slopeAt(hx)) > 0.08 || out.heightAt(hx) < -5) {
        out.coins.push({ x: hx, y: out.heightAt(hx) + 1.25, tier: 0, val: 1, taken: false });
      }
    }
    out.coins.sort(function (a, b) { return a.x - b.x; });
    return out;
  }

  /* ---------- vehiculo ---------- */
  function makeCar(stage, psi, gear, levels, mods) {
    var sp = makeSusp(levels);
    var rest = sp.s0;
    var car = {
      x: 6, y: 0, ang: 0, vx: 0, vy: 0, w: 0,
      mods: { eng: (mods && mods.eng) || 0, tire: (mods && mods.tire) || 0, fuel: (mods && mods.fuel) || 0 }, psi: psi, gear: gear, sp: sp, levels: Math.max(0, Math.min(SUSP_MAX, levels | 0)),
      thrIn: 0, brkIn: 0, thr: 0, brk: 0,
      fuel: 100, temp: 0.25, over: false, bead: 0, beadCool: 0,
      wheels: [
        { lx: CAR.wheelX, s: rest, grounded: false, N: 0, spin: false, rot: 0 },
        { lx: -CAR.wheelX, s: rest, grounded: false, N: 0, spin: false, rot: 0 }
      ],
      dead: null, finished: false, t: 0, stuck: 0, noFuelT: 0,
      score: 0, coins: 0, splits: [], pend: null,
      air: { on: false, t: 0, x0: 0, hmax: 0, rot: 0, prev: 0 },
      events: [],
      stats: {
        sandT: 0, dirtT: 0, spinSandT: 0, spinSandHighPsiT: 0, whoopAirT: 0, whoopT: 0,
        scrapeT: 0, beads: 0, maxTemp: 0.25, lowT: 0, overT: 0, lowDirtT: 0, highSandT: 0,
        fastWhoopT: 0, slowWhoopT: 0, cans: 0, topSpeed: 0,
        jumps: 0, flips: 0, bestJump: 0, bestHeight: 0, jumpPts: 0, coinTier: [0, 0, 0]
      }
    };
    car.y = stage.heightAt(car.x) + CAR.R + rest - CAR.attachY;
    return car;
  }

  function step(car, st, dt) {
    if (car.dead || car.finished) return;
    var M = CAR.m, R = CAR.R, sp = car.sp;
    var ST = car.stats;

    // entradas suavizadas
    car.thr += clamp(car.thrIn - car.thr, -8 * dt, 3.5 * dt);
    car.brk += clamp(car.brkIn - car.brk, -10 * dt, 10 * dt);
    car.psi = clamp(car.psi, PSI_MIN, PSI_MAX);
    var t = (car.psi - PSI_MIN) / (PSI_MAX - PSI_MIN);
    var gear = GEARS[car.gear];

    var cs = Math.cos(car.ang), sn = Math.sin(car.ang);
    var fx = cs, fy = sn, ux = -sn, uy = cs;
    var vf = car.vx * fx + car.vy * fy;

    // motor
    var power = 1;
    if (car.temp > 1) car.over = true;
    if (car.over && car.temp < 0.75) car.over = false;
    if (car.over) power = 0.35;
    if (car.fuel <= 0) power = 0;
    power *= (0.86 + 0.14 * t) * (1 + 0.09 * car.mods.eng);   // llanta mas baja = algo menos de fuerza
    var braking = false, Fe = 0;
    if (gear.rev) {
      // reversa: el gas empuja hacia atras y el freno siempre frena
      var rr = clamp(-vf / gear.vmax, 0, 1.2);
      Fe = -car.thr * power * gear.F * Math.max(0, 1 - rr * rr);
      braking = car.brk > 0.05;
    } else if (car.brk > 0.05 && vf < 0.8) {
      var rr2 = clamp(-vf / 9, 0, 1.2);
      Fe = -car.brk * 0.9 * CAR.m * G * power * Math.max(0, 1 - rr2 * rr2);
    } else {
      braking = car.brk > 0.05;
      var ratio = clamp(vf / gear.vmax, 0, 1.2);
      Fe = car.thr * power * gear.F * Math.max(0, 1 - ratio * ratio);
    }

    var Fx = 0, Fy = 0, T = 0;
    var inContact = 0;
    var whoopHere = st.materialAt(car.x) === 0 && car.x > 30;

    for (var i = 0; i < 2; i++) {
      var w = car.wheels[i];
      var Px = car.x + w.lx * fx + CAR.attachY * ux;
      var Py = car.y + w.lx * fy + CAR.attachY * uy;
      var s = sp.sMax, Cx = 0, Cy = 0, nx = 0, ny = 1, sl = 0, cphi = 1;
      for (var it = 0; it < 4; it++) {
        Cx = Px - ux * s; Cy = Py - uy * s;
        sl = st.slopeAt(Cx); cphi = 1 / Math.sqrt(1 + sl * sl);
        var gap = (Cy - st.heightAt(Cx)) * cphi - R;
        nx = -sl * cphi; ny = cphi;
        var nu = nx * ux + ny * uy;
        s = clamp(s + gap / Math.max(0.4, nu), -1, sp.sMax);
      }
      var contact = s < sp.sMax - 0.002;
      w.grounded = contact;
      w.spin = false;
      if (!contact) { w.s += (sp.sMax - w.s) * Math.min(1, 14 * dt); w.N = 0; continue; }
      inContact++;
      var sEff = Math.max(s, sp.sMin);
      var pen = sp.sMin - s; if (pen < 0) pen = 0;
      var ds = (sEff - w.s) / dt;
      w.s = sEff;
      var kEff = sp.k * (0.9 + 0.2 * t);
      var cEff = (ds < 0 ? sp.cc : sp.cr) * (0.92 + 0.16 * t);
      var zin = sp.sMin + sp.zone - sEff;
      var Nz = (sp.zone > 0 && zin > 0) ? sp.stopK * zin * zin / sp.zone : 0;
      var N = kEff * (sp.sFree - sEff) - cEff * ds + Nz + sp.stopK * pen;
      if (N < 0) N = 0;
      w.N = N;

      if (pen > 0.02 && car.psi < 11 && car.beadCool <= 0 && N > 34000) {
        car.bead = 6; car.beadCool = 10; ST.beads++;
        car.events.push({ type: 'bead', msg: 'Talon zafado: llanta muy baja en un impacto fuerte' });
      }

      var rx = Px - car.x, ry = Py - car.y;
      var vPx = car.vx - car.w * ry, vPy = car.vy + car.w * rx;
      var tx = cphi, ty = sl * cphi;
      var vc = vPx * tx + vPy * ty;

      var mat = st.materialAt(Cx);
      var mu, crr;
      if (mat === 1) { mu = 1.08 - 0.55 * t; crr = 0.10 + 0.30 * t; }
      else { mu = 0.82 + 0.14 * t; crr = 0.055 - 0.027 * t; }
      if (car.bead > 0) mu *= 0.5;
      mu *= 1 + 0.05 * car.mods.tire;
      // arranque suelto: a baja velocidad la llanta se desliza; con mas presion se desliza mas
      var Lz = clamp(1 - Math.abs(vf) / 9, 0, 1);
      mu *= 1 - Lz * Math.min(0.93, 0.25 + 1.1 * t) * (mat === 1 ? 1 : 0.9);

      var drive = Fe * gear.drive[i];
      var brakeF = braking ? car.brk * 9500 * sgn(vc) : 0;
      var roll = crr * N * sgn(vc);
      var lim = mu * N;
      var Ft;
      if (drive > 0 && drive - roll > lim) { Ft = 0.86 * lim - roll * 0; w.spin = true; }
      else { Ft = clamp(drive - roll - brakeF, -lim, lim); }
      if (Ft > lim) Ft = lim;
      if (Ft < -lim) Ft = -lim;

      var fxw = N * nx + Ft * tx, fyw = N * ny + Ft * ty;
      Fx += fxw; Fy += fyw; T += rx * fyw - ry * fxw;
      w.rot += (w.spin ? 26 : vc / R) * dt;

      if (mat === 1) { if (w.spin) { ST.spinSandT += dt / 2; if (car.psi > 20) ST.spinSandHighPsiT += dt / 2; } }
    }

    // puntos duros (panza y defensas)
    var scraping = false;
    for (var h = 0; h < HARD.length; h++) {
      var hp = HARD[h];
      var Hx = car.x + hp.lx * fx + hp.ly * ux, Hy = car.y + hp.lx * fy + hp.ly * uy;
      var gh = st.heightAt(Hx), hpen = gh - Hy;
      if (hpen > 0) {
        if (h < 3) scraping = true;
        var hs = st.slopeAt(Hx), hc = 1 / Math.sqrt(1 + hs * hs);
        var hnx = -hs * hc, hny = hc, htx = hc, hty = hs * hc;
        var hrx = Hx - car.x, hry = Hy - car.y;
        var hvx = car.vx - car.w * hry, hvy = car.vy + car.w * hrx;
        var vn = hvx * hnx + hvy * hny, vt = hvx * htx + hvy * hty;
        var HN = Math.max(0, 70000 * hpen - 9000 * vn);
        var HF = clamp(-vt * 3200, -0.9 * HN, 0.9 * HN);
        var hfx = HN * hnx + HF * htx, hfy = HN * hny + HF * hty;
        Fx += hfx; Fy += hfy; T += hrx * hfy - hry * hfx;
      }
    }
    if (scraping) ST.scrapeT += dt;

    // techo
    for (var q = 0; q < ROOF.length; q++) {
      var rp = ROOF[q];
      var Rx = car.x + rp.lx * fx + rp.ly * ux, Ry = car.y + rp.lx * fy + rp.ly * uy;
      if (Ry < st.heightAt(Rx) + 0.02) { car.dead = 'volcadura'; return; }
    }

    // brincos: distancia, altura y vueltas completas en el aire
    var air = car.air;
    if (inContact === 0) {
      if (!air.on) { air.on = true; air.t = 0; air.x0 = car.x; air.hmax = 0; air.rot = 0; air.prev = car.ang; }
      air.t += dt;
      var dAng = car.ang - air.prev;
      if (dAng > PI) dAng -= 2 * PI; if (dAng < -PI) dAng += 2 * PI;
      air.rot += dAng; air.prev = car.ang;
      var clear = car.y - st.heightAt(car.x);
      if (clear > air.hmax) air.hmax = clear;
    } else if (air.on) {
      air.on = false;
      var dist = car.x - air.x0, hh = air.hmax - 1.0;
      if (air.t > 0.7 && (dist >= 8 || hh >= 2.5)) {
        var fl = Math.floor(Math.abs(air.rot) / (2 * PI) + 0.2);
        var pd = dist >= 8 ? Math.round(dist * 12) : 0;
        var ph = hh > 2 ? Math.round((hh - 2) * 60) : 0;
        var pf = 0; for (var q2 = 1; q2 <= fl; q2++) pf += 700 + 300 * q2;
        car.pend = { timer: 0.55, dist: dist, h: Math.max(0, hh), flips: fl, back: air.rot > 0, pts: pd + ph + pf, pd: pd, ph: ph, pf: pf };
      }
    }

    // arrastre aerodinamico
    var sp = Math.sqrt(car.vx * car.vx + car.vy * car.vy);
    Fx -= 0.5 * 1.2 * 2.7 * sp * car.vx;
    Fy -= 0.5 * 1.2 * 2.7 * sp * car.vy;

    // control en el aire
    var alpha = T / CAR.I;
    if (inContact === 0) {
      alpha += (car.thr - (car.brk > 0.05 ? car.brk : 0)) * 6.5;
      car.w *= (1 - 0.16 * dt);
    }

    car.vx += (Fx / M) * dt;
    car.vy += (Fy / M - G) * dt;
    car.w += alpha * dt;
    car.x += car.vx * dt; car.y += car.vy * dt; car.ang += car.w * dt;
    if (car.ang > PI) car.ang -= 2 * PI;
    if (car.ang < -PI) car.ang += 2 * PI;

    // motor: calor y combustible
    var spd = Math.abs(car.vx);
    var heat = 0.016 * car.thr * gear.heat * (1 + 0.8 * (1 - Math.min(1, spd / 12)));
    var cool = 0.016 + 0.036 * Math.min(1, spd / 20);
    car.temp = clamp(car.temp + (heat - cool) * dt, 0.15, 1.15);
    if (car.temp > ST.maxTemp) ST.maxTemp = car.temp;
    if (car.over) ST.overT += dt;
    car.fuel = Math.max(0, car.fuel - (0.55 + 0.95 * car.thr) * gear.fuel * (1 - 0.12 * car.mods.fuel) * dt);
    if (car.bead > 0) car.bead -= dt;
    if (car.beadCool > 0) car.beadCool -= dt;

    // latas de combustible
    for (var c = 0; c < st.cans.length; c++) {
      var can = st.cans[c];
      if (!can.taken && Math.abs(car.x - can.x) < 2.4 && Math.abs(car.y - (st.heightAt(can.x) + 1.0)) < 2.6) {
        can.taken = true; car.fuel = Math.min(100, car.fuel + 30); ST.cans++;
        car.events.push({ type: 'can', msg: '+ combustible' });
      }
    }

    // estadisticas por terreno
    var matHere = st.materialAt(car.x);
    if (car.x > 30) {
      if (matHere === 1) {
        ST.sandT += dt;
        if (car.psi > 20) ST.highSandT += dt;
      } else {
        ST.dirtT += dt; ST.whoopT += dt;
        if (inContact === 0) ST.whoopAirT += dt;
        if (car.psi < 13) ST.lowDirtT += dt;
        if (spd > 14) ST.fastWhoopT += dt; else ST.slowWhoopT += dt;
      }
    }
    if (car.gear === 2) ST.lowT += dt;
    if (spd > ST.topSpeed) ST.topSpeed = spd;

    // atascado / sin combustible
    if (car.thr > 0.3 && Math.abs(vf) < 0.5 && inContact > 0) car.stuck += dt; else car.stuck = 0;
    if (car.stuck > 3) { car.dead = 'atascado'; return; }
    if (car.fuel <= 0) { car.noFuelT += dt; if (Math.abs(vf) < 0.4 && car.noFuelT > 1) { car.dead = 'sincombustible'; return; } }

    // brinco pendiente: cuenta solo si caes sin volcar
    if (car.pend) {
      car.pend.timer -= dt;
      if (car.pend.timer <= 0) {
        var pj = car.pend; car.pend = null;
        car.score += pj.pts; ST.jumps++; ST.flips += pj.flips; ST.jumpPts += pj.pts;
        if (pj.dist > ST.bestJump) ST.bestJump = pj.dist;
        if (pj.h > ST.bestHeight) ST.bestHeight = pj.h;
        car.events.push({ type: 'jump', dist: pj.dist, h: pj.h, flips: pj.flips, back: pj.back, pts: pj.pts });
      }
    }
    // monedas
    var coins = st.coins;
    for (var ci = 0; ci < coins.length; ci++) {
      var cn = coins[ci];
      if (cn.taken || Math.abs(cn.x - car.x) > 2) continue;
      var ddx = cn.x - car.x, ddy = cn.y - (car.y + 0.2);
      if (ddx * ddx + ddy * ddy < 2.4) {
        cn.taken = true; car.coins += cn.val; ST.coinTier[cn.tier]++;
        car.events.push({ type: 'coin', tier: cn.tier, val: cn.val, x: cn.x, y: cn.y });
      }
    }
    // parciales
    var nsp = car.splits.length;
    if (nsp < st.splitXs.length && car.x >= st.splitXs[nsp]) car.splits.push(car.t);

    car.t += dt;
    if (car.x >= st.length) { car.finished = true; }
  }

  var api = {
    CAR: CAR, SUSP: SUSP, SUSP_MAX: SUSP_MAX, makeSusp: makeSusp, GEARS: GEARS, PSI_MIN: PSI_MIN, PSI_MAX: PSI_MAX, ROOF: ROOF, HARD: HARD,
    buildStage: buildStage, buildStage2: buildStage2, makeCar: makeCar, step: step, clamp: clamp, lerp: lerp
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Dunas = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
