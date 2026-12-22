/* Realistic Earth (day/night shader, clouds, Fresnel atmosphere, starfield, GMST sync) */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG;

  var earthSystemGroup = null;
  var earthMesh = null;
  var earthShaderMat = null;
  var cloudsMesh = null;
  var atmosMesh = null;
  var atmosMat = null;
  var fallbackGrid = null;
  var starPoints = null;
  var starMat = null;
  var dayTextureRef = null;
  var visualSpinRad = 0;

  function createStarfield() {
    var count = 1500;
    var positions = new Float32Array(count * 3);
    var colors = new Float32Array(count * 3);
    var sizes = new Float32Array(count);

    for (var i = 0; i < count; i++) {
      var u = Math.random();
      var v = Math.random();
      var theta = 2 * Math.PI * u;
      var phi = Math.acos(2 * v - 1);
      var r = 2400 + Math.random() * 1400;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      var tint = Math.random();
      var bright = 0.45 + Math.random() * 0.55;
      if (tint < 0.25) {
        colors[i * 3] = 0.78 * bright;
        colors[i * 3 + 1] = 0.88 * bright;
        colors[i * 3 + 2] = 1.0 * bright;
      } else if (tint < 0.8) {
        colors[i * 3] = bright;
        colors[i * 3 + 1] = bright;
        colors[i * 3 + 2] = bright;
      } else {
        colors[i * 3] = 1.0 * bright;
        colors[i * 3 + 1] = 0.90 * bright;
        colors[i * 3 + 2] = 0.74 * bright;
      }

      sizes[i] = 0.7 + Math.pow(Math.random(), 2.2) * 1.4;
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    starMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: 1.0 }
      },
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'uniform float uPixelRatio;',
        'varying vec3 vColor;',
        'void main() {',
        '  vColor = aColor;',
        '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
        '  gl_Position = projectionMatrix * mvPos;',
        '  gl_PointSize = aSize * uPixelRatio;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vColor;',
        'void main() {',
        '  vec2 c = gl_PointCoord - vec2(0.5);',
        '  float d = dot(c, c);',
        '  if (d > 0.25) discard;',
        '  float alpha = smoothstep(0.25, 0.02, d);',
        '  gl_FragColor = vec4(vColor, alpha);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false
    });

    starPoints = new THREE.Points(geo, starMat);
    starPoints.frustumCulled = false;
    return starPoints;
  }

  function createFallbackGrid(radius) {
    var group = new THREE.Group();
    var mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28
    });

    var lats = [-60, -30, 0, 30, 60];
    var segs = 72;
    for (var i = 0; i < lats.length; i++) {
      var latRad = THREE.MathUtils.degToRad(lats[i]);
      var r = Math.cos(latRad) * (radius + 0.02);
      var y = Math.sin(latRad) * (radius + 0.02);
      var pts = [];
      for (var s = 0; s <= segs; s++) {
        var a = (s / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      var geo = new THREE.BufferGeometry().setFromPoints(pts);
      group.add(new THREE.Line(geo, mat));
    }

    for (var lon = 0; lon < 180; lon += 30) {
      var lonRad = THREE.MathUtils.degToRad(lon);
      var ptsM = [];
      for (var m = 0; m <= segs; m++) {
        var theta = (m / segs) * Math.PI * 2;
        var rad = radius + 0.02;
        ptsM.push(new THREE.Vector3(
          rad * Math.cos(theta) * Math.cos(lonRad),
          rad * Math.sin(theta),
          rad * Math.cos(theta) * Math.sin(lonRad)
        ));
      }
      var geoM = new THREE.BufferGeometry().setFromPoints(ptsM);
      group.add(new THREE.Line(geoM, mat));
    }

    group.visible = false;
    return group;
  }

  function makeDummyTexture(r, g, b, a) {
    var data = new Uint8Array([r, g, b, a]);
    var tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }

  function createEarth(scene, renderer, onTextureStep) {
    earthSystemGroup = new THREE.Group();
    scene.add(earthSystemGroup);

    scene.add(createStarfield());

    var isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;
    var maxAniso = renderer.capabilities.getMaxAnisotropy ? Math.min(isMobile ? 2 : 4, renderer.capabilities.getMaxAnisotropy()) : 1;
    var loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');

    var dayTex = makeDummyTexture(26, 75, 145, 255);
    var nightTex = makeDummyTexture(0, 0, 0, 255);
    var specTex = makeDummyTexture(90, 90, 90, 255);
    var normTex = makeDummyTexture(128, 128, 255, 255);

    earthShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        uDayTex: { value: dayTex },
        uNightTex: { value: nightTex },
        uSpecTex: { value: specTex },
        uNormTex: { value: normTex },
        uSunDir: { value: new THREE.Vector3(1, 0, 0) },
        uUseFallback: { value: 1.0 },
        uHasNight: { value: 0.0 },
        uHasSpec: { value: 0.0 },
        uHasNorm: { value: 0.0 }
      },
      vertexShader: [
        'varying vec2 vUv;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vWorldPos;',
        'varying vec3 vWorldTangent;',
        'varying vec3 vWorldBitangent;',
        'void main() {',
        '  vUv = uv;',
        '  vec3 ln = normalize(normal);',
        '  vWorldNormal = normalize((modelMatrix * vec4(ln, 0.0)).xyz);',
        '  vec3 tang = vec3(ln.z, 0.0, -ln.x);',
        '  float tLen = length(tang);',
        '  if (tLen > 0.001) {',
        '    tang = tang / tLen;',
        '  } else {',
        '    tang = vec3(1.0, 0.0, 0.0);',
        '  }',
        '  vec3 bitang = cross(ln, tang);',
        '  vWorldTangent = normalize((modelMatrix * vec4(tang, 0.0)).xyz);',
        '  vWorldBitangent = normalize((modelMatrix * vec4(bitang, 0.0)).xyz);',
        '  vec4 worldPosition = modelMatrix * vec4(position, 1.0);',
        '  vWorldPos = worldPosition.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * worldPosition;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uDayTex;',
        'uniform sampler2D uNightTex;',
        'uniform sampler2D uSpecTex;',
        'uniform sampler2D uNormTex;',
        'uniform vec3 uSunDir;',
        'uniform float uUseFallback;',
        'uniform float uHasNight;',
        'uniform float uHasSpec;',
        'uniform float uHasNorm;',
        'varying vec2 vUv;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vWorldPos;',
        'varying vec3 vWorldTangent;',
        'varying vec3 vWorldBitangent;',
        'void main() {',
        '  vec3 macroN = normalize(vWorldNormal);',
        '  vec3 N = macroN;',
        '  if (uHasNorm > 0.5) {',
        '    vec3 mapN = texture2D(uNormTex, vUv).xyz * 2.0 - 1.0;',
        '    mapN.xy *= 0.42;',
        '    N = normalize(vWorldTangent * mapN.x + vWorldBitangent * mapN.y + macroN * mapN.z);',
        '  }',
        '  vec3 dayCol = uUseFallback > 0.5 ? vec3(0.09, 0.28, 0.58) : texture2D(uDayTex, vUv).rgb;',
        '  dayCol = pow(max(dayCol, vec3(0.0001)), vec3(2.2));',
        '  vec3 nightCol = uHasNight > 0.5 ? pow(max(texture2D(uNightTex, vUv).rgb, vec3(0.0001)), vec3(2.2)) : vec3(0.0);',
        '  float macroDot = dot(macroN, uSunDir);',
        '  float diff = max(dot(N, uSunDir), 0.0);',
        '  float dayFactor = smoothstep(-0.12, 0.16, macroDot);',
        '  float nightFactor = smoothstep(0.06, -0.18, macroDot);',
        '  vec3 viewDir = normalize(cameraPosition - vWorldPos);',
        '  vec3 halfDir = normalize(uSunDir + viewDir);',
        '  float specMask = uHasSpec > 0.5 ? texture2D(uSpecTex, vUv).r : 0.25;',
        '  float ndh = max(dot(N, halfDir), 0.0001);',
        '  float spec = pow(ndh, 36.0) * specMask * 0.42 * dayFactor;',
        '  float twTerm = (macroDot - 0.01) * 9.0;',
        '  float twilight = exp(-(twTerm * twTerm)) * 0.16;',
        '  vec3 litDay = dayCol * (diff * 1.15 + 0.06) + vec3(0.85, 0.92, 1.0) * spec + vec3(0.95, 0.42, 0.16) * twilight * (0.4 + dayCol.r);',
        '  vec3 darkSide = dayCol * 0.16 + nightCol * vec3(1.15, 0.95, 0.65) * 1.35;',
        '  vec3 finalLin = mix(darkSide, litDay, dayFactor) + nightCol * nightFactor * 0.45 * (1.0 - dayFactor);',
        '  vec3 finalSrgb = pow(max(finalLin, vec3(0.0001)), vec3(1.0 / 2.2));',
        '  gl_FragColor = vec4(finalSrgb, 1.0);',
        '}'
      ].join('\n'),
      transparent: false,
      depthWrite: true,
      depthTest: true
    });

    var earthGeo = new THREE.SphereGeometry(CFG.EARTH_RADIUS, 48, 36);
    earthMesh = new THREE.Mesh(earthGeo, earthShaderMat);
    earthSystemGroup.add(earthMesh);

    fallbackGrid = createFallbackGrid(CFG.EARTH_RADIUS);
    earthMesh.add(fallbackGrid);

    var cloudsGeo = new THREE.SphereGeometry(CFG.CLOUDS_RADIUS, 48, 36);
    var cloudsMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
    });
    cloudsMesh = new THREE.Mesh(cloudsGeo, cloudsMat);
    earthSystemGroup.add(cloudsMesh);

    var atmosGeo = new THREE.SphereGeometry(CFG.ATMOS_RADIUS, 36, 24);
    atmosMat = new THREE.ShaderMaterial({
      uniforms: {
        uSunDir: { value: new THREE.Vector3(1, 0, 0) }
      },
      vertexShader: [
        'varying vec3 vWorldNormal;',
        'varying vec3 vWorldPos;',
        'void main() {',
        '  vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);',
        '  vec4 wp = modelMatrix * vec4(position, 1.0);',
        '  vWorldPos = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uSunDir;',
        'varying vec3 vWorldNormal;',
        'varying vec3 vWorldPos;',
        'void main() {',
        '  vec3 N = normalize(vWorldNormal);',
        '  vec3 V = normalize(cameraPosition - vWorldPos);',
        '  float rimBase = clamp(0.65 - dot(-V, N), 0.0, 1.0);',
        '  float rim = rimBase * rimBase * rimBase;',
        '  float sunBoost = 0.22 + 0.78 * smoothstep(-0.28, 0.45, dot(N, uSunDir));',
        '  vec3 glowCol = vec3(0.28, 0.62, 1.0);',
        '  gl_FragColor = vec4(glowCol * rim * sunBoost * 1.05, rim * sunBoost * 0.70);',
        '}'
      ].join('\n'),
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false
    });
    atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    earthSystemGroup.add(atmosMesh);

    function loadTex(url, isColor, onOk, onErr, texName) {
      loader.load(
        url,
        function (tex) {
          tex.anisotropy = maxAniso;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          if (isColor) {
            tex.encoding = THREE.sRGBEncoding;
          }
          onOk(tex);
          if (typeof onTextureStep === 'function') onTextureStep(true, texName);
        },
        undefined,
        function () {
          if (onErr) onErr();
          if (typeof onTextureStep === 'function') onTextureStep(false, texName);
        }
      );
    }

    loadTex(CFG.TEXTURES.EARTH_DAY, true, function (tex) {
      dayTextureRef = tex;
      earthShaderMat.uniforms.uDayTex.value = tex;
      earthShaderMat.uniforms.uUseFallback.value = 0.0;
      fallbackGrid.visible = false;
      if (SAT.solar && SAT.solar.onEarthTextureReady) {
        SAT.solar.onEarthTextureReady(tex);
      }
    }, function () {
      earthShaderMat.uniforms.uUseFallback.value = 1.0;
      fallbackGrid.visible = false;
    }, 'earth-day');

    loadTex(CFG.TEXTURES.EARTH_NIGHT, true, function (tex) {
      earthShaderMat.uniforms.uNightTex.value = tex;
      earthShaderMat.uniforms.uHasNight.value = 1.0;
    }, null, 'earth-night');

    if (!isMobile) {
      loadTex(CFG.TEXTURES.EARTH_SPECULAR, false, function (tex) {
        earthShaderMat.uniforms.uSpecTex.value = tex;
        earthShaderMat.uniforms.uHasSpec.value = 1.0;
      }, null, 'earth-spec');

      loadTex(CFG.TEXTURES.EARTH_NORMAL, false, function (tex) {
        earthShaderMat.uniforms.uNormTex.value = tex;
        earthShaderMat.uniforms.uHasNorm.value = 1.0;
      }, null, 'earth-norm');
    }

    loadTex(CFG.TEXTURES.EARTH_CLOUDS, true, function (tex) {
      cloudsMat.map = tex;
      cloudsMat.opacity = 0.68;
      cloudsMat.needsUpdate = true;
    }, function () {
      cloudsMesh.visible = false;
    }, 'earth-clouds');

    return earthSystemGroup;
  }

  function updateEarth(simDate, sunDir, deltaSec, timeSpeed) {
    if (!earthMesh) return;
    var gmst = satellite.gstime(simDate);
    if (deltaSec && timeSpeed && timeSpeed > 0) {
      var spinRate = Math.pow(timeSpeed, 0.35);
      visualSpinRad += deltaSec * 0.22 * spinRate;
    }
    earthMesh.rotation.y = gmst + visualSpinRad;

    if (cloudsMesh && cloudsMesh.visible) {
      var drift = ((simDate.getTime() / 1000) % 864000) * -0.000004;
      cloudsMesh.rotation.y = gmst + visualSpinRad * 1.12 + drift;
    }

    earthShaderMat.uniforms.uSunDir.value.copy(sunDir);
    atmosMat.uniforms.uSunDir.value.copy(sunDir);
  }

  function setStarPixelRatio(pr) {
    if (starMat) {
      starMat.uniforms.uPixelRatio.value = pr;
    }
  }

  SAT.earth = {
    createEarth: createEarth,
    updateEarth: updateEarth,
    setStarPixelRatio: setStarPixelRatio,
    getEarthGroup: function () { return earthSystemGroup; },
    getDayTexture: function () { return dayTextureRef; }
  };
})(window.SAT);
