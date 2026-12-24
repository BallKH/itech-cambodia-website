/* iTech Cambodia — live Phnom Penh weather effects
   Reads the current weather for Phnom Penh from Open-Meteo (free, no API
   key, no visitor data sent) and adds a matching, subtle effect to the dark
   banner at the top of the page:
     sunny (daytime) -> warm sunlight glow     cloudy -> slow drifting clouds
     rain -> fine falling rain                 thunderstorm -> rain + lightning
     fog -> soft drifting mist                 20–31 Dec -> falling snow
   Effects live only inside the banner (never over body text), pause when the
   banner is off-screen or the tab is hidden, and are skipped entirely for
   visitors who prefer reduced motion. Any failure leaves the page normal.
   Preview any effect with ?weather=sunny|cloudy|rain|storm|fog|snow|none */
(function () {
  "use strict";

  var LAT = 11.5564, LON = 104.9282, TZ = "Asia/Phnom_Penh";
  var API = "https://api.open-meteo.com/v1/forecast?latitude=" + LAT + "&longitude=" + LON +
    "&current=weather_code,is_day,cloud_cover&timezone=" + encodeURIComponent(TZ);
  var CACHE_KEY = "itech-weather";
  var CACHE_MS = 15 * 60 * 1000;

  var reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function isChristmasSeason() {
    try {
      var parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, month: "numeric", day: "numeric" }).formatToParts(new Date());
      var m = 0, d = 0;
      parts.forEach(function (p) { if (p.type === "month") m = +p.value; if (p.type === "day") d = +p.value; });
      return m === 12 && d >= 20 && d <= 31;
    } catch (e) {
      var now = new Date();
      return now.getMonth() === 11 && now.getDate() >= 20;
    }
  }

  // WMO weather interpretation codes -> effect name
  function effectFromCode(code, isDay) {
    if (code === 95 || code === 96 || code === 99) return "storm";
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
    if (code === 45 || code === 48) return "fog";
    if (code >= 71 && code <= 77) return "snow";
    if (code === 2 || code === 3) return "cloudy";
    if (code === 0 || code === 1) return isDay ? "sunny" : "none";
    return "none";
  }

  function readCache() {
    try {
      var c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
      if (c && Date.now() - c.t < CACHE_MS) return c.v;
    } catch (e) { /* storage blocked */ }
    return null;
  }
  function writeCache(v) {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), v: v })); } catch (e) { /* ignore */ }
  }

  function getWeather() {
    var cached = readCache();
    if (cached) return Promise.resolve(cached);
    if (!window.fetch) return Promise.resolve(null);
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 6000);
    return fetch(API, ctrl ? { signal: ctrl.signal } : undefined)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        clearTimeout(timer);
        if (!j || !j.current) return null;
        var v = { code: j.current.weather_code, isDay: j.current.is_day === 1 };
        writeCache(v);
        return v;
      })
      .catch(function () { clearTimeout(timer); return null; });
  }

  // ---------------------------------------------------------------------
  // Renderer: one canvas inside the banner
  // ---------------------------------------------------------------------
  function start(effect) {
    var host = document.querySelector(".hero, .page-header");
    if (!host || effect === "none") return;
    host.classList.add("wx-" + effect);
    document.documentElement.setAttribute("data-weather", effect);
    if (reduceMotion) return; // keep the static tint class only

    var canvas = document.createElement("canvas");
    canvas.className = "wx-canvas";
    canvas.setAttribute("aria-hidden", "true");
    host.insertBefore(canvas, host.firstChild);
    var ctx = canvas.getContext("2d");
    var W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    var items = [];
    var flash = 0, nextFlash = 0, bolt = null;

    function rand(a, b) { return a + Math.random() * (b - a); }

    function seed() {
      items = [];
      var area = (W * H) / (1280 * 600);
      var n;
      if (effect === "rain" || effect === "storm") {
        n = Math.round((effect === "storm" ? 170 : 110) * area);
        for (var i = 0; i < n; i++) items.push({ x: rand(0, W), y: rand(-H, H), l: rand(10, 22), v: rand(9, 15), a: rand(0.18, 0.42) });
      } else if (effect === "snow") {
        // depth mix: many tiny distant specks, some small crystals, a few
        // larger close-up ❄ flakes (bigger = closer = a bit faster/brighter)
        n = Math.round(110 * area);
        for (var j = 0; j < n; j++) {
          var roll = Math.random(), f;
          if (roll < 0.55) f = { kind: 0, size: rand(0.8, 1.7), v: rand(0.25, 0.55), a: rand(0.35, 0.7) };
          else if (roll < 0.85) f = { kind: 1, size: rand(5, 8), v: rand(0.5, 0.85), a: rand(0.6, 0.85) };
          else f = { kind: 2, size: rand(11, 17), v: rand(0.8, 1.2), a: rand(0.75, 0.95) };
          f.x = rand(0, W); f.y = rand(-H, H); f.s = rand(0, 6.28); f.sw = rand(0.3, 1.1);
          f.rot = rand(0, 6.28); f.spin = rand(-0.012, 0.012);
          items.push(f);
        }
      } else if (effect === "cloudy") {
        for (var k = 0; k < 6; k++) items.push({ x: rand(-0.2, 1) * W, y: rand(0.05, 0.55) * H, r: rand(0.16, 0.3) * Math.max(W, 700), v: rand(0.1, 0.25), a: rand(0.16, 0.26) });
      } else if (effect === "fog") {
        for (var f = 0; f < 4; f++) items.push({ x: rand(-0.3, 1) * W, y: rand(0.3, 0.95) * H, r: rand(0.35, 0.55) * Math.max(W, 700), v: rand(0.05, 0.14), a: rand(0.1, 0.17) });
      }
    }

    function resize() {
      var r = host.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      seed();
    }

    function softBlob(x, y, r, color, alpha) {
      var g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(" + color + "," + alpha + ")");
      g.addColorStop(1, "rgba(" + color + ",0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Six-armed ❄ crystal, pre-rendered once per size bucket and reused
    var flakeSprites = {};
    function flakeSprite(px) {
      var key = Math.round(px);
      if (flakeSprites[key]) return flakeSprites[key];
      var S = Math.ceil(key * 2.4 * DPR), c = document.createElement("canvas");
      c.width = c.height = S;
      var g = c.getContext("2d"), R = S * 0.4, cx = S / 2;
      g.translate(cx, cx);
      g.strokeStyle = "#ffffff";
      g.lineCap = "round";
      g.lineWidth = Math.max(1, S / 16);
      g.shadowColor = "rgba(200,225,255,0.9)";
      g.shadowBlur = S / 8;
      for (var arm = 0; arm < 6; arm++) {
        g.beginPath();
        g.moveTo(0, 0); g.lineTo(0, -R); // main arm
        [0.45, 0.72].forEach(function (t, k) { // two pairs of side branches
          var bl = R * (k ? 0.22 : 0.3);
          g.moveTo(0, -R * t); g.lineTo(-bl * 0.8, -R * t - bl * 0.75);
          g.moveTo(0, -R * t); g.lineTo(bl * 0.8, -R * t - bl * 0.75);
        });
        g.stroke();
        g.rotate(Math.PI / 3);
      }
      g.beginPath(); g.arc(0, 0, g.lineWidth * 1.1, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
      flakeSprites[key] = c;
      return c;
    }

    function makeBolt() {
      var x = rand(0.25, 0.9) * W, y = 0, pts = [[x, y]];
      while (y < H * rand(0.45, 0.75)) { x += rand(-28, 28); y += rand(18, 42); pts.push([x, y]); }
      return { pts: pts, life: 1 };
    }

    var t0 = performance.now(), last = t0;
    function frame(now) {
      var dt = Math.min(48, now - last) / 16.7; // ~1 at 60fps
      last = now;
      ctx.clearRect(0, 0, W, H);

      if (effect === "sunny") {
        var pulse = 0.85 + 0.15 * Math.sin((now - t0) / 2600);
        softBlob(W * 0.86, -H * 0.05, Math.max(W, H) * 0.55, "255,196,120", 0.20 * pulse);
        softBlob(W * 0.86, -H * 0.05, Math.max(W, H) * 0.22, "255,236,190", 0.22 * pulse);
        // a few faint light rays
        ctx.save();
        ctx.translate(W * 0.86, -H * 0.05);
        ctx.rotate(((now - t0) / 90000) % (Math.PI * 2));
        for (var r = 0; r < 7; r++) {
          ctx.rotate((Math.PI * 2) / 7);
          var grd = ctx.createLinearGradient(0, 0, 0, H * 1.1);
          grd.addColorStop(0, "rgba(255,225,170," + 0.07 * pulse + ")");
          grd.addColorStop(1, "rgba(255,225,170,0)");
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.moveTo(-14, 0); ctx.lineTo(14, 0); ctx.lineTo(70, H * 1.1); ctx.lineTo(-70, H * 1.1);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (effect === "rain" || effect === "storm") {
        ctx.lineCap = "round";
        ctx.lineWidth = 1.1;
        for (var i = 0; i < items.length; i++) {
          var d = items[i];
          d.y += d.v * dt; d.x -= d.v * 0.18 * dt;
          if (d.y > H) { d.y = rand(-40, -10); d.x = rand(0, W + 60); }
          ctx.strokeStyle = "rgba(190,220,255," + d.a + ")";
          ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * 0.18, d.y - d.l); ctx.stroke();
        }
        if (effect === "storm") {
          if (now > nextFlash) {
            flash = 1;
            bolt = Math.random() < 0.6 ? makeBolt() : null;
            nextFlash = now + rand(5000, 13000);
          }
          if (flash > 0.01) {
            ctx.fillStyle = "rgba(220,235,255," + 0.22 * flash + ")";
            ctx.fillRect(0, 0, W, H);
            if (bolt) {
              ctx.strokeStyle = "rgba(255,255,255," + 0.9 * flash + ")";
              ctx.lineWidth = 2;
              ctx.shadowColor = "rgba(170,210,255,0.9)";
              ctx.shadowBlur = 14;
              ctx.beginPath();
              bolt.pts.forEach(function (p, k) { if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
              ctx.stroke();
              ctx.shadowBlur = 0;
            }
            flash *= Math.pow(0.88, dt);
          }
        }
      } else if (effect === "snow") {
        for (var s = 0; s < items.length; s++) {
          var f = items[s];
          f.y += f.v * dt; f.s += 0.012 * dt; f.x += Math.sin(f.s) * f.sw * 0.35 * dt; f.rot += f.spin * dt;
          if (f.y > H + 20) { f.y = rand(-30, -8); f.x = rand(0, W); }
          ctx.globalAlpha = f.a;
          if (f.kind === 0) {
            ctx.fillStyle = "#ffffff";
            ctx.beginPath(); ctx.arc(f.x, f.y, f.size, 0, Math.PI * 2); ctx.fill();
          } else {
            var img = flakeSprite(f.size), d2 = f.size * 2.4;
            ctx.save();
            ctx.translate(f.x, f.y); ctx.rotate(f.rot);
            ctx.drawImage(img, -d2 / 2, -d2 / 2, d2, d2);
            ctx.restore();
          }
        }
        ctx.globalAlpha = 1;
      } else if (effect === "cloudy" || effect === "fog") {
        var color = effect === "fog" ? "225,232,242" : "235,242,252";
        for (var c = 0; c < items.length; c++) {
          var cl = items[c];
          cl.x += cl.v * dt;
          if (cl.x - cl.r > W) cl.x = -cl.r;
          softBlob(cl.x, cl.y, cl.r, color, cl.a);
          softBlob(cl.x + cl.r * 0.45, cl.y + cl.r * 0.05, cl.r * 0.7, color, cl.a * 0.8);
        }
      }
      raf = running ? requestAnimationFrame(frame) : 0;
    }

    var raf = 0, running = false, visible = true;
    function play() {
      var should = visible && !document.hidden;
      if (should && !running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
      else if (!should && running) { running = false; cancelAnimationFrame(raf); }
    }
    resize();
    window.addEventListener("resize", function () { resize(); });
    document.addEventListener("visibilitychange", play);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; play(); }).observe(host);
    }
    play();
  }

  function init() {
    var forced = new URLSearchParams(location.search).get("weather");
    if (forced) { start(forced === "thunderstorm" ? "storm" : forced); return; }
    if (isChristmasSeason()) { start("snow"); return; }
    getWeather().then(function (w) {
      if (w) start(effectFromCode(w.code, w.isDay));
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
