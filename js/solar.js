/* 4K-capable Solar System view + Earth-view labelled outer planets (100% opaque globes) */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var solarGroup = null;
  var earthHelioGroup = null;
  var helioSunMesh = null;
  var solarSunMesh = null;
  var helioPlanets = [];
  var helioAsteroidBelt = null;
  var asteroidBelt = null;
  var planets = [];
  var solarEarthMesh = null;
  var solarMoonPivot = null;
  var solarMoonMesh = null;
  var ECLIPTIC_TILT_RAD = THREE.MathUtils.degToRad(23.439);
  var EARTH_HELIO_DIST = 240;

  var planetOrbitTimeSec = 0;
  var lastSolarRate = 1.0;
  var earthHelioPhaseOffset = 0;
  var earthHelioPhaseInit = false;

  var labelLayerEl = null;
  var labelDomMap = {};
  var _camUp = new THREE.Vector3();
  var _camFwd = new THREE.Vector3();
  var _worldPos = new THREE.Vector3();
  var _toObj = new THREE.Vector3();
  var _rayDir = new THREE.Vector3();
  var _closestPt = new THREE.Vector3();
  var _anchor = new THREE.Vector3();
  var _relCam = new THREE.Vector3();
  var _tmpVec = new THREE.Vector3();
  var _xAxis = new THREE.Vector3(1, 0, 0);

  var isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;

  var PLANET_SPECS = [
    { name: 'Mercury', r: 1.8,  dist: 17,  helioDist: 68,  helioR: 2.6, visualPeriodSec: 14,  tilt: 0.03,  spin: 0.3,  type: 'mercury', base: '#b8bfc9', accent: '#646d7a', labelColor: '#cbd5e1', hiRes: false },
    { name: 'Venus',   r: 2.4,  dist: 25,  helioDist: 128, helioR: 3.4, visualPeriodSec: 22,  tilt: 177.4, spin: -0.2, type: 'venus',   base: '#f0cf85', accent: '#c99748', labelColor: '#f5d076', hiRes: false },
    { name: 'Earth',   r: 2.6,  dist: 35,  helioDist: 240, helioR: 0,   visualPeriodSec: 32,  tilt: 23.44, spin: 1.2,  type: 'earth',   base: '#2b6ef2', accent: '#27c966', labelColor: '#38bdf8', hiRes: true },
    { name: 'Mars',    r: 2.0,  dist: 45,  helioDist: 320, helioR: 3.0, visualPeriodSec: 48,  tilt: 25.19, spin: 1.1,  type: 'mars',    base: '#da6647', accent: '#8e3520', labelColor: '#f87171', hiRes: false },
    { name: 'Jupiter', r: 5.8,  dist: 68,  helioDist: 425, helioR: 7.2, visualPeriodSec: 84,  tilt: 3.13,  spin: 2.2,  type: 'jupiter', base: '#e5bf92', accent: '#b36a40', labelColor: '#fb923c', hiRes: true,
      ring: { inner: 6.9, outer: 9.0, style: 'faint-dust', opacity: 0.42 } },
    { name: 'Saturn',  r: 4.9,  dist: 96,  helioDist: 520, helioR: 6.2, visualPeriodSec: 118, tilt: 26.73, spin: 2.0,  type: 'saturn',  base: '#f2dfb4', accent: '#c3a466', labelColor: '#fde68a', hiRes: true,
      ring: { inner: 6.2, outer: 11.4, style: 'saturn', opacity: 0.96 } },
    { name: 'Uranus',  r: 3.4,  dist: 124, helioDist: 610, helioR: 4.4, visualPeriodSec: 162, tilt: 97.77, spin: 1.4,  type: 'uranus',  base: '#99e6ff', accent: '#38bdf8', labelColor: '#67e8f9', hiRes: false,
      ring: { inner: 4.3, outer: 6.1, style: 'uranus', opacity: 0.65 } },
    { name: 'Neptune', r: 3.3,  dist: 150, helioDist: 690, helioR: 4.2, visualPeriodSec: 210, tilt: 28.32, spin: 1.5,  type: 'neptune', base: '#5197ff', accent: '#1d4ed8', labelColor: '#60a5fa', hiRes: false,
      ring: { inner: 4.2, outer: 5.7, style: 'faint-dust', opacity: 0.48 } }
  ];

  function createRng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function configureTexture(tex, isColor) {
    if (isColor) tex.encoding = THREE.sRGBEncoding;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.anisotropy = isMobile ? 2 : 8;
    return tex;
  }

  function createPlanetTexture(spec, lightMode) {
    var w = lightMode ? 256 : (isMobile ? 1024 : (spec.hiRes ? 4096 : 2048));
    var h = w / 2;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    var rand = createRng(spec.name.charCodeAt(0) * 977 + spec.dist * 31);

    ctx.fillStyle = spec.base;
    ctx.fillRect(0, 0, w, h);

    if (spec.type === 'jupiter' || spec.type === 'saturn' || spec.type === 'venus' || spec.type === 'uranus' || spec.type === 'neptune') {
      var grad = ctx.createLinearGradient(0, 0, 0, h);
      if (spec.type === 'jupiter') {
        grad.addColorStop(0.00, '#8d7b6b');
        grad.addColorStop(0.14, '#d9c5a7');
        grad.addColorStop(0.24, '#b86e44');
        grad.addColorStop(0.35, '#f2dfc2');
        grad.addColorStop(0.45, '#c97d4d');
        grad.addColorStop(0.52, '#f5e6cf');
        grad.addColorStop(0.62, '#ae5934');
        grad.addColorStop(0.75, '#e8cfa9');
        grad.addColorStop(0.88, '#9f7b5e');
        grad.addColorStop(1.00, '#78675a');
      } else if (spec.type === 'saturn') {
        grad.addColorStop(0.00, '#a69674');
        grad.addColorStop(0.18, '#e8d4a2');
        grad.addColorStop(0.38, '#f6e7be');
        grad.addColorStop(0.50, '#d8bc82');
        grad.addColorStop(0.66, '#f3e1b2');
        grad.addColorStop(0.84, '#c7ac73');
        grad.addColorStop(1.00, '#968766');
      } else if (spec.type === 'venus') {
        grad.addColorStop(0.00, '#d9b36b');
        grad.addColorStop(0.30, '#f5db9b');
        grad.addColorStop(0.52, '#e2b969');
        grad.addColorStop(0.75, '#f7e1aa');
        grad.addColorStop(1.00, '#cfa458');
      } else if (spec.type === 'uranus') {
        grad.addColorStop(0.00, '#78d4ef');
        grad.addColorStop(0.45, '#a8ecff');
        grad.addColorStop(0.70, '#85dcf7');
        grad.addColorStop(1.00, '#62c4e6');
      } else {
        grad.addColorStop(0.00, '#1e3a8a');
        grad.addColorStop(0.28, '#3b82f6');
        grad.addColorStop(0.50, '#1d4ed8');
        grad.addColorStop(0.74, '#60a5fa');
        grad.addColorStop(1.00, '#1e3a8a');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      var stripes = spec.type === 'jupiter' ? 38 : 22;
      for (var s = 0; s < stripes; s++) {
        var sy = rand() * h;
        var sh = (0.006 + rand() * 0.028) * h;
        ctx.fillStyle = s % 2 === 0 ? spec.base : spec.accent;
        ctx.globalAlpha = 0.14 + rand() * 0.22;
        ctx.fillRect(0, sy, w, sh);
      }

      // Atmospheric eddies / streaks
      var eddies = lightMode ? 18 : 65;
      for (var e = 0; e < eddies; e++) {
        var ex = rand() * w;
        var ey = (0.12 + rand() * 0.76) * h;
        var ew = (0.04 + rand() * 0.14) * w;
        var eh = (0.005 + rand() * 0.015) * h;
        ctx.fillStyle = e % 3 === 0 ? '#ffffff' : spec.accent;
        ctx.globalAlpha = spec.type === 'neptune' && e % 3 === 0 ? 0.28 : 0.16;
        ctx.beginPath();
        ctx.ellipse(ex, ey, ew, eh, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1.0;

      if (spec.type === 'jupiter') {
        var gx = w * 0.62;
        var gy = h * 0.61;
        var rx = w * 0.052;
        var ry = h * 0.044;
        var grs = ctx.createRadialGradient(gx, gy, rx * 0.15, gx, gy, rx);
        grs.addColorStop(0.0, '#d95334');
        grs.addColorStop(0.55, '#b84228');
        grs.addColorStop(0.85, '#e89b6e');
        grs.addColorStop(1.0, 'rgba(229, 191, 146, 0)');
        ctx.fillStyle = grs;
        ctx.beginPath();
        ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (spec.type === 'neptune') {
        ctx.fillStyle = 'rgba(15, 23, 72, 0.65)';
        ctx.beginPath();
        ctx.ellipse(w * 0.42, h * 0.58, w * 0.04, h * 0.036, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (spec.type === 'mercury' || spec.type === 'mars') {
      // Continental / maria blotches
      var blotches = lightMode ? 24 : 85;
      for (var b = 0; b < blotches; b++) {
        var bx = rand() * w;
        var by = rand() * h;
        var br = (0.03 + rand() * 0.12) * h;
        var bg = ctx.createRadialGradient(bx, by, br * 0.1, bx, by, br);
        bg.addColorStop(0, spec.accent);
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.25 + rand() * 0.3;
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      // Crisp shaded impact craters
      var craters = lightMode ? 35 : 190;
      for (var c = 0; c < craters; c++) {
        var cx = rand() * w;
        var cy = (0.08 + rand() * 0.84) * h;
        var cr = (0.004 + Math.pow(rand(), 2.2) * 0.032) * h;
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = spec.type === 'mercury' ? '#4b5563' : '#6f2616';
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.38;
        ctx.strokeStyle = spec.type === 'mercury' ? '#e5e7eb' : '#f29b7e';
        ctx.lineWidth = Math.max(1, cr * 0.2);
        ctx.beginPath();
        ctx.arc(cx, cy, cr, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1.0;

      if (spec.type === 'mars') {
        // Valles Marineris canyon scar
        ctx.strokeStyle = '#621e10';
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = Math.max(2, h * 0.014);
        ctx.beginPath();
        ctx.moveTo(w * 0.34, h * 0.52);
        ctx.quadraticCurveTo(w * 0.44, h * 0.55, w * 0.56, h * 0.50);
        ctx.stroke();
        ctx.globalAlpha = 1.0;

        // Crisp polar ice caps
        ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
        ctx.fillRect(0, 0, w, Math.max(3, h * 0.055));
        ctx.fillRect(0, h - Math.max(3, h * 0.05), w, Math.max(3, h * 0.05));
      }
    } else if (spec.type === 'earth') {
      var ocGrad = ctx.createLinearGradient(0, 0, 0, h);
      ocGrad.addColorStop(0.0, '#1e40af');
      ocGrad.addColorStop(0.5, '#1d4ed8');
      ocGrad.addColorStop(1.0, '#1e3a8a');
      ctx.fillStyle = ocGrad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#22c55e';
      for (var k = 0; k < 38; k++) {
        ctx.beginPath();
        ctx.ellipse(rand() * w, (0.14 + rand() * 0.72) * h, (0.03 + rand() * 0.07) * w, (0.04 + rand() * 0.09) * h, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.fillRect(0, 0, w, h * 0.055);
      ctx.fillRect(0, h * 0.945, w, h * 0.055);
    }

    var tex = new THREE.CanvasTexture(canvas);
    return configureTexture(tex, true);
  }

  function createSunTexture() {
    var w = isMobile ? 1024 : 4096;
    var h = w / 2;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    var rand = createRng(4242);

    var sunGrad = ctx.createLinearGradient(0, 0, 0, h);
    sunGrad.addColorStop(0.0, '#f97316');
    sunGrad.addColorStop(0.5, '#ffb733');
    sunGrad.addColorStop(1.0, '#f97316');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);

    for (var i = 0; i < (isMobile ? 420 : 1200); i++) {
      var x = rand() * w;
      var y = rand() * h;
      var r = (0.008 + rand() * 0.035) * h;
      ctx.fillStyle = i % 3 === 0 ? '#fff0a6' : (i % 2 === 0 ? '#ffd15c' : '#ea580c');
      ctx.globalAlpha = 0.22 + rand() * 0.22;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Sunspots
    for (var sp = 0; sp < 14; sp++) {
      var sx = rand() * w;
      var sy = (0.25 + rand() * 0.5) * h;
      var sr = (0.012 + rand() * 0.022) * h;
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = '#9a3412';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#431407';
      ctx.beginPath();
      ctx.arc(sx, sy, sr * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1.0;

    var tex = new THREE.CanvasTexture(canvas);
    return configureTexture(tex, true);
  }

  function createSunGlowTexture() {
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(128, 128, 28, 128, 128, 128);
    grad.addColorStop(0.0, 'rgba(255, 245, 200, 0.92)');
    grad.addColorStop(0.32, 'rgba(255, 185, 64, 0.42)');
    grad.addColorStop(0.68, 'rgba(249, 115, 22, 0.12)');
    grad.addColorStop(1.0, 'rgba(249, 115, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    var tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createRingTexture(style) {
    var rw = isMobile ? 512 : 2048;
    var rh = isMobile ? 16 : 32;
    var canvas = document.createElement('canvas');
    canvas.width = rw;
    canvas.height = rh;
    var ctx = canvas.getContext('2d');

    for (var x = 0; x < rw; x++) {
      var u = x / (rw - 1);
      var alpha = 0;
      var r = 225, g = 208, b = 178;

      if (style === 'saturn') {
        if (u > 0.04 && u <= 0.22) {
          alpha = 0.28 + 0.1 * Math.sin(u * 140);
          r = 185; g = 170; b = 148;
        } else if (u > 0.22 && u <= 0.60) {
          alpha = 0.86 + 0.14 * Math.sin(u * 210);
          r = 242; g = 220; b = 178;
        } else if (u > 0.60 && u <= 0.675) {
          alpha = 0.03;
        } else if (u > 0.675 && u <= 0.92) {
          alpha = (u > 0.855 && u < 0.87) ? 0.06 : (0.60 + 0.15 * Math.cos(u * 230));
          r = 218; g = 200; b = 170;
        } else if (u > 0.95 && u < 0.975) {
          alpha = 0.48;
        }
      } else if (style === 'uranus') {
        r = 165; g = 220; b = 245;
        if ((u > 0.15 && u < 0.22) || (u > 0.42 && u < 0.48) || (u > 0.78 && u < 0.88)) {
          alpha = 0.74;
        } else if (u > 0.1 && u < 0.92) {
          alpha = 0.16;
        }
      } else {
        r = 205; g = 200; b = 190;
        alpha = Math.sin(u * Math.PI) * 0.55 * (0.65 + 0.35 * Math.sin(u * 90));
      }

      ctx.fillStyle = 'rgba(' + r + ',' + g + ',' + b + ',' + THREE.MathUtils.clamp(alpha, 0, 1).toFixed(3) + ')';
      ctx.fillRect(x, 0, 1, rh);
    }

    var tex = new THREE.CanvasTexture(canvas);
    return configureTexture(tex, true);
  }

  function createRingMesh(innerR, outerR, style, opacity) {
    var geo = new THREE.RingGeometry(innerR, outerR, isMobile ? 64 : 128, 1);

    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var v3 = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v3.fromBufferAttribute(pos, i);
      var r = v3.length();
      var u = THREE.MathUtils.clamp((r - innerR) / (outerR - innerR), 0, 1);
      uv.setXY(i, u, 0.5);
    }
    uv.needsUpdate = true;

    var mat = new THREE.MeshBasicMaterial({
      map: createRingTexture(style),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: opacity,
      depthWrite: false
    });

    var mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  }

  function ensureLabelLayer() {
    if (!labelLayerEl) {
      labelLayerEl = document.getElementById('planet-labels');
    }
    return labelLayerEl;
  }

  function getOrCreateLabelEl(key, text, colorHex, extraClass) {
    var layer = ensureLabelLayer();
    if (!layer) return null;
    if (labelDomMap[key]) return labelDomMap[key];

    var el = document.createElement('div');
    el.className = 'planet-label' + (extraClass ? ' ' + extraClass : '');
    el.style.setProperty('--planet-color', colorHex);
    el.style.setProperty('--planet-border', colorHex + '88');
    el.style.setProperty('--planet-glow', colorHex + '33');

    var pill = document.createElement('div');
    pill.className = 'planet-label-pill';

    var dot = document.createElement('span');
    dot.className = 'planet-label-dot';

    var nameEl = document.createElement('span');
    nameEl.className = 'planet-label-name';
    nameEl.textContent = text;

    pill.appendChild(dot);
    pill.appendChild(nameEl);

    var stem = document.createElement('div');
    stem.className = 'planet-label-stem';

    el.appendChild(pill);
    el.appendChild(stem);
    layer.appendChild(el);
    labelDomMap[key] = el;
    return el;
  }

  function hideAllLabels() {
    for (var k in labelDomMap) {
      if (Object.prototype.hasOwnProperty.call(labelDomMap, k)) {
        labelDomMap[k].style.opacity = '0';
      }
    }
  }

  function createAsteroidSpriteTexture() {
    var canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e5e0d8';
    ctx.beginPath();
    ctx.moveTo(32, 8);
    ctx.lineTo(50, 18);
    ctx.lineTo(55, 36);
    ctx.lineTo(42, 54);
    ctx.lineTo(22, 52);
    ctx.lineTo(10, 34);
    ctx.lineTo(18, 15);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(70, 62, 54, 0.45)';
    ctx.beginPath();
    ctx.arc(38, 36, 10, 0, Math.PI * 2);
    ctx.fill();

    var tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createAsteroidBelt(innerR, outerR, boulderScale, dustSize) {
    var beltGroup = new THREE.Group();
    var count = isMobile ? 650 : 1200;
    var positions = new Float32Array(count * 3);
    var colors = new Float32Array(count * 3);
    var rand = createRng(8888);

    for (var i = 0; i < count; i++) {
      var angle = rand() * Math.PI * 2;
      var radius = innerR + rand() * (outerR - innerR);
      var y = (rand() - 0.5) * 3.8;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = -Math.sin(angle) * radius;

      var shade = 0.58 + rand() * 0.42;
      var warm = rand();
      colors[i * 3] = shade * (warm > 0.5 ? 1.02 : 0.92);
      colors[i * 3 + 1] = shade * (warm > 0.5 ? 0.94 : 0.90);
      colors[i * 3 + 2] = shade * (warm > 0.5 ? 0.84 : 0.88);
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    var mat = new THREE.PointsMaterial({
      size: dustSize || (isMobile ? 1.1 : 0.95),
      map: createAsteroidSpriteTexture(),
      vertexColors: true,
      alphaTest: 0.15,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    beltGroup.add(new THREE.Points(geo, mat));

    // Craggy 3D boulders in 1 single InstancedMesh draw call
    var boulderCount = isMobile ? 48 : 96;
    var boulderGeo = new THREE.IcosahedronGeometry(1, 0);
    var boulderMat = new THREE.MeshPhongMaterial({
      color: 0xc4b8a8,
      emissive: 0x4b433b,
      emissiveIntensity: 0.55,
      shininess: 6,
      flatShading: true,
      transparent: false,
      depthWrite: true
    });
    var boulders = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
    var dummy = new THREE.Object3D();
    var bScale = boulderScale || 0.7;

    for (var b = 0; b < boulderCount; b++) {
      var bAng = rand() * Math.PI * 2;
      var bRad = innerR + rand() * (outerR - innerR);
      dummy.position.set(
        Math.cos(bAng) * bRad,
        (rand() - 0.5) * 3.0,
        -Math.sin(bAng) * bRad
      );
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      dummy.scale.set(
        (0.28 + rand() * 0.55) * bScale,
        (0.22 + rand() * 0.45) * bScale,
        (0.25 + rand() * 0.52) * bScale
      );
      dummy.updateMatrix();
      boulders.setMatrixAt(b, dummy.matrix);
    }
    boulders.instanceMatrix.needsUpdate = true;
    beltGroup.add(boulders);

    return beltGroup;
  }

  function createOrbitRingLoop(radius, colorHex, opacity) {
    var segs = 180;
    var pts = [];
    for (var s = 0; s < segs; s++) {
      var a = (s / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, -Math.sin(a) * radius));
    }
    var orbitGeo = new THREE.BufferGeometry().setFromPoints(pts);
    var orbitMat = new THREE.LineBasicMaterial({
      color: colorHex || 0x60a5fa,
      transparent: true,
      opacity: opacity || 0.55
    });
    return new THREE.LineLoop(orbitGeo, orbitMat);
  }

  function createEarthHelioSystem(scene) {
    if (earthHelioGroup) return earthHelioGroup;
    earthHelioGroup = new THREE.Group();
    earthHelioGroup.rotation.x = ECLIPTIC_TILT_RAD;
    earthHelioGroup.visible = true;
    scene.add(earthHelioGroup);

    // Glowing Sun anchored at world origin (0,0,0) inside tilted ecliptic plane
    helioSunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(11.5, isMobile ? 32 : 48, isMobile ? 24 : 36),
      new THREE.MeshBasicMaterial({
        map: createSunTexture(),
        transparent: false,
        depthWrite: true
      })
    );
    earthHelioGroup.add(helioSunMesh);

    var glowSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: createSunGlowTexture(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    }));
    glowSprite.scale.set(34, 34, 1);
    earthHelioGroup.add(glowSprite);

    helioAsteroidBelt = createAsteroidBelt(355, 385, 1.65, isMobile ? 2.4 : 2.1);
    earthHelioGroup.add(helioAsteroidBelt);

    for (var i = 0; i < PLANET_SPECS.length; i++) {
      var spec = PLANET_SPECS[i];

      // Orbit ring centered around the Sun (including Earth's orbit r=240!)
      earthHelioGroup.add(createOrbitRingLoop(spec.helioDist, spec.name === 'Earth' ? 0x38bdf8 : 0x60a5fa, spec.name === 'Earth' ? 0.48 : 0.45));

      if (!spec.helioR) continue;

      var carrier = new THREE.Group();
      earthHelioGroup.add(carrier);

      var tiltGrp = new THREE.Group();
      tiltGrp.rotation.z = THREE.MathUtils.degToRad(spec.tilt);
      carrier.add(tiltGrp);

      var tex = createPlanetTexture(spec, true);
      var mesh = new THREE.Mesh(
        new THREE.SphereGeometry(spec.helioR, 28, 20),
        new THREE.MeshPhongMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.78,
          shininess: 10,
          transparent: false,
          depthWrite: true
        })
      );
      tiltGrp.add(mesh);

      if (spec.ring) {
        var rScale = spec.helioR / spec.r;
        tiltGrp.add(createRingMesh(spec.ring.inner * rScale, spec.ring.outer * rScale, spec.ring.style, spec.ring.opacity));
      }

      helioPlanets.push({
        spec: spec,
        carrier: carrier,
        mesh: mesh,
        phaseOffset: (i * 1.15) % (Math.PI * 2)
      });
    }

    return earthHelioGroup;
  }

  function advanceOrbitClock(deltaSec, timeSpeed) {
    if (!timeSpeed || timeSpeed <= 0) {
      lastSolarRate = 0;
      return;
    }
    lastSolarRate = Math.pow(timeSpeed, 0.35);
    planetOrbitTimeSec += deltaSec * lastSolarRate;
  }

  function updateEarthHelioSystem(simDate, sunDir, deltaSec, outEarthPos, outSunDir) {
    if (!earthHelioGroup || !earthHelioGroup.visible) return;
    earthHelioGroup.position.set(0, 0, 0);

    if (!earthHelioPhaseInit && sunDir) {
      earthHelioGroup.updateMatrixWorld(true);
      _tmpVec.copy(sunDir).multiplyScalar(-EARTH_HELIO_DIST);
      earthHelioGroup.worldToLocal(_tmpVec);
      earthHelioPhaseOffset = Math.atan2(-_tmpVec.z, _tmpVec.x);
      earthHelioPhaseInit = true;
    }

    var earthAngle = earthHelioPhaseOffset + (planetOrbitTimeSec / 32) * Math.PI * 2;
    _tmpVec.set(
      Math.cos(earthAngle) * EARTH_HELIO_DIST,
      0,
      -Math.sin(earthAngle) * EARTH_HELIO_DIST
    );
    _tmpVec.applyAxisAngle(_xAxis, ECLIPTIC_TILT_RAD);

    if (outEarthPos) {
      outEarthPos.copy(_tmpVec);
    }
    if (outSunDir && _tmpVec.lengthSq() > 0.001) {
      outSunDir.copy(_tmpVec).negate().normalize();
    }

    for (var i = 0; i < helioPlanets.length; i++) {
      var p = helioPlanets[i];
      var angle = p.phaseOffset + (planetOrbitTimeSec / p.spec.visualPeriodSec) * Math.PI * 2;
      p.carrier.position.set(
        Math.cos(angle) * p.spec.helioDist,
        0,
        -Math.sin(angle) * p.spec.helioDist
      );
      p.mesh.rotation.y += deltaSec * 0.4 * p.spec.spin * lastSolarRate;
    }
    if (helioAsteroidBelt) {
      helioAsteroidBelt.rotation.y += deltaSec * 0.03 * lastSolarRate;
    }
    earthHelioGroup.updateMatrixWorld(true);
  }

  function setEarthHelioVisible(visible) {
    if (earthHelioGroup) {
      earthHelioGroup.visible = !!visible;
    }
  }

  function createSolarSystem(scene) {
    if (solarGroup) return solarGroup;
    solarGroup = new THREE.Group();
    solarGroup.visible = false;
    scene.add(solarGroup);

    var segW = isMobile ? 44 : 64;
    var segH = isMobile ? 32 : 48;

    var sunGeo = new THREE.SphereGeometry(7.2, segW, segH);
    var sunMat = new THREE.MeshBasicMaterial({
      map: createSunTexture(),
      transparent: false,
      depthWrite: true
    });
    solarSunMesh = new THREE.Mesh(sunGeo, sunMat);
    solarGroup.add(solarSunMesh);

    var glowMat = new THREE.SpriteMaterial({
      map: createSunGlowTexture(),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    });
    var glowSprite = new THREE.Sprite(glowMat);
    glowSprite.scale.set(19, 19, 1);
    solarGroup.add(glowSprite);

    asteroidBelt = createAsteroidBelt(51.5, 62.0, 0.65, isMobile ? 1.15 : 0.95);
    solarGroup.add(asteroidBelt);

    for (var i = 0; i < PLANET_SPECS.length; i++) {
      var spec = PLANET_SPECS[i];

      solarGroup.add(createOrbitRingLoop(spec.dist, 0x60a5fa, 0.56));

      var carrier = new THREE.Group();
      solarGroup.add(carrier);

      var tiltGroup = new THREE.Group();
      tiltGroup.rotation.z = THREE.MathUtils.degToRad(spec.tilt);
      carrier.add(tiltGroup);

      var pTex = createPlanetTexture(spec, false);
      var pGeo = new THREE.SphereGeometry(spec.r, segW, segH);
      var pMat = new THREE.MeshPhongMaterial({
        map: pTex,
        emissiveMap: pTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.72,
        shininess: 14,
        specular: new THREE.Color(0x282828),
        transparent: false,
        depthWrite: true
      });
      var pMesh = new THREE.Mesh(pGeo, pMat);
      tiltGroup.add(pMesh);

      if (spec.name === 'Earth') {
        solarEarthMesh = pMesh;
        var existingDay = SAT.earth && SAT.earth.getDayTexture();
        if (existingDay) {
          pMat.map = existingDay;
          pMat.emissiveMap = existingDay;
          pMat.needsUpdate = true;
        }
        carrier.add(createOrbitRingLoop(4.5, 0x94a3b8, 0.52));

        solarMoonPivot = new THREE.Group();
        carrier.add(solarMoonPivot);
        var tinyMoon = new THREE.Mesh(
          new THREE.SphereGeometry(0.72, 24, 18),
          new THREE.MeshPhongMaterial({
            color: 0xe2e8f0,
            emissive: new THREE.Color(0x64748b),
            emissiveIntensity: 0.55,
            shininess: 4,
            transparent: false,
            depthWrite: true
          })
        );
        tinyMoon.position.set(4.5, 0, 0);
        solarMoonPivot.add(tinyMoon);
        solarMoonMesh = tinyMoon;
        var existingMoonTex = SAT.moon && SAT.moon.getTexture && SAT.moon.getTexture();
        if (existingMoonTex) {
          onMoonTextureReady(existingMoonTex);
        }
      }

      if (spec.ring) {
        tiltGroup.add(createRingMesh(spec.ring.inner, spec.ring.outer, spec.ring.style, spec.ring.opacity));
      }

      planets.push({
        spec: spec,
        carrier: carrier,
        mesh: pMesh,
        phaseOffset: (i * 1.15) % (Math.PI * 2)
      });
    }

    return solarGroup;
  }

  function updateSolarSystem(simDate, deltaSec) {
    if (!solarGroup || !solarGroup.visible) return;

    for (var i = 0; i < planets.length; i++) {
      var p = planets[i];
      var angle = p.phaseOffset + (planetOrbitTimeSec / p.spec.visualPeriodSec) * Math.PI * 2;
      p.carrier.position.set(
        Math.cos(angle) * p.spec.dist,
        0,
        -Math.sin(angle) * p.spec.dist
      );
      p.mesh.rotation.y += deltaSec * 0.4 * p.spec.spin * lastSolarRate;
    }

    if (solarMoonPivot) {
      solarMoonPivot.rotation.y = (planetOrbitTimeSec / 5.4) * Math.PI * 2;
    }
    if (asteroidBelt) {
      asteroidBelt.rotation.y += deltaSec * 0.03 * lastSolarRate;
    }
    solarGroup.updateMatrixWorld(true);
  }

  function projectBodyLabel(el, worldPos, bodyRadius, camera, width, height, placeBelow, checkEarthOcclude, opacityScale, earthCenterPos) {
    if (!el) return null;

    _toObj.subVectors(worldPos, camera.position);
    if (_toObj.dot(_camFwd) <= 0.1) {
      el.style.opacity = '0';
      return null;
    }

    var dist = _toObj.length();
    if (checkEarthOcclude && dist > 1) {
      _rayDir.copy(_toObj).divideScalar(dist);
      if (earthCenterPos) {
        _relCam.subVectors(camera.position, earthCenterPos);
      } else {
        _relCam.copy(camera.position);
      }
      var tClosest = -_relCam.dot(_rayDir);
      if (tClosest > 0 && tClosest < dist) {
        _closestPt.copy(_relCam).addScaledVector(_rayDir, tClosest);
        if (_closestPt.lengthSq() < 6.25 * 6.25) {
          el.style.opacity = '0';
          return null;
        }
      }
    }

    _anchor.copy(worldPos).addScaledVector(_camUp, placeBelow ? -(bodyRadius * 1.2) : (bodyRadius * 1.12));
    _anchor.project(camera);
    if (_anchor.z < -1 || _anchor.z > 1) {
      el.style.opacity = '0';
      return null;
    }

    var sx = (_anchor.x * 0.5 + 0.5) * width;
    var sy = (-_anchor.y * 0.5 + 0.5) * height;
    if (sx < -60 || sx > width + 60 || sy < -40 || sy > height + 40) {
      el.style.opacity = '0';
      return null;
    }

    el.classList.toggle('below', !!placeBelow);
    el.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0) translate(' + (placeBelow ? '-50%, 2px' : '-50%, -100%') + ')';
    el.style.opacity = String(opacityScale === undefined ? 1 : opacityScale);
    return { x: sx, y: sy };
  }

  function updateLabels(camera, currentView, moonVisible, earthWorldPos) {
    var layer = ensureLabelLayer();
    if (!layer) return;

    var w = window.innerWidth;
    var h = window.innerHeight;
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _camFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);

    hideAllLabels();

    if (currentView === 'solar') {
      if (solarSunMesh) {
        solarSunMesh.getWorldPosition(_worldPos);
        projectBodyLabel(getOrCreateLabelEl('solar-Sun', 'Sun', '#fbbf24', 'is-sun'), _worldPos, 7.6, camera, w, h, false, false, 1);
      }

      var earthScreen = null;
      for (var i = 0; i < planets.length; i++) {
        var p = planets[i];
        p.carrier.getWorldPosition(_worldPos);
        var rTop = p.spec.ring ? Math.max(p.spec.r, p.spec.ring.outer * 0.52) : p.spec.r;
        var pt = projectBodyLabel(
          getOrCreateLabelEl('solar-' + p.spec.name, p.spec.name, p.spec.labelColor, ''),
          _worldPos,
          rTop,
          camera,
          w,
          h,
          false,
          false,
          1
        );
        if (p.spec.name === 'Earth') earthScreen = pt;
      }

      if (solarMoonMesh) {
        solarMoonMesh.getWorldPosition(_worldPos);
        var moonEl = getOrCreateLabelEl('solar-Moon', 'Moon', '#e2e8f0', 'is-moon');
        var moonPt = projectBodyLabel(moonEl, _worldPos, 0.85, camera, w, h, true, false, 0.92);
        if (moonEl && moonPt && earthScreen && Math.abs(moonPt.x - earthScreen.x) < 28 && Math.abs(moonPt.y - earthScreen.y) < 18) {
          moonEl.style.opacity = '0.72';
        }
      }
    } else {
      if (helioSunMesh) {
        helioSunMesh.getWorldPosition(_worldPos);
        projectBodyLabel(getOrCreateLabelEl('helio-Sun', 'Sun', '#fbbf24', 'is-sun'), _worldPos, 12.2, camera, w, h, false, true, 1, earthWorldPos);
      }

      for (var j = 0; j < helioPlanets.length; j++) {
        var hp = helioPlanets[j];
        hp.carrier.getWorldPosition(_worldPos);
        var hTop = hp.spec.ring ? Math.max(hp.spec.helioR, hp.spec.ring.outer * (hp.spec.helioR / hp.spec.r) * 0.52) : hp.spec.helioR;
        projectBodyLabel(
          getOrCreateLabelEl('helio-' + hp.spec.name, hp.spec.name, hp.spec.labelColor, ''),
          _worldPos,
          hTop,
          camera,
          w,
          h,
          false,
          true,
          1,
          earthWorldPos
        );
      }

      if (moonVisible && SAT.moon && SAT.moon.getWorldPosition) {
        SAT.moon.getWorldPosition(_worldPos);
        projectBodyLabel(
          getOrCreateLabelEl('earth-Moon', 'Moon', '#e2e8f0', 'is-moon'),
          _worldPos,
          SAT.CONFIG.MOON_RADIUS * 1.05,
          camera,
          w,
          h,
          false,
          true,
          1,
          earthWorldPos
        );
      }

      if (earthWorldPos) {
        _worldPos.copy(earthWorldPos);
      } else {
        _worldPos.set(0, 0, 0);
      }
      if (camera.position.distanceTo(_worldPos) > 65) {
        projectBodyLabel(
          getOrCreateLabelEl('earth-Earth', 'Earth', '#38bdf8', ''),
          _worldPos,
          SAT.CONFIG.ATMOS_RADIUS,
          camera,
          w,
          h,
          false,
          false,
          1
        );
      }
    }
  }

  function onEarthTextureReady(tex) {
    if (solarEarthMesh && solarEarthMesh.material) {
      solarEarthMesh.material.map = tex;
      solarEarthMesh.material.emissiveMap = tex;
      solarEarthMesh.material.needsUpdate = true;
    }
  }

  function onMoonTextureReady(tex) {
    if (solarMoonMesh && solarMoonMesh.material) {
      solarMoonMesh.material.map = tex;
      solarMoonMesh.material.emissiveMap = tex;
      solarMoonMesh.material.emissive.setHex(0xffffff);
      solarMoonMesh.material.emissiveIntensity = 0.4;
      solarMoonMesh.material.needsUpdate = true;
    }
  }

  SAT.solar = {
    createSolarSystem: createSolarSystem,
    createEarthHelioSystem: createEarthHelioSystem,
    advanceOrbitClock: advanceOrbitClock,
    updateEarthHelioSystem: updateEarthHelioSystem,
    setEarthHelioVisible: setEarthHelioVisible,
    ensureCreated: function (scene) { return solarGroup || createSolarSystem(scene); },
    updateSolarSystem: updateSolarSystem,
    updateLabels: updateLabels,
    onEarthTextureReady: onEarthTextureReady,
    onMoonTextureReady: onMoonTextureReady,
    getGroup: function () { return solarGroup; }
  };
})(window.SAT);
