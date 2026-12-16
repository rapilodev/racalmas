(function () {
  'use strict';

  // ==========================================
  // KONFIGURATION
  // ==========================================
  const CONFIG = {
    birdCount: 10,                 // Maximale Anzahl gleichzeitiger Vögel
    flockSizeMin: 3,               // Mindestgröße eines Schwarms
    flockSizeMax: 6,               // Maximalgröße eines Schwarms
    flockStaggerMs: 260,           // Zeitversatz zwischen Vögeln im selben Schwarm
    flockCohesionRadiusPx: 68,     // Gruppierungsradius um das Schwarm-Ziel
    idleTimeoutMs: 60000,          // Stillstandszeit bis zum Start (60.000 ms = 60s)
    initialDelayMs: 1200,          // Verzögerung nach Stillstand bis zum ersten Schwarm (ms)
    spawnIntervalMs: 4200,         // Abstand zwischen neuen Schwärmen (ms)
    stayDurationMinMs: 28000,      // Minimale Verweildauer auf Elementen (ms)
    stayDurationMaxMs: 65000,      // Maximale Verweildauer auf Elementen (ms)
    pixelScale: 1,                 // Skalierung der Pixel-Art-Vögel
    speedMultiplier: 1.3,          // Geschwindigkeit für Flug und Hüpfen
    fleeRadiusPx: 95,              // Fluchtradius bei Mausannäherung (in px)
    fleeOnKeydown: true,           // Verscheuchen bei Tastendruck
    landingSelector: '#content textarea, #content input, #content img, .event',
    minLandingWidth: 50,           // Mindestbreite eines Elements zum Landen (in px)
    zIndex: 99999                  // Z-Index der Vögel
  };

  // ==========================================
  // PIXEL-ART SPRITE GENERATOR (16x16 Grid)
  // ==========================================
  const COLOR_VARIANTS = {
    rot:   { O: '#3a2224', B: '#e88b92', L: '#f4aeb4', C: '#fdebed', Y: '#f5b041' },
    blau:  { O: '#222d3a', B: '#85b8e8', L: '#add1f4', C: '#ebf4fd', Y: '#f5b041' },
    gruen: { O: '#223629', B: '#86cfa0', L: '#ace3bf', C: '#ebf9f0', Y: '#f5b041' },
    gelb:  { O: '#3a321e', B: '#edd074', L: '#f6e29f', C: '#fef9e7', Y: '#e67e22' },
    lila:  { O: '#2e223a', B: '#b996e3', L: '#d2b9f0', C: '#f4eefc', Y: '#f5b041' }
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
          const row = grid[y];
          for (let x = 0; x < 16; x++) {
            const color = palette[row[x]];
            if (color) {
              ctx.fillStyle = color;
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
        SPRITE_URLS[variantName][frameName] = canvas.toDataURL();
      }
    }
  }

  // ==========================================
  // HILFSFUNKTIONEN
  // ==========================================
  let cachedTargets = null;
  let cachedTargetsFrame = -1;

  function getValidLandingTargets(frameId = 0) {
    if (frameId === cachedTargetsFrame && cachedTargets) {
      return cachedTargets;
    }

    const elements = Array.from(document.querySelectorAll(CONFIG.landingSelector));
    const vh = window.innerHeight;
    const vw = window.innerWidth;

    cachedTargets = elements.filter(el => {
      if (el.dataset.pixelBirdElement) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }

      const rect = el.getBoundingClientRect();
      return (
        rect.top >= 30 &&
        rect.top <= vh - 20 &&
        rect.right > 20 &&
        rect.left < vw - 20 &&
        rect.width >= CONFIG.minLandingWidth &&
        rect.height >= 12
      );
    });

    cachedTargetsFrame = frameId;
    return cachedTargets;
  }

  function randomRange(min, max) {
    return Math.random() * (max - min) + min;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  // ==========================================
  // SCHWARM-GRUPPE
  // ==========================================
  class FlockGroup {
    constructor(id, dir, anchorEl, variant) {
      this.id = id;
      this.dir = dir;
      this.anchorEl = anchorEl || null;
      this.variant = variant || VARIANT_NAMES[Math.floor(Math.random() * VARIANT_NAMES.length)];
      this.phaseOffset = randomRange(0, Math.PI * 2);
      this.anchorOffsetRatio = randomRange(0.2, 0.8);
    }

    getAnchorPosition(birdSize, fallbackX, fallbackY, timeMs) {
      const waveY = Math.sin(timeMs * 0.004 + this.phaseOffset) * 14;

      if (this.anchorEl && document.body.contains(this.anchorEl)) {
        const rect = this.anchorEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && rect.top >= 15 && rect.top <= window.innerHeight) {
          return {
            x: rect.left + rect.width * this.anchorOffsetRatio,
            y: rect.top - birdSize - 24 + waveY,
            rect
          };
        }
      }

      return {
        x: fallbackX,
        y: fallbackY + waveY,
        rect: null
      };
    }
  }

  // ==========================================
  // VOGEL-KLASSE
  // ==========================================
  class Sparrow {
    constructor(manager, flock, indexInFlock = 0, totalInFlock = 1) {
      this.manager = manager;
      this.flock = flock;
      this.indexInFlock = indexInFlock;
      this.totalInFlock = totalInFlock;

      // Schwärme teilen sich überwiegend dieselbe Farbe mit leichter Variation
      this.colorVariant = Math.random() < 0.8
        ? flock.variant
        : VARIANT_NAMES[Math.floor(Math.random() * VARIANT_NAMES.length)];

      this.size = Math.round(16 * CONFIG.pixelScale);
      this.dir = flock.dir;

      // Gemeinsame Einstiegsseite + gestaffelte Formation
      const spreadIndex = indexInFlock - (totalInFlock - 1) / 2;
      const baseSpawnY = clamp(window.innerHeight * randomRange(0.14, 0.34), 35, window.innerHeight * 0.45);
      this.x = this.dir === 1
        ? -this.size - Math.abs(spreadIndex) * 26
        : window.innerWidth + this.size + Math.abs(spreadIndex) * 26;
      this.y = clamp(baseSpawnY + spreadIndex * 18, 25, window.innerHeight * 0.5);

      this.vx = 0;
      this.vy = 0;
      this.state = 'FLYING_IN';
      this.targetEl = null;
      this.targetOffsetX = 0;

      this.stateTimer = 0;
      this.animTimer = indexInFlock * 65;
      this.lifeTimer = randomRange(CONFIG.stayDurationMinMs, CONFIG.stayDurationMaxMs) + indexInFlock * 900;

      this.lastRenderedX = null;
      this.lastRenderedY = null;
      this.lastRenderedDir = null;
      this.currentSprite = null;

      this.createDOM();
      this.pickNewTarget(false, flock.anchorEl);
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
        zIndex: String(CONFIG.zIndex),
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

    pickNewTarget(excludeCurrent = false, preferredEl = null) {
      let targets = getValidLandingTargets(this.manager.frameId);
      if (excludeCurrent && targets.length > 1 && this.targetEl) {
        targets = targets.filter(el => el !== this.targetEl);
      }
      if (targets.length === 0) {
        this.startFlyingOut();
        return;
      }

      this.targetEl = (preferredEl && targets.includes(preferredEl))
        ? preferredEl
        : targets[Math.floor(Math.random() * targets.length)];

      const rect = this.targetEl.getBoundingClientRect();
      const safeMargin = Math.min(16, rect.width * 0.18);
      const centerRatio = 0.5 + ((this.indexInFlock - (this.totalInFlock - 1) / 2) * 0.14);
      const desiredOffset = rect.width * centerRatio - this.size / 2 + randomRange(-14, 14);
      const minX = safeMargin;
      const maxX = Math.max(minX + 1, rect.width - this.size - safeMargin);
      this.targetOffsetX = clamp(desiredOffset, minX, maxX);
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
        rect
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
      this.dir = awayDir !== null ? awayDir : this.flock.dir;
      this.vx = this.dir * randomRange(185, 255) * CONFIG.speedMultiplier;
      this.vy = -randomRange(115, 180) * CONFIG.speedMultiplier;
    }

    update(dt, nowMs) {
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
            this.pickNewTarget(false, this.flock.anchorEl);
            break;
          }

          // Sanfte Schwarm-Kohäsion Richtung Schwarm-Zentrum
          const anchor = this.flock.getAnchorPosition(this.size, target.x, target.y, nowMs);
          const blendToAnchor = clamp(Math.hypot(target.x - this.x, target.y - this.y) / 360, 0, 0.45);
          const goalX = target.x * (1 - blendToAnchor) + anchor.x * blendToAnchor;
          const goalY = target.y * (1 - blendToAnchor) + anchor.y * blendToAnchor;

          const dx = goalX - this.x;
          const dy = goalY - this.y;
          const dist = Math.hypot(dx, dy);

          if (Math.hypot(target.x - this.x, target.y - this.y) < 6) {
            this.x = target.x;
            this.y = target.y;
            this.state = 'IDLE';
            this.stateTimer = randomRange(1100, 2800);
          } else {
            const speed = clamp(dist * 2.4 * spd, 105 * spd, 265 * spd);
            this.vx = (dx / (dist || 1)) * speed;
            this.vy = (dy / (dist || 1)) * speed;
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
            this.pickNewTarget(false, this.flock.anchorEl);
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

          this.targetOffsetX = clamp(
            this.targetOffsetX + this.hopSpeedX * (dt / 1000),
            4,
            Math.max(4, target.rect.width - this.size - 4)
          );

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

      if (roll < 0.46) {
        this.state = 'PECKING';
        this.stateTimer = randomRange(700, 1700);
      } else if (roll < 0.72 && rect.width > this.size * 2) {
        this.state = 'HOPPING';
        if (this.targetOffsetX < 20) this.dir = 1;
        else if (this.targetOffsetX > rect.width - this.size - 20) this.dir = -1;
        else this.dir = Math.random() > 0.5 ? 1 : -1;

        this.hopSpeedX = this.dir * randomRange(45, 78) * spd;
        this.hopVelocityY = -randomRange(125, 180) * Math.sqrt(spd);
        this.hopOffsetY = 0;
      } else if (roll < 0.84) {
        this.dir *= -1;
        this.stateTimer = randomRange(1500, 3200);
      } else {
        // Mit höherer Wahrscheinlichkeit dem Schwarm-Ziel folgen statt allein wegzuziehen
        this.state = 'FLYING_IN';
        this.pickNewTarget(true, this.flock.anchorEl);
      }
    }

    checkInteractions() {
      for (const other of this.manager.birds) {
        if (other === this) continue;
        if (other.state !== 'IDLE' && other.state !== 'PECKING') continue;

        const sameFlockBonus = other.flock.id === this.flock.id ? 0.045 : 0.015;
        if (Math.hypot(this.x - other.x, this.y - other.y) < this.size * 2.4 && Math.random() < sameFlockBonus) {
          this.dir = other.x >= this.x ? 1 : -1;
          other.dir = this.x >= other.x ? 1 : -1;

          this.state = 'INTERACTING';
          this.stateTimer = 850;
          other.state = 'INTERACTING';
          other.stateTimer = 850;

          const emotes = ['♪', '!', '♫'];
          const chosen = emotes[Math.floor(Math.random() * emotes.length)];
          this.showEmote(chosen);
          if (Math.random() > 0.35) other.showEmote(chosen);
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
      const rx = Math.round(this.x);
      const ry = Math.round(this.y);
      if (rx !== this.lastRenderedX || ry !== this.lastRenderedY || this.dir !== this.lastRenderedDir) {
        this.lastRenderedX = rx;
        this.lastRenderedY = ry;
        this.lastRenderedDir = this.dir;
        this.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) scaleX(${this.dir})`;
        this.emoteEl.style.transform = `translateX(-50%) scaleX(${this.dir})`;
      }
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
      this.pendingSpawns = [];
      this.flockCounter = 0;
      this.frameId = 0;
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
      this.bindUserActivity();
      this.lastTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    }

    setScreensaverState(active) {
      if (this.screensaverActive === active) return;
      this.screensaverActive = active;
      if (!active) {
        this.pendingSpawns = [];
      }
    }

    spawnFlock(customCount = null) {
      const availableSlots = CONFIG.birdCount - this.birds.length - this.pendingSpawns.length;
      if (availableSlots <= 0) return;

      const targets = getValidLandingTargets(this.frameId);
      if (targets.length === 0) return;

      const desiredSize = customCount ?? Math.round(randomRange(CONFIG.flockSizeMin, CONFIG.flockSizeMax));
      const flockSize = Math.min(availableSlots, Math.max(1, desiredSize));
      const dir = Math.random() > 0.5 ? 1 : -1;
      const anchorEl = targets[Math.floor(Math.random() * targets.length)];
      const variant = VARIANT_NAMES[Math.floor(Math.random() * VARIANT_NAMES.length)];
      const flock = new FlockGroup(++this.flockCounter, dir, anchorEl, variant);

      for (let i = 0; i < flockSize; i++) {
        this.pendingSpawns.push({
          delay: i * CONFIG.flockStaggerMs,
          flock,
          index: i,
          total: flockSize
        });
      }
    }

    onUserActivity(pointer = null) {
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
        this.onUserActivity(pt);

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

      const onPassive = () => this.onUserActivity();

      window.addEventListener('mousemove', onPointer, { passive: true });
      window.addEventListener('mousedown', onPointer, { passive: true });
      window.addEventListener('touchstart', (e) => {
        const t = e.touches[0];
        this.onUserActivity(t ? { x: t.clientX, y: t.clientY } : null);
      }, { passive: true });
      window.addEventListener('keydown', () => {
        if (CONFIG.fleeOnKeydown) onPassive();
      }, { passive: true });
      window.addEventListener('wheel', onPassive, { passive: true });
      window.addEventListener('scroll', onPassive, { passive: true });
    }

    triggerScreensaverNow() {
      this.lastActivityTime = performance.now() - CONFIG.idleTimeoutMs - 10;
      this.setScreensaverState(true);
      this.spawnTimer = 100;
    }

    loop(now) {
      if (!this.running) return;
      this.frameId++;
      const dt = Math.min(now - this.lastTime, 100);
      this.lastTime = now;

      if (!this.screensaverActive && now - this.lastActivityTime >= CONFIG.idleTimeoutMs) {
        this.setScreensaverState(true);
        this.spawnTimer = CONFIG.initialDelayMs;
      }

      if (this.screensaverActive) {
        if (this.pendingSpawns.length > 0) {
          for (let i = this.pendingSpawns.length - 1; i >= 0; i--) {
            const item = this.pendingSpawns[i];
            item.delay -= dt;
            if (item.delay <= 0 && this.birds.length < CONFIG.birdCount) {
              this.birds.push(new Sparrow(this, item.flock, item.index, item.total));
              this.pendingSpawns.splice(i, 1);
            }
          }
        }

        if (this.birds.length + this.pendingSpawns.length < CONFIG.birdCount) {
          this.spawnTimer -= dt;
          if (this.spawnTimer <= 0) {
            this.spawnFlock();
            this.spawnTimer = CONFIG.spawnIntervalMs + randomRange(-600, 900);
          }
        }
      }

      this.birds = this.birds.filter(bird => bird.update(dt, now));
      requestAnimationFrame((t) => this.loop(t));
    }
  }

  const init = () => {
    const manager = new BirdManager();
    manager.start();
    window.PixelSparrows = {
      config: CONFIG,
      spawnFlock: (count) => manager.spawnFlock(count),
      spawnNow: () => manager.spawnFlock(1),
      scatterAll: () => manager.birds.forEach(b => b.startFlyingOut()),
      triggerNow: () => manager.triggerScreensaverNow(),
      getStatus: () => ({
        screensaverActive: manager.screensaverActive,
        idleSeconds: Math.floor((performance.now() - manager.lastActivityTime) / 1000),
        activeBirds: manager.birds.length,
        queuedBirds: manager.pendingSpawns.length
      })
    };
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();