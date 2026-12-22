/* Single THREE.Points satellite renderer, smooth 20-sat default mode, SGP4 loop & picking */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG;

  var catalog = [];
  var featuredIndices = [];
  var pointsMesh = null;
  var pointsGeo = null;
  var pointsMat = null;

  var posArray = null;
  var colArray = null;
  var sizeArray = null;

  var selectedIndex = -1;
  var orbitFilter = 'ALL';
  var hideOthers = true;
  var featuredOnly = true;
  var showActive = true;
  var showDebris = true;
  var onlyDebrisLike = false;
  var bgCursor = 0;
  var bgInitialized = false;
  var lastSimMs = 0;
  var lastPropagatedSelected = -1;

  var scratchPos = new THREE.Vector3();
  var scratchProj = new THREE.Vector3();
  var scratchCamDir = new THREE.Vector3();
  var scratchEarthPos = new THREE.Vector3();
  var scratchRelCam = new THREE.Vector3();

  function basePointSize() {
    return 2.4;
  }

  function matchesFilter(sat) {
    if (orbitFilter === 'ALL') return true;
    return sat.orbitClass === orbitFilter;
  }

  function isRubbish(sat) {
    return sat.type === 'DEB' || sat.type === 'R/B';
  }

  function buildFeaturedSelection() {
    featuredIndices = [];
    var n = catalog.length;
    if (n === 0) return;

    var maxActive = CFG.PERF.FEATURED_ACTIVE_COUNT || 10;
    var maxRubbish = CFG.PERF.FEATURED_RUBBISH_COUNT || 10;
    var activePicked = 0;
    var rubbishPicked = 0;
    var used = {};

    function addFeatured(idx) {
      if (idx < 0 || idx >= n || used[idx]) return false;
      used[idx] = true;
      catalog[idx].isFeatured = true;
      featuredIndices.push(idx);
      return true;
    }

    for (var clearIdx = 0; clearIdx < n; clearIdx++) {
      catalog[clearIdx].isFeatured = false;
    }

    // 1. Always include ISS (NORAD 25544) first in the 10 Active satellites
    for (var i = 0; i < n && activePicked < maxActive; i++) {
      if (catalog[i].noradId === 25544 || catalog[i].upperName.indexOf('ISS (ZARYA)') !== -1) {
        if (addFeatured(i)) activePicked++;
        break;
      }
    }

    // 2. Include favorite active LEO payloads
    for (var f = 0; f < n && activePicked < maxActive; f++) {
      var sf = catalog[f];
      if (!isRubbish(sf) && sf.isFavorite && sf.orbitClass === 'LEO') {
        if (addFeatured(f)) activePicked++;
      }
    }

    // 3. Fill remaining Active slots with evenly spaced LEO active payloads, then any active
    var leoPay = [];
    var otherPay = [];
    var leoRubbish = [];
    var otherRubbish = [];

    for (var k = 0; k < n; k++) {
      if (used[k]) continue;
      var sk = catalog[k];
      if (isRubbish(sk)) {
        if (sk.orbitClass === 'LEO') leoRubbish.push(k);
        else otherRubbish.push(k);
      } else {
        if (sk.orbitClass === 'LEO') leoPay.push(k);
        else otherPay.push(k);
      }
    }

    if (activePicked < maxActive && leoPay.length > 0) {
      var needPay = maxActive - activePicked;
      var stepPay = Math.max(1, Math.floor(leoPay.length / needPay));
      for (var p = 0; p < leoPay.length && activePicked < maxActive; p += stepPay) {
        if (addFeatured(leoPay[p])) activePicked++;
      }
    }
    for (var p2 = 0; p2 < leoPay.length && activePicked < maxActive; p2++) {
      if (addFeatured(leoPay[p2])) activePicked++;
    }
    for (var p3 = 0; p3 < otherPay.length && activePicked < maxActive; p3++) {
      if (addFeatured(otherPay[p3])) activePicked++;
    }

    // 4. Pick 10 Rubbish (DEB / R/B) evenly spread across LEO debris, then any debris
    if (rubbishPicked < maxRubbish && leoRubbish.length > 0) {
      var stepRub = Math.max(1, Math.floor(leoRubbish.length / maxRubbish));
      for (var r = 0; r < leoRubbish.length && rubbishPicked < maxRubbish; r += stepRub) {
        if (addFeatured(leoRubbish[r])) rubbishPicked++;
      }
    }
    for (var r2 = 0; r2 < leoRubbish.length && rubbishPicked < maxRubbish; r2++) {
      if (addFeatured(leoRubbish[r2])) rubbishPicked++;
    }
    for (var r3 = 0; r3 < otherRubbish.length && rubbishPicked < maxRubbish; r3++) {
      if (addFeatured(otherRubbish[r3])) rubbishPicked++;
    }
  }

  var scratchEciPos = { x: 0, y: 0, z: 0 };
  var scratchEciVel = { x: 0, y: 0, z: 0 };

  function pointSizeForSat(sat, useAi) {
    if (useAi && SAT.ml && SAT.ml.isWarnStatus && SAT.ml.isWarnStatus(sat.noradId)) {
      return basePointSize() * 0.65;
    }
    return basePointSize();
  }

  function applyColorMode() {
    if (!colArray) return;
    var useAi = !!(SAT.ml && SAT.ml.mode === 'ai');
    var sizeChanged = false;

    for (var i = 0; i < catalog.length; i++) {
      var sat = catalog[i];
      var i3 = i * 3;
      if (i === selectedIndex) {
        colArray[i3] = CFG.COLORS.SEL[0];
        colArray[i3 + 1] = CFG.COLORS.SEL[1];
        colArray[i3 + 2] = CFG.COLORS.SEL[2];
      } else if (useAi) {
        var aiCol = SAT.ml.colorFor(sat.noradId);
        colArray[i3] = aiCol[0];
        colArray[i3 + 1] = aiCol[1];
        colArray[i3 + 2] = aiCol[2];
        if (sizeArray && sizeArray[i] > 0.05) {
          var targetAiSize = pointSizeForSat(sat, true);
          if (sizeArray[i] !== targetAiSize) {
            sizeArray[i] = targetAiSize;
            sizeChanged = true;
          }
        }
      } else {
        var typeCol = sat.color || (sat.type === 'DEB' ? CFG.COLORS.DEB : (sat.type === 'R/B' ? CFG.COLORS.RB : CFG.COLORS.PAY));
        colArray[i3] = typeCol[0];
        colArray[i3 + 1] = typeCol[1];
        colArray[i3 + 2] = typeCol[2];
        if (sizeArray && sizeArray[i] > 0.05) {
          var targetTypeSize = basePointSize();
          if (sizeArray[i] !== targetTypeSize) {
            sizeArray[i] = targetTypeSize;
            sizeChanged = true;
          }
        }
      }
    }

    if (pointsGeo) {
      pointsGeo.attributes.aColor.needsUpdate = true;
      if (sizeChanged) {
        pointsGeo.attributes.aSize.needsUpdate = true;
      }
    }
  }

  function refreshPointAppearance() {
    if (!colArray || !sizeArray) return;
    var hasSelected = selectedIndex >= 0 && selectedIndex < catalog.length;
    var effectiveFeaturedOnly = featuredOnly && orbitFilter === 'ALL' && !onlyDebrisLike;
    var useAi = !!(SAT.ml && SAT.ml.mode === 'ai');

    applyColorMode();

    for (var i = 0; i < catalog.length; i++) {
      var sat = catalog[i];

      if (sat.decayed) {
        sizeArray[i] = 0.0;
        continue;
      }

      var aiFilteredOut = onlyDebrisLike && !(SAT.ml && SAT.ml.isDebrisLikePrediction(sat));
      if (aiFilteredOut) {
        sizeArray[i] = 0.0;
        continue;
      }

      if (i === selectedIndex) {
        sizeArray[i] = 4.8;
      } else {
        var rub = isRubbish(sat);
        var categoryHidden = (rub && !showDebris) || (!rub && !showActive);
        if ((hideOthers && hasSelected) || categoryHidden || !matchesFilter(sat) || (effectiveFeaturedOnly && !sat.isFeatured)) {
          sizeArray[i] = 0.0;
        } else {
          sizeArray[i] = pointSizeForSat(sat, useAi);
        }
      }
    }

    if (pointsGeo) {
      pointsGeo.attributes.aSize.needsUpdate = true;
    }
  }

  function propagateIndex(idx, simDate, gmst, updateDetails) {
    var sat = catalog[idx];
    try {
      var p, v;
      if (sat.isCircular && SAT.data && SAT.data.propagateCircularEci) {
        SAT.data.propagateCircularEci(sat, simDate, scratchEciPos, updateDetails ? scratchEciVel : null);
        p = scratchEciPos;
        v = scratchEciVel;
      } else {
        var pv = satellite.propagate(sat.satrec, simDate);
        if (!pv || !pv.position || !pv.velocity || isNaN(pv.position.x) || isNaN(pv.velocity.x)) {
          sat.decayed = true;
          sizeArray[idx] = 0.0;
          return false;
        }
        p = pv.position;
        v = pv.velocity;
      }

      SAT.sun.eciToScene(p.x, p.y, p.z, CFG.KM_TO_UNITS, scratchPos);

      var i3 = idx * 3;
      posArray[i3] = scratchPos.x;
      posArray[i3 + 1] = scratchPos.y;
      posArray[i3 + 2] = scratchPos.z;

      if (sat.decayed) {
        sat.decayed = false;
      }
      sat.propagatedOnce = true;

      if (updateDetails) {
        var geo = satellite.eciToGeodetic(p, gmst);
        sat.altKm = sat.isCircular ? sat.altKmInit : geo.height;
        sat.latDeg = satellite.degreesLat(geo.latitude);
        sat.lonDeg = satellite.degreesLong(geo.longitude);
        sat.speedKmS = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      }
      return true;
    } catch (e) {
      sat.decayed = true;
      sizeArray[idx] = 0.0;
      return false;
    }
  }

  function ensureAllPropagated(simDate) {
    if (bgInitialized || catalog.length === 0) return;
    var gmst = satellite.gstime(simDate);
    for (var i = 0; i < catalog.length; i++) {
      if (!catalog[i].propagatedOnce) {
        propagateIndex(i, simDate, gmst, false);
      }
    }
    bgInitialized = true;
    if (pointsGeo) {
      var posAttr = pointsGeo.attributes.position;
      posAttr.updateRange.offset = 0;
      posAttr.updateRange.count = -1;
      posAttr.needsUpdate = true;
    }
  }

  function buildSatellites(satList, earthSystemGroup, initialDate) {
    if (pointsMesh) {
      earthSystemGroup.remove(pointsMesh);
      pointsGeo.dispose();
      pointsMat.dispose();
    }

    catalog = satList || [];
    var n = catalog.length;
    posArray = new Float32Array(n * 3);
    colArray = new Float32Array(n * 3);
    sizeArray = new Float32Array(n);
    var phaseArray = new Float32Array(n);
    for (var ph = 0; ph < n; ph++) {
      var nid = (catalog[ph] && catalog[ph].noradId) || (ph + 1);
      phaseArray[ph] = ((nid * 1.6180339 + ph * 0.73) % 6.2831853);
    }

    buildFeaturedSelection();

    var gmst = satellite.gstime(initialDate);
    if (!featuredOnly && !hideOthers) {
      for (var i = 0; i < n; i++) {
        propagateIndex(i, initialDate, gmst, false);
      }
      bgInitialized = true;
    } else {
      bgInitialized = false;
      for (var f = 0; f < featuredIndices.length; f++) {
        propagateIndex(featuredIndices[f], initialDate, gmst, false);
      }
    }

    pointsGeo = new THREE.BufferGeometry();
    pointsGeo.setAttribute('position', new THREE.BufferAttribute(posArray, 3));
    pointsGeo.setAttribute('aColor', new THREE.BufferAttribute(colArray, 3));
    pointsGeo.setAttribute('aSize', new THREE.BufferAttribute(sizeArray, 1));
    pointsGeo.setAttribute('aPhase', new THREE.BufferAttribute(phaseArray, 1));

    pointsMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: 1.0 },
        uTime: { value: 0.0 }
      },
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'attribute float aPhase;',
        'uniform float uPixelRatio;',
        'uniform float uTime;',
        'varying vec3 vColor;',
        'varying float vActive;',
        'varying float vBlink;',
        'void main() {',
        '  vColor = aColor;',
        '  vActive = step(0.1, aSize);',
        '  if (aSize <= 0.05) {',
        '    vBlink = 0.0;',
        '    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
        '    gl_PointSize = 0.0;',
        '    return;',
        '  }',
        '  float wave = 0.5 + 0.5 * sin(uTime * 5.2 + aPhase);',
        '  float pulse = wave * wave;',
        '  vBlink = 0.14 + 0.86 * pulse;',
        '  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);',
        '  gl_Position = projectionMatrix * mvPos;',
        '  float distScale = clamp(24.0 / max(1.0, -mvPos.z), 0.78, 1.45);',
        '  gl_PointSize = aSize * distScale * uPixelRatio * (0.76 + 0.44 * pulse);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vColor;',
        'varying float vActive;',
        'varying float vBlink;',
        'void main() {',
        '  if (vActive < 0.5) discard;',
        '  vec2 c = gl_PointCoord - vec2(0.5);',
        '  float r2 = dot(c, c);',
        '  if (r2 > 0.25) discard;',
        '  float alpha = (1.0 - smoothstep(0.16, 0.25, r2)) * vBlink;',
        '  vec3 glowCol = vColor * (0.85 + 0.35 * vBlink);',
        '  gl_FragColor = vec4(glowCol, alpha);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false
    });

    pointsMesh = new THREE.Points(pointsGeo, pointsMat);
    pointsMesh.frustumCulled = false;
    earthSystemGroup.add(pointsMesh);

    selectedIndex = -1;
    bgCursor = 0;
    lastSimMs = initialDate.getTime();
    lastPropagatedSelected = -1;
    refreshPointAppearance();
  }

  function updateSatellites(simDate) {
    if (pointsMat) {
      pointsMat.uniforms.uTime.value = performance.now() * 0.001;
    }
    var n = catalog.length;
    if (n === 0 || !pointsGeo) return;

    var simMs = simDate.getTime();
    var simMoved = Math.abs(simMs - lastSimMs) >= 1;
    lastSimMs = simMs;

    var posAttr = pointsGeo.attributes.position;

    if (hideOthers && selectedIndex >= 0 && selectedIndex < n) {
      if (simMoved || lastPropagatedSelected !== selectedIndex) {
        var gmstSel = satellite.gstime(simDate);
        propagateIndex(selectedIndex, simDate, gmstSel, true);
        posAttr.updateRange.offset = selectedIndex * 3;
        posAttr.updateRange.count = 3;
        posAttr.needsUpdate = true;
        lastPropagatedSelected = selectedIndex;
      }
      return;
    }

    if (featuredOnly && orbitFilter === 'ALL' && !onlyDebrisLike) {
      if (!simMoved && lastPropagatedSelected === selectedIndex) {
        return;
      }
      var gmstFeat = satellite.gstime(simDate);
      var selectedInFeatured = false;
      for (var f = 0; f < featuredIndices.length; f++) {
        var fIdx = featuredIndices[f];
        if (fIdx === selectedIndex) selectedInFeatured = true;
        propagateIndex(fIdx, simDate, gmstFeat, fIdx === selectedIndex);
      }
      if (selectedIndex >= 0 && selectedIndex < n && !selectedInFeatured) {
        propagateIndex(selectedIndex, simDate, gmstFeat, true);
      }
      lastPropagatedSelected = selectedIndex;
      posAttr.updateRange.offset = 0;
      posAttr.updateRange.count = -1;
      posAttr.needsUpdate = true;
      return;
    }

    if (!bgInitialized) {
      ensureAllPropagated(simDate);
    }

    if (!simMoved) {
      return;
    }

    var gmst = satellite.gstime(simDate);
    for (var i = 0; i < n; i++) {
      if (i === selectedIndex || catalog[i].isFavorite || catalog[i].isFeatured) {
        propagateIndex(i, simDate, gmst, i === selectedIndex);
      }
    }

    var divisor = (catalog[0] && catalog[0].isCircular) ? 10 : CFG.PERF.BG_BATCH_DIVISOR;
    var batchCount = Math.max(1, Math.ceil(n / divisor));
    for (var b = 0; b < batchCount; b++) {
      if (bgCursor >= n) bgCursor = 0;
      if (bgCursor !== selectedIndex && !catalog[bgCursor].isFavorite && !catalog[bgCursor].isFeatured) {
        propagateIndex(bgCursor, simDate, gmst, false);
      }
      bgCursor++;
    }

    posAttr.updateRange.offset = 0;
    posAttr.updateRange.count = -1;
    posAttr.needsUpdate = true;
  }

  function selectByIndex(idx, simDate) {
    if (idx < 0 || idx >= catalog.length) {
      selectedIndex = -1;
      lastPropagatedSelected = -1;
      SAT.orbits.clearOrbit();
      if (!featuredOnly && !bgInitialized) {
        ensureAllPropagated(simDate);
      }
      refreshPointAppearance();
      return null;
    }

    selectedIndex = idx;
    var gmst = satellite.gstime(simDate);
    propagateIndex(idx, simDate, gmst, true);
    lastPropagatedSelected = idx;
    if (pointsGeo) {
      var posAttr = pointsGeo.attributes.position;
      posAttr.updateRange.offset = idx * 3;
      posAttr.updateRange.count = 3;
      posAttr.needsUpdate = true;
    }

    refreshPointAppearance();
    SAT.orbits.showOrbit(catalog[idx], simDate);
    return catalog[idx];
  }

  function pickAtScreen(clientX, clientY, width, height, camera, thresholdPx) {
    var n = catalog.length;
    if (n === 0 || !pointsMesh) return -1;

    var bestIdx = -1;
    var bestDistSq = thresholdPx * thresholdPx;
    if (pointsMesh.parent) {
      pointsMesh.parent.getWorldPosition(scratchEarthPos);
    } else {
      scratchEarthPos.set(0, 0, 0);
    }
    scratchRelCam.subVectors(camera.position, scratchEarthPos);
    var camLenSq = scratchRelCam.lengthSq();
    var earthR2 = (CFG.EARTH_RADIUS - 0.03) * (CFG.EARTH_RADIUS - 0.03);

    for (var i = 0; i < n; i++) {
      if (sizeArray[i] <= 0.05) continue;

      var i3 = i * 3;
      scratchPos.set(posArray[i3], posArray[i3 + 1], posArray[i3 + 2]);

      scratchCamDir.subVectors(scratchPos, scratchRelCam);
      var distToSat = scratchCamDir.length();
      if (distToSat < 0.001) continue;
      scratchCamDir.divideScalar(distToSat);

      var tClosest = -scratchRelCam.dot(scratchCamDir);
      if (tClosest > 0 && tClosest < distToSat) {
        var perpSq = camLenSq - tClosest * tClosest;
        if (perpSq < earthR2) continue;
      }

      scratchPos.add(scratchEarthPos);
      scratchProj.copy(scratchPos).project(camera);
      if (scratchProj.z < -1 || scratchProj.z > 1) continue;

      var sx = (scratchProj.x * 0.5 + 0.5) * width;
      var sy = (-scratchProj.y * 0.5 + 0.5) * height;
      var dx = sx - clientX;
      var dy = sy - clientY;
      var d2 = dx * dx + dy * dy;

      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }

    return bestIdx;
  }

  function setOrbitFilter(filterName, simDate) {
    orbitFilter = filterName || 'ALL';
    if (orbitFilter !== 'ALL' && !bgInitialized && simDate) {
      ensureAllPropagated(simDate);
    }
    refreshPointAppearance();
  }

  function setCategoryVisibility(activeVisible, debrisVisible, simDate) {
    showActive = activeVisible !== false;
    showDebris = debrisVisible !== false;
    if ((showActive || showDebris) && !hideOthers && !bgInitialized && simDate) {
      ensureAllPropagated(simDate);
    }
    refreshPointAppearance();
  }

  function setHideOthers(hide, simDate) {
    hideOthers = !!hide;
    if (!hideOthers && (!featuredOnly || orbitFilter !== 'ALL') && !bgInitialized && simDate) {
      ensureAllPropagated(simDate);
    }
    refreshPointAppearance();
  }

  function setFeaturedOnly(onlyFeatured, simDate) {
    featuredOnly = !!onlyFeatured;
    if (!featuredOnly && !hideOthers && !bgInitialized && simDate) {
      ensureAllPropagated(simDate);
    }
    refreshPointAppearance();
  }

  function setDebrisLikeFilter(onlyDebris, simDate) {
    onlyDebrisLike = !!onlyDebris;
    if (onlyDebrisLike && !bgInitialized && simDate) {
      ensureAllPropagated(simDate);
    }
    refreshPointAppearance();
  }

  function setPixelRatio(pr) {
    if (pointsMat) {
      pointsMat.uniforms.uPixelRatio.value = pr;
    }
  }

  function getVisibleSample(maxCount) {
    var limit = maxCount || 24;
    var effectiveFeaturedOnly = featuredOnly && orbitFilter === 'ALL' && !onlyDebrisLike;
    var hasSelected = selectedIndex >= 0 && selectedIndex < catalog.length;
    if (hideOthers && hasSelected) return [];

    var matches = [];
    for (var i = 0; i < catalog.length; i++) {
      var sat = catalog[i];
      if (sat.decayed) continue;
      var rub = isRubbish(sat);
      if ((rub && !showDebris) || (!rub && !showActive)) continue;
      if (onlyDebrisLike && !(SAT.ml && SAT.ml.isDebrisLikePrediction(sat))) continue;
      if (!matchesFilter(sat)) continue;
      if (effectiveFeaturedOnly && !sat.isFeatured) continue;
      matches.push(sat);
    }

    if (matches.length <= limit) return matches;

    var out = [];
    var step = Math.max(1, Math.floor(matches.length / limit));
    for (var j = 0; j < matches.length && out.length < limit; j += step) {
      out.push(matches[j]);
    }
    return out;
  }

  function getStats() {
    var active = 0;
    var debris = 0;
    var unavailable = 0;
    for (var i = 0; i < catalog.length; i++) {
      var sat = catalog[i];
      if (sat.decayed) {
        unavailable++;
      } else if (isRubbish(sat)) {
        debris++;
      } else {
        active++;
      }
    }
    return { total: catalog.length, active: active, debris: debris, unavailable: unavailable };
  }

  function search(query, limit) {
    var q = String(query || '').trim().toUpperCase();
    var maxRes = limit || 35;
    var results = [];
    if (!q) return results;

    for (var i = 0; i < catalog.length; i++) {
      var sat = catalog[i];
      if (sat.upperName.indexOf(q) !== -1 || String(sat.noradId).indexOf(q) !== -1) {
        results.push({ index: i, sat: sat });
        if (results.length >= maxRes) break;
      }
    }
    return results;
  }

  function findIndexByNoradOrName(noradId, nameSub) {
    var upperSub = nameSub ? String(nameSub).toUpperCase() : '';
    for (var i = 0; i < catalog.length; i++) {
      if (noradId && catalog[i].noradId === noradId) return i;
    }
    if (upperSub) {
      for (var j = 0; j < catalog.length; j++) {
        if (catalog[j].upperName.indexOf(upperSub) !== -1) return j;
      }
    }
    return -1;
  }

  function getSelectedPosition(outVec) {
    if (selectedIndex < 0 || selectedIndex >= catalog.length || !posArray) return false;
    var i3 = selectedIndex * 3;
    outVec.set(posArray[i3], posArray[i3 + 1], posArray[i3 + 2]);
    return outVec.lengthSq() > 0.1;
  }

  SAT.satellites = {
    buildSatellites: buildSatellites,
    updateSatellites: updateSatellites,
    selectByIndex: selectByIndex,
    pickAtScreen: pickAtScreen,
    setOrbitFilter: setOrbitFilter,
    setCategoryVisibility: setCategoryVisibility,
    setHideOthers: setHideOthers,
    setFeaturedOnly: setFeaturedOnly,
    setDebrisLikeFilter: setDebrisLikeFilter,
    applyColorMode: applyColorMode,
    setPixelRatio: setPixelRatio,
    getVisibleSample: getVisibleSample,
    getStats: getStats,
    search: search,
    findIndexByNoradOrName: findIndexByNoradOrName,
    getSelectedPosition: getSelectedPosition,
    getSelected: function () { return selectedIndex >= 0 ? catalog[selectedIndex] : null; },
    getSelectedIndex: function () { return selectedIndex; },
    getCatalog: function () { return catalog; }
  };
})(window.SAT);
