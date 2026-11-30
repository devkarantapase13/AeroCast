"use strict";

const CONFIG = {
  GEO_URL: "https://geocoding-api.open-meteo.com/v1/search",
  WEATHER_URL: "https://api.open-meteo.com/v1/forecast",
  REVERSE_URL: "https://nominatim.openstreetmap.org/reverse",
  DEBOUNCE_MS: 380,
  MIN_CHARS: 2,
  MAX_CHARS: 60,
  SUGGESTIONS: 5,
  HOURS_SHOWN: 24,
  KEYS: { last: "aerocast.lastCity", units: "aerocast.units", recent: "aerocast.recent" },
  QUICK: [
    { name: "Pune", country: "India", lat: 18.5196, lon: 73.8554 },
    { name: "Rajkot", country: "India", lat: 22.3039, lon: 70.8022 },
    { name: "Tokyo", country: "Japan", lat: 35.6895, lon: 139.6917 },
    { name: "Reykjavik", country: "Iceland", lat: 64.1355, lon: -21.8954 },
    { name: "Cairo", country: "Egypt", lat: 30.0444, lon: 31.2357 },
    { name: "Sydney", country: "Australia", lat: -33.8678, lon: 151.2073 },
    { name: "New York", country: "United States", lat: 40.7143, lon: -74.006 }
  ]
};


const WEATHER_CODES = {
  0: { label: "Clear sky", kind: "clear" },
  1: { label: "Mainly clear", kind: "clear" },
  2: { label: "Partly cloudy", kind: "partly" },
  3: { label: "Overcast", kind: "cloud" },
  45: { label: "Fog", kind: "fog" },
  48: { label: "Rime fog", kind: "fog" },
  51: { label: "Light drizzle", kind: "drizzle" },
  53: { label: "Drizzle", kind: "drizzle" },
  55: { label: "Heavy drizzle", kind: "drizzle" },
  56: { label: "Freezing drizzle", kind: "drizzle" },
  57: { label: "Freezing drizzle", kind: "drizzle" },
  61: { label: "Light rain", kind: "rain" },
  63: { label: "Rain", kind: "rain" },
  65: { label: "Heavy rain", kind: "rain" },
  66: { label: "Freezing rain", kind: "rain" },
  67: { label: "Freezing rain", kind: "rain" },
  71: { label: "Light snow", kind: "snow" },
  73: { label: "Snow", kind: "snow" },
  75: { label: "Heavy snow", kind: "snow" },
  77: { label: "Snow grains", kind: "snow" },
  80: { label: "Rain showers", kind: "rain" },
  81: { label: "Rain showers", kind: "rain" },
  82: { label: "Violent showers", kind: "rain" },
  85: { label: "Snow showers", kind: "snow" },
  86: { label: "Heavy snow showers", kind: "snow" },
  95: { label: "Thunderstorm", kind: "storm" },
  96: { label: "Thunderstorm, hail", kind: "storm" },
  99: { label: "Severe thunderstorm", kind: "storm" }
};
function describe(code) {
  return WEATHER_CODES[code] || { label: "Unknown", kind: "cloud" };
}


const $ = (id) => document.getElementById(id);
const SVGNS = "http://www.w3.org/2000/svg";

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; 
  return node;
}
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVGNS, tag);
  for (const k in attrs) node.setAttribute(k, attrs[k]);
  return node;
}
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
function debounce(fn, ms) {
  let t;
  return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
}
function store(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
function recall(key, fallback) {
  try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
}
function qs(params) {
  return Object.keys(params).map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&");
}

class AppError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}


async function fetchJson(url, signal, failMessage) {
  let res;
  try {
    res = await fetch(url, { signal });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    throw new AppError("network", "Network problem. Check your internet connection and try again.");
  }
  if (!res.ok) throw new AppError("service", failMessage); 
  try {
    return await res.json();
  } catch (e) {
    throw new AppError("service", failMessage);
  }
}

async function searchCities(name, count, signal) {
  const url = CONFIG.GEO_URL + "?" + qs({ name: name, count: count, language: "en", format: "json" });
  const data = await fetchJson(url, signal, "The search service is not responding.");
  return (data.results || []).map((c) => ({
    name: c.name, country: c.country || "", region: c.admin1 || "", lat: c.latitude, lon: c.longitude
  }));
}

async function findCity(name, signal) {
  const results = await searchCities(name, 1, signal);
  if (!results.length) throw new AppError("notfound", "City not found. Check the spelling or try a larger nearby city.");
  return results[0];
}

async function getWeather(lat, lon, signal) {
  const url = CONFIG.WEATHER_URL + "?" + qs({
    latitude: lat,
    longitude: lon,
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl,is_day",
    hourly: "temperature_2m,precipitation_probability,weather_code",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,uv_index_max",
    forecast_days: 5,
    timezone: "auto"
  });
  return fetchJson(url, signal, "Could not load the forecast.");
}


function validateCity(raw) {
  const name = raw.split(",")[0].trim(); 
  if (!name) return { ok: false, message: "Type a city name to search." };
  if (name.length < CONFIG.MIN_CHARS) return { ok: false, message: "Type at least " + CONFIG.MIN_CHARS + " letters." };
  if (name.length > CONFIG.MAX_CHARS) return { ok: false, message: "That name is too long." };
  if (!/^[\p{L}\p{M}\s.'\u2019-]+$/u.test(name)) return { ok: false, message: "Use letters only - no numbers or symbols." };
  return { ok: true, name: name };
}


const state = {
  units: recall(CONFIG.KEYS.units, "c"),
  place: null,
  data: null,
  busy: false
};
let reqId = 0;
let controller = null;


function temp(c) { return Math.round(state.units === "f" ? c * 9 / 5 + 32 : c); }
function tempStr(c) { return temp(c) + "\u00B0"; }
function windStr(kmh) {
  return state.units === "f" ? Math.round(kmh * 0.621371) + " mph" : Math.round(kmh) + " km/h";
}
function windNum(kmh) { return state.units === "f" ? Math.round(kmh * 0.621371) : Math.round(kmh); }
function compassName(deg) {
  return ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"][Math.round(deg / 22.5) % 16];
}


const CLOUD = '<path d="M20 48h26a10 10 0 0 0 1-19.9A14 14 0 0 0 20 31a8.5 8.5 0 0 0 0 17z" fill="#fff" opacity=".96"/>';
const CLOUD_DARK = '<path d="M20 48h26a10 10 0 0 0 1-19.9A14 14 0 0 0 20 31a8.5 8.5 0 0 0 0 17z" fill="#c4cedb"/>';
function sunSvg(cx, cy, r, spin) {
  let rays = "";
  for (let i = 0; i < 8; i++) {
    rays += '<line x1="' + cx + '" y1="' + (cy - r - 4) + '" x2="' + cx + '" y2="' + (cy - r - 9) + '" transform="rotate(' + i * 45 + " " + cx + " " + cy + ')"/>';
  }
  return '<g class="' + (spin ? "ray" : "") + '" style="transform-origin:' + cx + "px " + cy + 'px" stroke="#ffc93c" stroke-width="3" stroke-linecap="round">' + rays + "</g>" +
    '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#ffc93c"/>';
}
function moonSvg(cx, cy) {
  return '<path d="M' + (cx + 8) + " " + (cy - 12) + "A14 14 0 1 0 " + (cx + 12) + " " + (cy + 8) + "A11 11 0 0 1 " + (cx + 8) + " " + (cy - 12) + 'z" fill="#e9eeff"/>';
}
function iconMarkup(kind, isDay) {
  const lift = '<g transform="translate(0 -6)">';
  switch (kind) {
    case "clear": return isDay ? sunSvg(32, 32, 12, true) : moonSvg(30, 32);
    case "partly":
      return (isDay ? sunSvg(24, 24, 9, true) : moonSvg(22, 24)) + '<g class="drift">' + CLOUD + "</g>";
    case "cloud": return '<g class="drift"><path d="M14 38h22a9 9 0 0 0 1-17.9A12 12 0 0 0 14 23a7.5 7.5 0 0 0 0 15z" fill="#aab6c6"/></g><g class="drift">' + CLOUD + "</g>";
    case "fog":
      return lift + CLOUD_DARK + '</g><g stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".9"><line x1="14" y1="48" x2="46" y2="48"/><line x1="20" y1="55" x2="54" y2="55"/></g>';
    case "drizzle":
      return lift + CLOUD_DARK + '</g><g stroke="#7fc8ff" stroke-width="2.4" stroke-linecap="round"><line class="drop" x1="24" y1="48" x2="22" y2="52"/><line class="drop" x1="33" y1="48" x2="31" y2="52"/><line class="drop" x1="42" y1="48" x2="40" y2="52"/></g>';
    case "rain":
      return lift + CLOUD_DARK + '</g><g stroke="#4fb3ff" stroke-width="3" stroke-linecap="round"><line class="drop" x1="24" y1="48" x2="20" y2="56"/><line class="drop" x1="34" y1="48" x2="30" y2="56"/><line class="drop" x1="44" y1="48" x2="40" y2="56"/></g>';
    case "snow":
      return lift + CLOUD + '</g><g fill="#fff"><circle class="flake" cx="23" cy="50" r="2.6"/><circle class="flake" cx="33" cy="52" r="2.6"/><circle class="flake" cx="43" cy="50" r="2.6"/></g>';
    case "storm":
      return lift + '<path d="M20 48h26a10 10 0 0 0 1-19.9A14 14 0 0 0 20 31a8.5 8.5 0 0 0 0 17z" fill="#8c99ad"/></g><polygon class="bolt" points="34,36 26,50 32,50 29,60 40,45 34,45" fill="#ffd23c"/>';
    default: return CLOUD;
  }
}
function makeIcon(kind, isDay, cls) {
  const s = svgEl("svg", { viewBox: "0 0 64 64", role: "img", "aria-hidden": "true" });
  if (cls) s.setAttribute("class", cls);
  s.innerHTML = iconMarkup(kind, isDay); 
  return s;
}


class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.kind = "clear";
    this.day = false;
    this.t = 0;
    this.last = 0;
    this.flash = 0;
    this.stars = []; this.clouds = []; this.drops = [];
    this.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.tick = this.tick.bind(this);
    window.addEventListener("resize", () => { this.resize(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { this.last = 0; requestAnimationFrame(this.tick); } });
    this.resize();
    requestAnimationFrame(this.tick);
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = this.w * dpr; this.canvas.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.seed();
    if (this.reduce) this.draw(0);
  }
  setScene(kind, isDay) {
    this.kind = kind; this.day = isDay;
    this.seed();
    if (this.reduce) this.draw(0);
  }
  seed() {
    const k = this.kind, w = this.w, h = this.h;
    const cloudCount = { clear: 1, partly: 5, cloud: 9, fog: 7, drizzle: 8, rain: 9, snow: 7, storm: 11 }[k] || 4;
    const dropCount = { drizzle: 90, rain: 230, storm: 340, snow: 170 }[k] || 0;
    this.stars = [];
    if (!this.day) for (let i = 0; i < 150; i++) this.stars.push({ x: Math.random() * w, y: Math.random() * h * 0.7, r: Math.random() * 1.4 + 0.3, p: Math.random() * 6.28 });
    this.clouds = [];
    for (let i = 0; i < cloudCount; i++) this.clouds.push({ x: Math.random() * w, y: Math.random() * h * 0.5, r: 60 + Math.random() * 90, v: 4 + Math.random() * 10, a: 0.25 + Math.random() * 0.3 });
    this.drops = [];
    for (let i = 0; i < dropCount; i++) this.drops.push({ x: Math.random() * w, y: Math.random() * h, l: 10 + Math.random() * 14, v: 1 + Math.random() * 0.8, s: Math.random() * 6.28, z: Math.random() * 1.6 + 0.8 });
  }
  cloudColor() {
    const d = this.day;
    return {
      clear: d ? "255,255,255" : "120,140,190", partly: d ? "255,255,255" : "130,150,200", cloud: d ? "225,232,240" : "95,110,140",
      fog: d ? "235,240,245" : "130,145,165", drizzle: d ? "170,185,200" : "80,95,120", rain: d ? "130,145,165" : "60,75,100",
      snow: d ? "240,246,252" : "150,165,190", storm: d ? "70,80,100" : "35,42,60"
    }[this.kind];
  }
  tick(now) {
    if (document.hidden || this.reduce) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.05) : 0.016;
    this.last = now;
    this.draw(dt);
    requestAnimationFrame(this.tick);
  }
  draw(dt) {
    const c = this.ctx, w = this.w, h = this.h, k = this.kind;
    this.t += dt;
    c.clearRect(0, 0, w, h);

    
    if (k === "clear" || k === "partly") {
      const x = w * (this.ox == null ? 0.8 : this.ox), y = h * (this.oy == null ? 0.17 : this.oy);
      const g = c.createRadialGradient(x, y, 0, x, y, 260);
      if (this.day) { g.addColorStop(0, "rgba(255,236,160,0.95)"); g.addColorStop(0.12, "rgba(255,214,110,0.5)"); g.addColorStop(1, "rgba(255,214,110,0)"); }
      else { g.addColorStop(0, "rgba(235,240,255,0.55)"); g.addColorStop(0.2, "rgba(190,205,255,0.18)"); g.addColorStop(1, "rgba(190,205,255,0)"); }
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.beginPath(); c.arc(x, y, this.day ? 38 : 30, 0, 6.283);
      c.fillStyle = this.day ? "#fff6c9" : "#f1f4ff"; c.fill();
    }
    
    for (const s of this.stars) {
      const a = 0.35 + 0.65 * Math.abs(Math.sin(this.t * 0.9 + s.p));
      c.fillStyle = "rgba(255,255,255," + a.toFixed(2) + ")";
      c.beginPath(); c.arc(s.x, s.y, s.r, 0, 6.283); c.fill();
    }
    
    const rgb = this.cloudColor();
    for (const cl of this.clouds) {
      cl.x += cl.v * dt * (k === "storm" ? 2.2 : 1);
      if (cl.x - cl.r * 2 > w) cl.x = -cl.r * 2;
      const parts = [[0, 0, 1], [cl.r * 0.7, cl.r * 0.1, 0.8], [-cl.r * 0.7, cl.r * 0.12, 0.75], [cl.r * 0.3, -cl.r * 0.25, 0.7]];
      for (const p of parts) {
        const rr = cl.r * p[2];
        const g = c.createRadialGradient(cl.x + p[0], cl.y + p[1], 0, cl.x + p[0], cl.y + p[1], rr);
        g.addColorStop(0, "rgba(" + rgb + "," + cl.a + ")");
        g.addColorStop(1, "rgba(" + rgb + ",0)");
        c.fillStyle = g;
        c.fillRect(cl.x + p[0] - rr, cl.y + p[1] - rr, rr * 2, rr * 2);
      }
    }
    
    if (k === "fog") {
      for (let i = 0; i < 5; i++) {
        const y = h * (0.35 + i * 0.12) + Math.sin(this.t * 0.2 + i) * 18;
        const g = c.createLinearGradient(0, y - 60, 0, y + 60);
        g.addColorStop(0, "rgba(230,236,242,0)"); g.addColorStop(0.5, "rgba(230,236,242,0.16)"); g.addColorStop(1, "rgba(230,236,242,0)");
        c.fillStyle = g; c.fillRect(0, y - 60, w, 120);
      }
    }
    
    if (k === "snow") {
      c.fillStyle = "rgba(255,255,255,0.9)";
      for (const d of this.drops) {
        d.y += 38 * d.v * dt; d.x += Math.sin(this.t + d.s) * 14 * dt;
        if (d.y > h) { d.y = -6; d.x = Math.random() * w; }
        c.beginPath(); c.arc(d.x, d.y, d.z * 1.5, 0, 6.283); c.fill();
      }
    } else if (this.drops.length) {
      const fast = k === "storm" ? 1.5 : 1;
      c.lineWidth = k === "drizzle" ? 1 : 1.5;
      c.strokeStyle = this.day ? "rgba(210,230,255,0.55)" : "rgba(170,205,255,0.5)";
      c.beginPath();
      for (const d of this.drops) {
        d.y += 620 * d.v * fast * dt; d.x -= 90 * fast * dt;
        if (d.y > h) { d.y = -20; d.x = Math.random() * (w + 120); }
        if (d.x < -20) d.x = w + 20;
        c.moveTo(d.x, d.y); c.lineTo(d.x + 3 * fast, d.y - d.l * d.z * 0.8);
      }
      c.stroke();
    }
    
    if (k === "storm") {
      if (this.flash <= 0 && Math.random() < 0.004) this.flash = 1;
      if (this.flash > 0) {
        c.fillStyle = "rgba(220,230,255," + (this.flash * 0.35).toFixed(3) + ")";
        c.fillRect(0, 0, w, h);
        this.flash -= dt * 3.2;
      }
    }
  }
}



const SEASONS = {
  winter:   { name: "Winter",   hues: [192, 248, 285], acc: 188 },
  spring:   { name: "Spring",   hues: [135, 320, 190], acc: 140 },
  summer:   { name: "Summer",   hues: [172, 42, 335],  acc: 48 },
  autumn:   { name: "Autumn",   hues: [24, 350, 44],   acc: 30 },
  tropical: { name: "Tropical", hues: [165, 120, 195], acc: 160 }
};
function seasonFor(lat, month) {            
  if (Math.abs(lat) < 12) return "tropical";
  const m = lat < 0 ? (month + 6) % 12 : month; 
  if (m === 11 || m <= 1) return "winter";
  if (m <= 4) return "spring";
  if (m <= 7) return "summer";
  return "autumn";
}
const DAY_MS = 86400000;
function phaseFor(now, rise, set) {
  const m = 45 * 60000, n = +now, r = +rise, s = +set; 
  if (n < r - m) return "night";
  if (n < r + m) return "dawn";
  if (n < s - m) return "day";
  if (n < s + m) return "dusk";
  return "night";
}
function applyAurora(d, p, info) {
  const now = parseLocal(d.current.time), rise = parseLocal(d.daily.sunrise[0]), set = parseLocal(d.daily.sunset[0]);
  const phase = phaseFor(now, rise, set);
  const seasonKey = seasonFor(p.lat, now.getMonth());
  const S = SEASONS[seasonKey];
  const P = { night: [0, 95, 52, 0.34, 4], dawn: [40, 90, 62, 0.46, 11], day: [-6, 78, 60, 0.50, 20], dusk: [-32, 92, 56, 0.48, 9] }[phase];
  const mute = { clear: 1, partly: 0.92, cloud: 0.7, fog: 0.45, drizzle: 0.65, rain: 0.6, snow: 0.55, storm: 0.45 }[info.kind] || 0.8;
  const sat = Math.round(P[1] * mute);
  const hsl = (h, s, l, a) => "hsla(" + (((h % 360) + 360) % 360) + "," + s + "%," + l + "%," + a + ")";
  const root = document.documentElement.style;
  const blobs = S.hues.map((h, i) => hsl(h + P[0] * (i === 0 ? 0.4 : 1), sat, P[2], P[3]));
  root.setProperty("--a1", blobs[0]); root.setProperty("--a2", blobs[1]); root.setProperty("--a3", blobs[2]);
  root.setProperty("--base", hsl(S.hues[1], Math.round(55 * mute), P[4], 1));
  root.setProperty("--acc", hsl(S.acc + P[0] * 0.5, 100, phase === "day" ? 68 : 60, 1));
  root.setProperty("--acc2", hsl(S.hues[2] + P[0] * 0.5, 80, 58, 1));
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute("content", hsl(S.hues[1], 50, P[4], 1));
  document.documentElement.dataset.phase = phase;
  document.documentElement.dataset.season = seasonKey;

  let f;
  if (now >= rise && now <= set) f = (now - rise) / (set - rise);
  else {
    const nightLen = DAY_MS - (set - rise);
    const since = now > set ? now - set : now + DAY_MS - set;
    f = Math.min(Math.max(since / nightLen, 0), 1);
  }
  sky.ox = 0.1 + 0.8 * f;
  sky.oy = 0.5 - 0.38 * Math.sin(Math.PI * f);
  return { season: S.name, phase: { night: "Night", dawn: "Dawn", day: "Daytime", dusk: "Dusk" }[phase] };
}

function setStatus(type, message, retry) {
  const s = $("status");
  clear(s);
  s.dataset.type = type;
  if (!message) return;
  s.appendChild(el("span", "", message));
  if (retry) {
    const b = el("button", "retry", "Try again");
    b.type = "button";
    b.addEventListener("click", retry);
    s.appendChild(b);
  }
}
function setBusy(busy) {
  state.busy = busy;
  $("go").disabled = busy;
  $("locate").disabled = busy;
  $("go").textContent = busy ? "Loading..." : "Search";
  $("results").classList.toggle("is-loading", busy);
  document.body.setAttribute("aria-busy", String(busy));
}
function flagInvalid(on) { $("city").setAttribute("aria-invalid", on ? "true" : "false"); }

function parseLocal(str) { return new Date(str); }
function fmtTime(str) { return parseLocal(str).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); }

function render() {
  const d = state.data, p = state.place;
  if (!d) return;
  const cur = d.current;
  const info = describe(cur.weather_code);
  const isDay = cur.is_day === 1;

  document.body.dataset.sky = info.kind;
  document.body.dataset.tod = isDay ? "day" : "night";
  sky.setScene(info.kind, isDay);
  const mood = applyAurora(d, p, info);

  $("welcome").hidden = true;
  $("results").hidden = false;
  document.title = tempStr(cur.temperature_2m) + " " + p.name + " - AeroCast";

  renderHero(d, p, info, isDay, mood);
  renderStats(d);
  renderChart(d);
  renderSun(d);
  renderForecast(d);
}

function renderHero(d, p, info, isDay, mood) {
  const hero = $("hero");
  clear(hero);
  const iconBox = el("div", "hero-icon");
  iconBox.appendChild(makeIcon(info.kind, isDay));

  const body = el("div", "hero-body");
  const place = el("div", "hero-place", p.name);
  const sub = [p.region, p.country].filter(Boolean).join(", ");
  if (sub) place.appendChild(el("small", "", sub));
  const when = parseLocal(d.current.time);
  const time = el("div", "hero-time",
    when.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) + " \u00B7 local time " +
    when.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }));
  const t = el("div", "hero-temp", "0\u00B0");
  const label = el("div", "hero-label", info.label);
  const range = el("div", "hero-range", "High " + tempStr(d.daily.temperature_2m_max[0]) + "  \u00B7  Low " + tempStr(d.daily.temperature_2m_min[0]));
  const moodRow = el("div", "moodrow");
  moodRow.append(el("span", "mood", mood.season), el("span", "mood", mood.phase));
  body.append(place, time, moodRow, t, label, range);
  hero.append(iconBox, body);
  countUp(t, temp(d.current.temperature_2m));
}

function countUp(node, target) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { node.textContent = target + "\u00B0"; return; }
  const start = performance.now(), dur = 800;
  function step(now) {
    const k = Math.min((now - start) / dur, 1);
    const eased = 1 - Math.pow(1 - k, 3);
    node.textContent = Math.round(target * eased) + "\u00B0";
    if (k < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function stat(key, value, note, extra) {
  const box = el("div", "stat");
  box.appendChild(el("div", "k", key));
  const v = el("div", "v");
  if (extra) v.appendChild(extra);
  v.appendChild(el("span", "", value));
  box.appendChild(v);
  if (note) box.appendChild(el("div", "n", note));
  return box;
}
function humidityNote(h) { return h < 30 ? "Dry air" : h < 60 ? "Comfortable" : h < 80 ? "Humid" : "Very humid"; }
function uvNote(u) { return u < 3 ? "Low" : u < 6 ? "Moderate" : u < 8 ? "High" : u < 11 ? "Very high" : "Extreme"; }

function compassSvg(deg) {
  const s = svgEl("svg", { viewBox: "0 0 40 40", class: "compass", "aria-hidden": "true" });
  s.appendChild(svgEl("circle", { cx: 20, cy: 20, r: 17, fill: "none", stroke: "rgba(255,255,255,.4)", "stroke-width": 1.5 }));
  s.appendChild(svgEl("text", { x: 20, y: 9, "text-anchor": "middle", "font-size": 7, fill: "#fff" })).textContent = "N";
  const needle = svgEl("g", { class: "needle" });
  needle.appendChild(svgEl("polygon", { points: "20,10 25,24 20,21 15,24", fill: "#ffc93c" }));
  needle.style.transform = "rotate(0deg)";
  s.appendChild(needle);
  requestAnimationFrame(() => requestAnimationFrame(() => { needle.style.transform = "rotate(" + ((deg + 180) % 360) + "deg)"; }));
  return s;
}

function renderStats(d) {
  const c = d.current, box = $("stats");
  clear(box);
  box.append(
    stat("Feels like", tempStr(c.apparent_temperature), Math.abs(c.apparent_temperature - c.temperature_2m) < 1.5 ? "Close to actual" : (c.apparent_temperature < c.temperature_2m ? "Cooler than actual" : "Warmer than actual")),
    stat("Humidity", Math.round(c.relative_humidity_2m) + "%", humidityNote(c.relative_humidity_2m)),
    stat("Wind", windStr(c.wind_speed_10m).replace(" ", "\u00A0"), "From " + compassName(c.wind_direction_10m), compassSvg(c.wind_direction_10m)),
    stat("Pressure", Math.round(c.pressure_msl) + " hPa", c.pressure_msl < 1009 ? "Low pressure" : c.pressure_msl > 1022 ? "High pressure" : "Normal"),
    stat("UV index", String(Math.round(d.daily.uv_index_max[0])), uvNote(d.daily.uv_index_max[0]) + " today"),
    stat("Rain chance", Math.round(d.daily.precipitation_probability_max[0] || 0) + "%", "Today's maximum")
  );
}

function renderChart(d) {
  const host = $("chart");
  clear(host);
  const H = d.hourly;
  let start = H.time.findIndex((t) => t >= d.current.time.slice(0, 13));
  if (start < 0) start = 0;
  const idx = [];
  for (let i = start; i < Math.min(start + CONFIG.HOURS_SHOWN, H.time.length); i++) idx.push(i);
  const temps = idx.map((i) => H.temperature_2m[i]);
  const W = 720, Ht = 230, padL = 14, padR = 14, top = 26, bottom = 78;
  const min = Math.min(...temps), max = Math.max(...temps);
  const span = Math.max(max - min, 2);
  const x = (n) => padL + (n / (idx.length - 1)) * (W - padL - padR);
  const y = (v) => top + (1 - (v - min) / span) * (Ht - top - bottom);

  const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + Ht, role: "img", "aria-label": "Hourly temperature for the next 24 hours" });
  const defs = svgEl("defs", {});
  const grad = svgEl("linearGradient", { id: "areaGrad", x1: 0, y1: 0, x2: 0, y2: 1 });
  grad.append(svgEl("stop", { offset: "0%", "stop-color": "#ffc93c", "stop-opacity": 0.55 }), svgEl("stop", { offset: "100%", "stop-color": "#ffc93c", "stop-opacity": 0 }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  let line = "";
  temps.forEach((v, n) => { line += (n ? "L" : "M") + x(n).toFixed(1) + " " + y(v).toFixed(1); });
  svg.appendChild(svgEl("path", { d: line + "L" + x(temps.length - 1) + " " + (Ht - bottom) + "L" + x(0) + " " + (Ht - bottom) + "z", fill: "url(#areaGrad)" }));
  const stroke = svgEl("path", { d: line, fill: "none", stroke: "#ffc93c", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round" });
  svg.appendChild(stroke);

  idx.forEach((i, n) => {
    const prob = H.precipitation_probability[i] || 0;
    const bh = (prob / 100) * 38;
    svg.appendChild(svgEl("rect", { x: x(n) - 6, y: Ht - 34 - bh, width: 12, height: Math.max(bh, 1), rx: 3, fill: "#6ec6ff", opacity: 0.8 }));
    if (n % 3 === 0) {
      const lab = svgEl("text", { x: x(n), y: Ht - 8, "text-anchor": "middle" });
      lab.textContent = n === 0 ? "Now" : parseLocal(H.time[i]).toLocaleTimeString(undefined, { hour: "numeric" });
      svg.appendChild(lab);
      const tl = svgEl("text", { x: x(n), y: y(temps[n]) - 10, "text-anchor": "middle" });
      tl.textContent = tempStr(temps[n]);
      svg.appendChild(tl);
    }
  });

  const guide = svgEl("line", { y1: top - 8, y2: Ht - 34, stroke: "#fff", "stroke-width": 1.5, opacity: 0 });
  const dot = svgEl("circle", { r: 6, fill: "#fff", stroke: "#ffc93c", "stroke-width": 3, opacity: 0 });
  svg.append(guide, dot);
  host.appendChild(svg);

  const readout = $("scrub");
  const idleText = "Move over the chart to scrub through the day";
  readout.textContent = idleText;
  function scrubTo(clientX) {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    let n = Math.round(((px - padL) / (W - padL - padR)) * (idx.length - 1));
    n = Math.max(0, Math.min(idx.length - 1, n));
    const i = idx[n];
    guide.setAttribute("x1", x(n)); guide.setAttribute("x2", x(n)); guide.setAttribute("opacity", 0.7);
    dot.setAttribute("cx", x(n)); dot.setAttribute("cy", y(temps[n])); dot.setAttribute("opacity", 1);
    readout.textContent = parseLocal(H.time[i]).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) + "  \u00B7  " +
      tempStr(temps[n]) + "  \u00B7  " + describe(H.weather_code[i]).label + "  \u00B7  " + Math.round(H.precipitation_probability[i] || 0) + "% rain";
  }
  svg.addEventListener("pointermove", (e) => scrubTo(e.clientX));
  svg.addEventListener("pointerdown", (e) => scrubTo(e.clientX));
  svg.addEventListener("pointerleave", () => { guide.setAttribute("opacity", 0); dot.setAttribute("opacity", 0); readout.textContent = idleText; });

  try {
    const len = stroke.getTotalLength();
    stroke.style.strokeDasharray = len; stroke.style.strokeDashoffset = len;
    stroke.getBoundingClientRect();
    stroke.style.transition = "stroke-dashoffset 1.2s ease";
    stroke.style.strokeDashoffset = 0;
  } catch (e) {}
}

function renderSun(d) {
  const host = $("sun");
  clear(host);
  const rise = parseLocal(d.daily.sunrise[0]), set = parseLocal(d.daily.sunset[0]), now = parseLocal(d.current.time);
  const f = (now - rise) / (set - rise);
  const cx = 150, cy = 130, R = 120;
  const svg = svgEl("svg", { viewBox: "-30 0 360 168", role: "img", "aria-label": "Position of the sun today" });
  svg.appendChild(svgEl("line", { x1: -10, y1: cy, x2: 310, y2: cy, stroke: "rgba(255,255,255,.45)", "stroke-width": 1.5 }));
  svg.appendChild(svgEl("path", { d: "M" + (cx - R) + " " + cy + "A" + R + " " + R + " 0 0 1 " + (cx + R) + " " + cy, fill: "none", stroke: "rgba(255,255,255,.5)", "stroke-width": 2, "stroke-dasharray": "5 6" }));
  const frac = Math.max(0, Math.min(1, f));
  if (frac > 0) {
    const ex = cx - R * Math.cos(Math.PI * frac), ey = cy - R * Math.sin(Math.PI * frac);
    svg.appendChild(svgEl("path", { d: "M" + (cx - R) + " " + cy + "A" + R + " " + R + " 0 0 1 " + ex.toFixed(1) + " " + ey.toFixed(1), fill: "none", stroke: "#ffc93c", "stroke-width": 3, "stroke-linecap": "round" }));
  }
  const up = f >= 0 && f <= 1;
  const px = cx - R * Math.cos(Math.PI * frac), py = up ? cy - R * Math.sin(Math.PI * frac) : cy;
  svg.appendChild(svgEl("circle", { cx: px.toFixed(1), cy: py.toFixed(1), r: 18, fill: up ? "rgba(255,201,60,.28)" : "rgba(200,215,255,.2)" }));
  svg.appendChild(svgEl("circle", { cx: px.toFixed(1), cy: py.toFixed(1), r: 9, fill: up ? "#ffc93c" : "#dfe7ff" }));
  const l1 = svgEl("text", { x: cx - R, y: cy + 20, "text-anchor": "middle" }); l1.textContent = "Sunrise " + fmtTime(d.daily.sunrise[0]);
  const l2 = svgEl("text", { x: cx + R, y: cy + 20, "text-anchor": "middle" }); l2.textContent = "Sunset " + fmtTime(d.daily.sunset[0]);
  svg.append(l1, l2);
  host.appendChild(svg);

  const mins = Math.round((set - rise) / 60000);
  const dayLen = Math.floor(mins / 60) + " h " + (mins % 60) + " min of daylight";
  let note;
  if (up) { const left = Math.round((set - now) / 60000); note = dayLen + " \u00B7 sets in " + Math.floor(left / 60) + " h " + (left % 60) + " min"; }
  else if (f < 0) { const w = Math.round((rise - now) / 60000); note = "Sun rises in " + Math.floor(w / 60) + " h " + (w % 60) + " min \u00B7 " + dayLen; }
  else note = "The sun has set \u00B7 " + dayLen;
  $("sunNote").textContent = note;
}

function renderForecast(d) {
  const host = $("forecast");
  clear(host);
  const D = d.daily;
  const lo = Math.min(...D.temperature_2m_min), hi = Math.max(...D.temperature_2m_max);
  const span = Math.max(hi - lo, 1);
  D.time.forEach((day, i) => {
    const date = new Date(day + "T00:00");
    const info = describe(D.weather_code[i]);
    const card = el("article", "day");
    card.appendChild(el("div", "dn", i === 0 ? "Today" : date.toLocaleDateString(undefined, { weekday: "short" })));
    card.appendChild(el("div", "dd", date.toLocaleDateString(undefined, { day: "numeric", month: "short" })));
    card.appendChild(makeIcon(info.kind, true, "wx"));
    card.appendChild(el("div", "dl", info.label));
    const hl = el("div", "hl", tempStr(D.temperature_2m_max[i]));
    hl.appendChild(el("span", "lo", tempStr(D.temperature_2m_min[i])));
    card.appendChild(hl);
    const bar = el("div", "bar");
    const fill = el("i");
    fill.style.left = ((D.temperature_2m_min[i] - lo) / span) * 100 + "%";
    fill.style.right = (100 - ((D.temperature_2m_max[i] - lo) / span) * 100) + "%";
    bar.appendChild(fill);
    card.appendChild(bar);
    card.appendChild(el("div", "rain", Math.round(D.precipitation_probability_max[i] || 0) + "% rain"));
    host.appendChild(card);
  });
}

async function run(message, task, retry) {
  const id = ++reqId;
  if (controller) controller.abort();
  controller = new AbortController();
  setBusy(true);
  setStatus("loading", message);
  try {
    const out = await task(controller.signal);
    if (id !== reqId) return;
    state.place = out.place; state.data = out.data;
    render();
    persistPlace(out.place);
    const when = new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    setStatus("success", "Live conditions for " + out.place.name + " \u00B7 fetched at " + when);
  } catch (err) {
    if (err.name === "AbortError" || id !== reqId) return;
    if (err instanceof AppError) {
      setStatus("error", err.message, err.kind === "notfound" ? null : retry);
    } else {
      setStatus("error", "Something unexpected went wrong. Please try again.", retry);
    }
  } finally {
    if (id === reqId) setBusy(false);
  }
}

function loadPlace(place) {
  $("city").value = place.name;
  closeSuggest();
  run("Reading the sky over " + place.name + "...", async (signal) => {
    const data = await getWeather(place.lat, place.lon, signal);
    return { place, data };
  }, () => loadPlace(place));
}

function searchByName(name) {
  closeSuggest();
  run("Searching for " + name + "...", async (signal) => {
    const place = await findCity(name, signal);
    const data = await getWeather(place.lat, place.lon, signal);
    return { place, data };
  }, () => searchByName(name));
}

function locateMe() {
  if (!navigator.geolocation) { setStatus("error", "Your browser does not support location. Search for a city instead."); return; }
  setStatus("loading", "Waiting for your location...");
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      let place = { name: "My location", country: "", region: "", lat, lon, custom: true };

      try {
        const params = new URLSearchParams({ lat: String(lat), lon: String(lon), format: "jsonv2", zoom: "10" });
        const res = await fetch(CONFIG.REVERSE_URL + "?" + params.toString(), {
          headers: { "Accept-Language": navigator.language || "en" }
        });
        if (!res.ok) throw new Error("Reverse geocoding failed");
        const data = await res.json();
        const address = data.address || {};
        const name = address.city || address.town || address.village || address.municipality || address.county || "My location";
        const region = address.state || address.region || address.province || "";
        const country = address.country || "";
        place = { name, country, region, lat, lon, custom: true };
      } catch (_) {}

      loadPlace(place);
    },
    (err) => setStatus("error", err.code === 1 ? "Location permission was denied. Search for a city instead." : "Could not find your location. Search for a city instead."),
    { timeout: 10000, maximumAge: 300000 }
  );
}

function persistPlace(place) {
  if (place.custom) return;
  store(CONFIG.KEYS.last, place);
  let recent = recall(CONFIG.KEYS.recent, []).filter((p) => !(p.name === place.name && p.country === place.country));
  recent.unshift(place);
  store(CONFIG.KEYS.recent, recent.slice(0, 5));
  renderRecent();
}
function chip(place, onClick) {
  const b = el("button", "chip", place.name);
  b.type = "button";
  b.title = [place.region, place.country].filter(Boolean).join(", ");
  b.addEventListener("click", () => onClick(place));
  return b;
}
function renderRecent() {
  const box = $("recent");
  clear(box);
  const recent = recall(CONFIG.KEYS.recent, []);
  if (recent.length) box.appendChild(el("span", "chip-label sr-only", "Recent cities"));
  recent.forEach((p) => box.appendChild(chip(p, loadPlace)));
}

let suggestions = [];
let activeIndex = -1;
let suggestCtl = null;

function closeSuggest() {
  const ul = $("suggest");
  ul.hidden = true; clear(ul);
  suggestions = []; activeIndex = -1;
  $("city").setAttribute("aria-expanded", "false");
  $("city").removeAttribute("aria-activedescendant");
}
function showSuggest(list, emptyNote) {
  const ul = $("suggest");
  clear(ul);
  suggestions = list; activeIndex = -1;
  if (!list.length) {
    ul.appendChild(el("li", "note", emptyNote));
  } else {
    list.forEach((p, i) => {
      const li = el("li");
      li.id = "sg" + i; li.setAttribute("role", "option");
      li.appendChild(el("strong", "", p.name));
      li.appendChild(el("span", "sub", [p.region, p.country].filter(Boolean).join(", ")));
      li.addEventListener("mousedown", (e) => { e.preventDefault(); loadPlace(p); });
      ul.appendChild(li);
    });
  }
  ul.hidden = false;
  $("city").setAttribute("aria-expanded", "true");
}
function highlight(i) {
  const items = $("suggest").querySelectorAll("[role=option]");
  items.forEach((li, n) => li.setAttribute("aria-selected", n === i ? "true" : "false"));
  activeIndex = i;
  if (items[i]) $("city").setAttribute("aria-activedescendant", items[i].id);
}

const fetchSuggestions = debounce(async function (raw) {
  const v = validateCity(raw);
  if (!v.ok) { closeSuggest(); return; }
  if (suggestCtl) suggestCtl.abort();
  suggestCtl = new AbortController();
  try {
    const list = await searchCities(v.name, CONFIG.SUGGESTIONS, suggestCtl.signal);
    if ($("city").value.split(",")[0].trim() !== v.name) return;
    showSuggest(list, "No matching city. Check the spelling.");
  } catch (err) {
    if (err.name !== "AbortError") closeSuggest();
  }
}, CONFIG.DEBOUNCE_MS);

const sky = new Sky($("sky"));

$("form").addEventListener("submit", function (e) {
  e.preventDefault();
  if (state.busy) return;
  if (activeIndex >= 0 && suggestions[activeIndex]) { loadPlace(suggestions[activeIndex]); return; }
  const v = validateCity($("city").value);
  if (!v.ok) { flagInvalid(true); setStatus("error", v.message); $("city").focus(); return; }
  flagInvalid(false);
  searchByName(v.name);
});

$("city").addEventListener("input", function () {
  flagInvalid(false);
  const raw = this.value;
  if (!raw.trim()) { closeSuggest(); if (!state.busy) setStatus("info", ""); return; }
  fetchSuggestions(raw);
});
$("city").addEventListener("keydown", function (e) {
  const open = !$("suggest").hidden && suggestions.length;
  if (e.key === "ArrowDown" && open) { e.preventDefault(); highlight((activeIndex + 1) % suggestions.length); }
  else if (e.key === "ArrowUp" && open) { e.preventDefault(); highlight((activeIndex - 1 + suggestions.length) % suggestions.length); }
  else if (e.key === "Escape") closeSuggest();
});
$("city").addEventListener("blur", () => setTimeout(closeSuggest, 120));

$("locate").addEventListener("click", locateMe);

function setUnits(u) {
  state.units = u;
  store(CONFIG.KEYS.units, u);
  $("unitC").classList.toggle("is-on", u === "c"); $("unitC").setAttribute("aria-pressed", String(u === "c"));
  $("unitF").classList.toggle("is-on", u === "f"); $("unitF").setAttribute("aria-pressed", String(u === "f"));
  if (state.data) render();
}
$("unitC").addEventListener("click", () => setUnits("c"));
$("unitF").addEventListener("click", () => setUnits("f"));

window.addEventListener("offline", () => setStatus("error", "You are offline. Reconnect to the internet to see live weather."));
window.addEventListener("online", () => { if (state.place) setStatus("info", "Back online. Search again to refresh."); });

CONFIG.QUICK.forEach((p) => $("quick").appendChild(chip(p, loadPlace)));
renderRecent();
setUnits(state.units);
const last = recall(CONFIG.KEYS.last, null);
if (last && typeof last.lat === "number" && typeof last.lon === "number") loadPlace(last);
else setStatus("info", "Pick a city to begin.");
