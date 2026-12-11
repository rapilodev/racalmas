(function () {
  'use strict';

  // ==========================================
  // KONFIGURATION
  // ==========================================
  const CONFIG = {
    birdCount: 10,                 // Maximale Anzahl gleichzeitiger Vögel
    idleTimeoutMs: 60000,          // Stillstandszeit bis zum Start (60.000 ms = 60s)
    initialDelayMs: 1200,          // Verzögerung nach Stillstand bis zum ersten Vogel (ms)
    spawnIntervalMs: 3400,         // Zeitabstand zwischen weiteren Spawns (ms)
    stayDurationMinMs: 28000,      // Minimale Verweildauer auf Elementen (ms)
    stayDurationMaxMs: 65000,      // Maximale Verweildauer auf Elementen (ms)
    pixelScale: 1,                 // Skalierung der Pixel-Art-Vögel (1.5 = 24x24px)
    speedMultiplier: 1.3,          // Ruhigere Geschwindigkeit für Flug und Hüpfen
    fleeRadiusPx: 95,              // Fluchtradius bei Mausannäherung (in px)
    fleeOnKeydown: true,           // Verscheuchen bei Tastendruck
    landingSelector: '#content textarea, #content input, #content img, .event',
    minLandingWidth: 50,           // Mindestbreite eines Elements zum Landen (in px)
    zIndex: 99999,                 // Z-Index der Vögel
    backdropZIndex: 1,             // Z-Index des weichen Hintergrunds in main#content
    backdropOpacity: 0.22,         // Sehr dezente Stärke des Hintergrunds (0 bis 1)
    backdropFadeMs: 1600,          // Sanfte Überblenddauer in ms
    weatherTimezone: 'Europe/Berlin',
    waveSpeedPxPerSec: 1.5         // Sehr langsame, ruhige Wasserbewegung
  };

  // ==========================================
  // PIXEL-ART SPRITE GENERATOR (16x16 Grid)
  // ==========================================
  const COLOR_VARIANTS = {
    rot: {
      O: '#3a2224',
      B: '#e88b92',
      L: '#f4aeb4',
      C: '#fdebed',
      Y: '#f5b041'
    },
    blau: {
      O: '#222d3a',
      B: '#85b8e8',
      L: '#add1f4',
      C: '#ebf4fd',
      Y: '#f5b041'
    },
    gruen: {
      O: '#223629',
      B: '#86cfa0',
      L: '#ace3bf',
      C: '#ebf9f0',
      Y: '#f5b041'
    },
    gelb: {
      O: '#3a321e',
      B: '#edd074',
      L: '#f6e29f',
      C: '#fef9e7',
      Y: '#e67e22'
    },
    lila: {
      O: '#2e223a',
      B: '#b996e3',
      L: '#d2b9f0',
      C: '#f4eefc',
      Y: '#f5b041'
    }
  };

  const VARIANT_NAMES = Object.keys(COLOR_VARIANTS);

  const SPRITE_FRAMES = {
    idle: [
      "................",
      "......OOOO......",
      ".....OBBBBO.....",
      "....OBBBBBBO....",
      "....OBOBBBBBO...",
      "....OBBBBBBBYY..",
      ".....OCCCCBO....",
      "....OCCCCCCBO...",
      "...OBLLCCCCBO...",
      "...OBLLLCCCBO...",
      "...OBLLCCCCBO...",
      "....OCCCCCCBO...",
      ".....OOOOOO.....",
      "......Y..Y......",
      ".....YY..YY.....",
      "................"
    ],
    peck: [
      "................",
      "................",
      "................",
      "................",
      "......OOOO......",
      ".....OBBBBO.....",
      "....OBBBBBBO....",
      "...OBLLBBBBBO...",
      "...OBLLLCCCBO...",
      "....OCCCCOBBBO..",
      ".....OOOOOBOBBO.",
      "......Y..YOBBBYY",
      ".....YY..YY.OO..",
      "................",
      "................",
      "................"
    ],
    hop: [
      "......OOOO......",
      ".....OBBBBO.....",
      "....OBBBBBBO....",
      "....OBOBBBBBO...",
      "....OBBBBBBBYY..",
      ".....OCCCCBO....",
      "....OCCCCCCBO...",
      "...OBLLCCCCBO...",
      "...OBLLLCCCBO...",
      "....OCCCCCCBO...",
      ".....OOOOOO.....",
      "......Y..Y......",
      "................",
      "................",
      "................",
      "................"
    ],
    fly1: [
      "................",
      ".....OO.........",
      "....OBBO..OOOO..",
      "...OBLLBOOBBBBO.",
      "...OBLLLBBBBBBBO",
      "....OBLLBOBBBBBO",
      ".....OCCCCBBBBYY",
      "......OCCCCCCBO.",
      ".......OOOOOOO..",
      "........Y..Y....",
      "................",
      "................",
      "................",
      "................",
      "................",
      "................"
    ],
    fly2: [
      "................",
      "................",
      "..........OOOO..",
      ".........OBBBBO.",
      "........OBBBBBBO",
      ".....OO.OBOBBBBO",
      "....OBBOCCCCCCYY",
      "...OBLLBCCCCCBO.",
      "...OBLLBOOOOOO..",
      "....OOO.Y..Y....",
      "................",
      "................",
      "................",
      "................",
      "................",
      "................"
    ]
  };

  const SPRITE_URLS = {};

  function preRenderSprites() {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');

    for (const [variantName, palette] of Object.entries(COLOR_VARIANTS)) {
      SPRITE_URLS[variantName] = {};

      for (const [frameName, grid] of Object.entries(SPRITE_FRAMES)) {
        ctx.clearRect(0, 0, 16, 16);
        for (let y = 0; y < 16; y++) {
          for (let x = 0; x < 16; x++) {
            const char = grid[y][x];
            if (palette[char]) {
              ctx.fillStyle = palette[char];
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
        SPRITE_URLS[variantName][frameName] = canvas.toDataURL();
      }
    }
  }

  // ==========================================
  // LOKALE WETTER- & ZEIT-SIMULATION (BERLIN)
  // ==========================================
  function getBerlinTimeParts(date = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: CONFIG.weatherTimezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hour12: false
      }).formatToParts(date);
      const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
      return {
        year: Number(map.year),
        monthIndex: Number(map.month) - 1,
        day: Number(map.day),
        hour: Number(map.hour)
      };
    } catch (_) {
      return {
        year: date.getFullYear(),
        monthIndex: date.getMonth(),
        day: date.getDate(),
        hour: date.getHours()
      };
    }
  }

  function getTimeOfDay(hour) {
    if (hour >= 5 && hour < 10) return 'morning';
    if (hour >= 10 && hour < 17) return 'day';
    if (hour >= 17 && hour < 21) return 'evening';
    return 'night';
  }

  function getSeason(monthIndex) {
    if (monthIndex >= 2 && monthIndex <= 4) return 'spring';
    if (monthIndex >= 5 && monthIndex <= 7) return 'summer';
    if (monthIndex >= 8 && monthIndex <= 10) return 'autumn';
    return 'winter';
  }

  function simulateBerlinWeather(date = new Date()) {
    const { hour, monthIndex, day } = getBerlinTimeParts(date);
    const season = getSeason(monthIndex);
    const seed = (day * 31 + hour * 11 + monthIndex * 7) % 100;

    const condition = seed >= 72
      ? 'light_breeze'
      : seed >= 36
        ? 'soft_clouds'
        : 'calm_clear';

    return {
      source: 'simulation',
      condition,
      season,
      tod: getTimeOfDay(hour)
    };
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  function mixHex(hexA, hexB, weightB) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    const w = Math.max(0, Math.min(1, weightB));
    const r = Math.round(a.r * (1 - w) + b.r * w);
    const g = Math.round(a.g * (1 - w) + b.g * w);
    const bl = Math.round(a.b * (1 - w) + b.b * w);
    return `rgb(${r}, ${g}, ${bl})`;
  }

  function buildSoftPalette(simState) {
    const tod = simState.tod;
    const season = simState.season;
    const isDaytime = tod === 'morning' || tod === 'day';

    const baseByTod = {
      morning: {
        skyTop: '#b7dcf9',
        skyMid: '#f6e7ec',
        mtnFar: '#b8c7dc',
        mtnNear: '#9eb3cf',
        water: '#a5d4e6',
        landFar: '#cfe6c4',
        landNear: '#b7d9ab'
      },
      day: {
        skyTop: '#a8d6fa',
        skyMid: '#e6f3fd',
        mtnFar: '#b4c9e0',
        mtnNear: '#98b4d1',
        water: '#9acbe0',
        landFar: '#c8e3be',
        landNear: '#aed4a2'
      },
      evening: {
        skyTop: '#a7a8cc',
        skyMid: '#f5d6c1',
        mtnFar: '#b0a3bd',
        mtnNear: '#9688a6',
        water: '#a4bcd4',
        landFar: '#c5d1b5',
        landNear: '#adc29c'
      },
      night: {
        skyTop: '#324163',
        skyMid: '#4c5f85',
        mtnFar: '#465678',
        mtnNear: '#364461',
        water: '#436382',
        landFar: '#4e695a',
        landNear: '#42594c'
      }
    };

    const seasonTint = {
      spring: { land: '#c8ecc2', mtn: '#b6cde0', water: '#a4d8e6', weight: 0.14 },
      summer: { land: '#b2dbad', mtn: '#acc6de', water: '#96cce0', weight: 0.14 },
      autumn: { land: '#e0cfa6', mtn: '#c2b2b8', water: '#a6c4d4', weight: 0.18 },
      winter: { land: '#d8e4ed', mtn: '#c4d4e3', water: '#a8cddc', weight: 0.16 }
    };

    const p = baseByTod[tod];
    const s = seasonTint[season];
    const softLift = isDaytime ? 0.15 : 0.05;

    return {
      skyTop: mixHex(p.skyTop, '#ffffff', softLift),
      skyMid: mixHex(p.skyMid, '#ffffff', softLift * 1.2),
      mtnFar: mixHex(mixHex(p.mtnFar, s.mtn, s.weight), '#ffffff', softLift),
      mtnNear: mixHex(mixHex(p.mtnNear, s.mtn, s.weight * 0.8), '#ffffff', softLift * 0.8),
      water: mixHex(mixHex(p.water, s.water, s.weight), '#ffffff', softLift),
      landFar: mixHex(mixHex(p.landFar, s.land, s.weight), '#ffffff', softLift),
      landNear: mixHex(mixHex(p.landNear, s.land, s.weight), '#ffffff', softLift * 0.85)
    };
  }

  // ==========================================
  // WEICHER, RUHIGER HINTERGRUND IN main#content
  // ==========================================
  class SceneryBackdrop {
    constructor() {
      this.el = null;
      this.active = false;
      this.driftOffset = 0;
      this.sim = simulateBerlinWeather(new Date());
      this.palette = buildSoftPalette(this.sim);
      this.lastPaletteKey = `${this.sim.tod}-${this.sim.season}-${this.sim.condition}`;
      this.ensureElement();
      this.applyStyle();
    }

    ensureElement() {
      const container = document.querySelector('main#content');
      if (!container) return null;

      if (!this.el || !container.contains(this.el)) {
        const computedPos = window.getComputedStyle(container).position;
        if (computedPos === 'static') {
          container.style.position = 'relative';
        }

        const overlay = document.createElement('div');
        overlay.dataset.pixelBirdElement = 'true';
        overlay.setAttribute('aria-hidden', 'true');
        Object.assign(overlay.style, {
          position: 'absolute',
          inset: '0',
          pointerEvents: 'none',
          overflow: 'hidden',
          zIndex: String(CONFIG.backdropZIndex),
          opacity: '0',
          transition: `opacity ${CONFIG.backdropFadeMs}ms ease-in-out`
        });

        container.prepend(overlay);
        this.el = overlay;
      }
      return this.el;
    }

    refreshSimulationIfNeeded() {
      const nextSim = simulateBerlinWeather(new Date());
      const nextKey = `${nextSim.tod}-${nextSim.season}-${nextSim.condition}`;
      if (nextKey !== this.lastPaletteKey) {
        this.sim = nextSim;
        this.palette = buildSoftPalette(this.sim);
        this.lastPaletteKey = nextKey;
      }
    }

    applyStyle() {
      const el = this.ensureElement();
      if (!el) return;
      const p = this.palette;
      const shiftX = Math.sin(this.driftOffset * 0.08) * 18;

      el.style.backgroundImage = [
        // Sehr weiche, ruhige Wasser-Spiegelung
        `radial-gradient(ellipse 65% 7% at ${50 + shiftX * 0.12}% 70%, rgba(255, 255, 255, 0.26) 0%, rgba(255, 255, 255, 0) 78%)`,
        `linear-gradient(to bottom, rgba(255, 255, 255, 0) 63%, ${p.water} 70%, ${p.water} 76%, rgba(255, 255, 255, 0) 83%)`,
        // Sanfte Bergkuppen mit niedrigem Kontrast
        `radial-gradient(ellipse 46% 16% at ${24 + shiftX * 0.04}% 54%, ${p.mtnFar} 0%, rgba(255, 255, 255, 0) 76%)`,
        `radial-gradient(ellipse 50% 17% at ${76 - shiftX * 0.04}% 53%, ${p.mtnFar} 0%, rgba(255, 255, 255, 0) 76%)`,
        `radial-gradient(ellipse 54% 14% at ${50 + shiftX * 0.03}% 57%, ${p.mtnNear} 0%, rgba(255, 255, 255, 0) 78%)`,
        // Sanfter Himmel oben
        `linear-gradient(to bottom, ${p.skyTop} 0%, ${p.skyMid} 36%, rgba(255, 255, 255, 0) 58%)`,
        // Sanftes Land unten
        `linear-gradient(to top, ${p.landNear} 0%, ${p.landFar} 18%, rgba(255, 255, 255, 0) 34%)`
      ].join(', ');
    }

    setActive(active) {
      this.active = Boolean(active);
      const el = this.ensureElement();
      if (!el) return;
      if (this.active) {
        this.refreshSimulationIfNeeded();
        this.applyStyle();
      }
      el.style.transition = `opacity ${CONFIG.backdropFadeMs}ms ease-in-out`;
      el.style.opacity = this.active ? String(CONFIG.backdropOpacity) : '0';
    }

    update(dt) {
      if (!this.active) return;
      this.refreshSimulationIfNeeded();
      this.driftOffset += (CONFIG.waveSpeedPxPerSec * dt) / 1000;
      this.applyStyle();
    }
  }

  // ==========================================
  // HILFSFUNKTIONEN FÜR LANDEPLÄTZE
  // ==========================================
  function getValidLandingTargets() {
    const elements = Array.from(document.querySelectorAll(CONFIG.landingSelector));
    const vh = window.innerHeight;
    const vw = window.innerWidth;

    return elements.filter(el => {
      if (el.dataset.pixelBirdElement) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }

      const rect = el.getBoundingClientRect();
      const isVisibleVertically = rect.top >= 30 && rect.top <= vh - 20;
      const isVisibleHorizontally = rect.right > 20 && rect.left < vw - 20;
      const isWideEnough = rect.width >= CONFIG.minLandingWidth && rect.height >= 12;

      return isVisibleVertically && isVisibleHorizontally && isWideEnough;
    });
  }

  function randomRange(min, max) {
    return Math.random() * (max - min) + min;
  }

  // ==========================================
  // VOGEL-KLASSE
  // ==========================================
  class Sparrow {
    constructor(manager) {
      this.manager = manager;
      this.colorVariant = VARIANT_NAMES[Math.floor(Math.random() * VARIANT_NAMES.length)];
      this.size = Math.round(16 * CONFIG.pixelScale);
      this.dir = Math.random() > 0.5 ? 1 : -1;

      this.x = this.dir === 1 ? -this.size : window.innerWidth + this.size;
      this.y = randomRange(30, window.innerHeight * 0.4);

      this.vx = 0;
      this.vy = 0;
      this.state = 'FLYING_IN';
      this.targetEl = null;
      this.targetOffsetX = 0;

      this.stateTimer = 0;
      this.animTimer = 0;
      this.lifeTimer = randomRange(CONFIG.stayDurationMinMs, CONFIG.stayDurationMaxMs);

      this.createDOM();
      this.pickNewTarget();
    }

    createDOM() {
      this.el = document.createElement('div');
      this.el.dataset.pixelBirdElement = 'true';
      Object.assign(this.el.style, {
        position: 'fixed',
        left: '0px',
        top: '0px',
        width: `${this.size}px`,
        height: `${this.size}px`,
        backgroundImage: `url(${SPRITE_URLS[this.colorVariant].fly1})`,
        backgroundSize: 'contain',
        backgroundRepeat: 'no-repeat',
        imageRendering: 'pixelated',
        pointerEvents: 'none',
        zIndex: CONFIG.zIndex,
        willChange: 'transform'
      });

      this.emoteEl = document.createElement('div');
      this.emoteEl.dataset.pixelBirdElement = 'true';
      Object.assign(this.emoteEl.style, {
        position: 'absolute',
        top: `-${Math.round(7 * CONFIG.pixelScale)}px`,
        left: '50%',
        transform: 'translateX(-50%)',
        fontSize: `${Math.round(7 * CONFIG.pixelScale)}px`,
        fontFamily: 'monospace',
        fontWeight: 'bold',
        color: '#ff4d6d',
        textShadow: '1px 1px 0 #fff, -1px -1px 0 #fff',
        opacity: '0',
        transition: 'opacity 0.12s'
      });
      this.el.appendChild(this.emoteEl);

      document.body.appendChild(this.el);
    }

    showEmote(symbol, color = '#ff4d6d') {
      this.emoteEl.textContent = symbol;
      this.emoteEl.style.color = color;
      this.emoteEl.style.opacity = '1';
      clearTimeout(this.emoteTimeout);
      this.emoteTimeout = setTimeout(() => {
        if (this.emoteEl) this.emoteEl.style.opacity = '0';
      }, 800);
    }

    pickNewTarget(excludeCurrent = false) {
      let targets = getValidLandingTargets();
      if (excludeCurrent && targets.length > 1 && this.targetEl) {
        targets = targets.filter(el => el !== this.targetEl);
      }
      if (targets.length === 0) {
        this.startFlyingOut();
        return;
      }
      this.targetEl = targets[Math.floor(Math.random() * targets.length)];
      const rect = this.targetEl.getBoundingClientRect();
      const safeMargin = Math.min(16, rect.width * 0.2);
      this.targetOffsetX = randomRange(safeMargin, Math.max(safeMargin + 1, rect.width - this.size - safeMargin));
    }

    getTargetCoords() {
      if (!this.targetEl || !document.body.contains(this.targetEl)) return null;
      const rect = this.targetEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0 || rect.top < 20 || rect.top > window.innerHeight) {
        return null;
      }
      return {
        x: rect.left + this.targetOffsetX,
        y: rect.top - this.size + Math.round(2 * CONFIG.pixelScale),
        rect: rect
      };
    }

    fleeFromPoint(px, py) {
      if (this.state === 'FLYING_OUT') return;
      const cx = this.x + this.size / 2;
      const cy = this.y + this.size / 2;
      let dx = cx - px;
      let dy = cy - py;
      const dist = Math.hypot(dx, dy) || 1;
      dx /= dist;
      dy = Math.min(-0.35, dy / dist - 0.45);

      const speed = 280 * CONFIG.speedMultiplier;
      this.vx = dx * speed;
      this.vy = dy * speed;
      this.dir = this.vx >= 0 ? 1 : -1;
      this.state = 'FLYING_OUT';
      this.showEmote('!', '#e63946');
    }

    startFlyingOut(awayDir = null) {
      if (this.state === 'FLYING_OUT') return;
      this.state = 'FLYING_OUT';
      this.dir = awayDir !== null ? awayDir : (Math.random() > 0.5 ? 1 : -1);
      this.vx = this.dir * randomRange(170, 260) * CONFIG.speedMultiplier;
      this.vy = -randomRange(110, 190) * CONFIG.speedMultiplier;
    }

    update(dt) {
      this.animTimer += dt;
      this.stateTimer -= dt;
      const spd = CONFIG.speedMultiplier;

      if (this.state !== 'FLYING_IN' && this.state !== 'FLYING_OUT') {
        this.lifeTimer -= dt;
        if (this.lifeTimer <= 0) {
          this.startFlyingOut();
        }
      }

      switch (this.state) {
        case 'FLYING_IN': {
          const target = this.getTargetCoords();
          if (!target) {
            this.pickNewTarget();
            break;
          }

          const dx = target.x - this.x;
          const dy = target.y - this.y;
          const dist = Math.hypot(dx, dy);

          if (dist < 6) {
            this.x = target.x;
            this.y = target.y;
            this.state = 'IDLE';
            this.stateTimer = randomRange(1200, 3200);
          } else {
            const speed = Math.min(260 * spd, Math.max(95 * spd, dist * 2.4 * spd));
            this.vx = (dx / dist) * speed;
            this.vy = (dy / dist) * speed;
            this.x += this.vx * (dt / 1000);
            this.y += this.vy * (dt / 1000);
            this.dir = this.vx >= 0 ? 1 : -1;
          }
          this.setSprite(Math.floor(this.animTimer / (105 / spd)) % 2 === 0 ? 'fly1' : 'fly2');
          break;
        }

        case 'IDLE': {
          const target = this.getTargetCoords();
          if (!target) {
            this.state = 'FLYING_IN';
            this.pickNewTarget();
            break;
          }
          this.x = target.x;
          this.y = target.y;
          this.setSprite('idle');
          this.checkInteractions();

          if (this.stateTimer <= 0) {
            this.chooseNextGroundAction(target.rect);
          }
          break;
        }

        case 'PECKING': {
          const target = this.getTargetCoords();
          if (!target) {
            this.state = 'FLYING_IN';
            break;
          }
          this.x = target.x;
          this.y = target.y;
          this.setSprite(Math.floor(this.animTimer / 140) % 2 === 0 ? 'peck' : 'idle');

          if (this.stateTimer <= 0) {
            this.state = 'IDLE';
            this.stateTimer = randomRange(1100, 2800);
          }
          break;
        }

        case 'HOPPING': {
          const target = this.getTargetCoords();
          if (!target) {
            this.state = 'FLYING_IN';
            break;
          }

          this.targetOffsetX += this.hopSpeedX * (dt / 1000);
          this.targetOffsetX = Math.max(4, Math.min(target.rect.width - this.size - 4, this.targetOffsetX));

          this.hopVelocityY += 680 * spd * (dt / 1000);
          this.hopOffsetY += this.hopVelocityY * (dt / 1000);

          if (this.hopOffsetY >= 0) {
            this.hopOffsetY = 0;
            this.x = target.rect.left + this.targetOffsetX;
            this.y = target.y;
            this.state = 'IDLE';
            this.stateTimer = randomRange(1000, 2600);
            this.setSprite('idle');
          } else {
            this.x = target.rect.left + this.targetOffsetX;
            this.y = target.y + this.hopOffsetY;
            this.setSprite('hop');
          }
          break;
        }

        case 'INTERACTING': {
          const target = this.getTargetCoords();
          if (!target) {
            this.state = 'FLYING_IN';
            break;
          }
          const bounce = Math.abs(Math.sin(this.animTimer / 75)) * -3 * CONFIG.pixelScale;
          this.x = target.x;
          this.y = target.y + bounce;
          this.setSprite(Math.floor(this.animTimer / 95) % 2 === 0 ? 'hop' : 'idle');

          if (this.stateTimer <= 0) {
            this.state = 'IDLE';
            this.stateTimer = randomRange(1400, 3000);
          }
          break;
        }

        case 'FLYING_OUT': {
          this.x += this.vx * (dt / 1000);
          this.y += this.vy * (dt / 1000);
          this.vy -= 55 * spd * (dt / 1000);
          this.setSprite(Math.floor(this.animTimer / (85 / spd)) % 2 === 0 ? 'fly1' : 'fly2');

          if (
            this.x < -this.size * 2 ||
            this.x > window.innerWidth + this.size * 2 ||
            this.y < -this.size * 2 ||
            this.y > window.innerHeight + this.size * 2
          ) {
            this.destroy();
            return false;
          }
          break;
        }
      }

      this.render();
      return true;
    }

    chooseNextGroundAction(rect) {
      const spd = CONFIG.speedMultiplier;
      const roll = Math.random();
      if (roll < 0.48) {
        this.state = 'PECKING';
        this.stateTimer = randomRange(700, 1700);
      } else if (roll < 0.78 && rect.width > this.size * 2) {
        this.state = 'HOPPING';
        const hopDir = Math.random() > 0.5 ? 1 : -1;
        if (this.targetOffsetX < 20) this.dir = 1;
        else if (this.targetOffsetX > rect.width - this.size - 20) this.dir = -1;
        else this.dir = hopDir;

        this.hopSpeedX = this.dir * randomRange(45, 80) * spd;
        this.hopVelocityY = -randomRange(125, 180) * Math.sqrt(spd);
        this.hopOffsetY = 0;
      } else if (roll < 0.90) {
        this.dir *= -1;
        this.stateTimer = randomRange(1500, 3400);
      } else {
        this.state = 'FLYING_IN';
        this.pickNewTarget(true);
      }
    }

    checkInteractions() {
      for (const other of this.manager.birds) {
        if (other === this) continue;
        if (other.state !== 'IDLE' && other.state !== 'PECKING') continue;

        const dist = Math.hypot(this.x - other.x, this.y - other.y);
        if (dist < this.size * 2.2 && Math.random() < 0.025) {
          this.dir = other.x >= this.x ? 1 : -1;
          other.dir = this.x >= other.x ? 1 : -1;

          this.state = 'INTERACTING';
          this.stateTimer = 850;
          other.state = 'INTERACTING';
          other.stateTimer = 850;

          const emotes = ['♪', '!', '♫'];
          const chosen = emotes[Math.floor(Math.random() * emotes.length)];
          this.showEmote(chosen);
          if (Math.random() > 0.4) other.showEmote(chosen);
          break;
        }
      }
    }

    setSprite(name) {
      if (this.currentSprite !== name) {
        this.currentSprite = name;
        this.el.style.backgroundImage = `url(${SPRITE_URLS[this.colorVariant][name]})`;
      }
    }

    render() {
      this.el.style.transform = `translate3d(${Math.round(this.x)}px, ${Math.round(this.y)}px, 0) scaleX(${this.dir})`;
      this.emoteEl.style.transform = `translateX(-50%) scaleX(${this.dir})`;
    }

    destroy() {
      clearTimeout(this.emoteTimeout);
      if (this.el && this.el.parentNode) {
        this.el.parentNode.removeChild(this.el);
      }
    }
  }

  // ==========================================
  // MANAGER & BILDSCHIRMSCHONER-LOGIK
  // ==========================================
  class BirdManager {
    constructor() {
      this.birds = [];
      this.backdrop = new SceneryBackdrop();
      this.lastTime = performance.now();
      this.lastActivityTime = performance.now();
      this.screensaverActive = false;
      this.spawnTimer = CONFIG.initialDelayMs;
      this.running = false;
    }

    start() {
      if (this.running) return;
      this.running = true;
      preRenderSprites();
      this.backdrop.ensureElement();
      this.bindUserActivity();
      this.lastTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    }

    setScreensaverState(active) {
      if (this.screensaverActive === active) return;
      this.screensaverActive = active;
      //this.backdrop.setActive(active);
    }

    onUserActivity(source = 'activity', pointer = null) {
      this.lastActivityTime = performance.now();

      if (this.screensaverActive) {
        this.setScreensaverState(false);
        this.birds.forEach(bird => {
          const awayDir = pointer ? (bird.x >= pointer.x ? 1 : -1) : null;
          bird.showEmote('!', '#e63946');
          bird.startFlyingOut(awayDir);
        });
      }
    }

    bindUserActivity() {
      const onPointer = (e) => {
        const pt = { x: e.clientX, y: e.clientY };
        this.onUserActivity('pointer', pt);

        if (this.screensaverActive && CONFIG.fleeRadiusPx > 0) {
          this.birds.forEach(bird => {
            const cx = bird.x + bird.size / 2;
            const cy = bird.y + bird.size / 2;
            if (Math.hypot(cx - pt.x, cy - pt.y) <= CONFIG.fleeRadiusPx) {
              bird.fleeFromPoint(pt.x, pt.y);
            }
          });
        }
      };

      const onKey = () => {
        if (CONFIG.fleeOnKeydown) {
          this.onUserActivity('keydown');
        }
      };

      const onPassiveActivity = () => this.onUserActivity('passive');

      window.addEventListener('mousemove', onPointer, { passive: true });
      window.addEventListener('mousedown', onPointer, { passive: true });
      window.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        this.onUserActivity('touch', t ? { x: t.clientX, y: t.clientY } : null);
      }, { passive: true });
      window.addEventListener('keydown', onKey, { passive: true });
      window.addEventListener('wheel', onPassiveActivity, { passive: true });
      window.addEventListener('scroll', onPassiveActivity, { passive: true });
    }

    triggerScreensaverNow() {
      this.lastActivityTime = performance.now() - CONFIG.idleTimeoutMs - 10;
      this.setScreensaverState(true);
      this.spawnTimer = 100;
    }

    loop(now) {
      if (!this.running) return;
      const dt = Math.min(now - this.lastTime, 100);
      this.lastTime = now;

      const idleElapsed = now - this.lastActivityTime;
      if (!this.screensaverActive && idleElapsed >= CONFIG.idleTimeoutMs) {
        this.setScreensaverState(true);
        this.spawnTimer = CONFIG.initialDelayMs;
      }

      if (this.screensaverActive) {
        this.backdrop.update(dt);
      }

      if (this.screensaverActive && this.birds.length < CONFIG.birdCount) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          if (getValidLandingTargets().length > 0) {
            this.birds.push(new Sparrow(this));
          }
          this.spawnTimer = CONFIG.spawnIntervalMs + randomRange(-500, 800);
        }
      }

      this.birds = this.birds.filter(bird => bird.update(dt));

      requestAnimationFrame((t) => this.loop(t));
    }
  }

  const init = () => {
    const manager = new BirdManager();
    manager.start();
    window.PixelSparrows = {
      config: CONFIG,
      spawnNow: () => manager.birds.push(new Sparrow(manager)),
      scatterAll: () => manager.birds.forEach(b => b.startFlyingOut()),
      triggerNow: () => manager.triggerScreensaverNow(),
      getStatus: () => ({
        screensaverActive: manager.screensaverActive,
        idleSeconds: Math.floor((performance.now() - manager.lastActivityTime) / 1000),
        activeBirds: manager.birds.length,
        sceneryMood: manager.backdrop.lastPaletteKey,
        simulation: manager.backdrop.sim
      })
    };
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();