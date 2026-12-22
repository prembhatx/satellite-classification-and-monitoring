/* Full SGP4 orbit path drawing, single-draw-call group orbits (LEO/MEO/GEO/HEO), and reference rings */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG;
  var parentGroup = null;
  var selectedOrbitLine = null;
  var groupOrbitLines = null;
  var refRingsGroup = null;
  var scratchVec = new THREE.Vector3();

  function createReferenceRings(earthSystemGroup) {
    parentGroup = earthSystemGroup;
    refRingsGroup = new THREE.Group();
    refRingsGroup.visible = false;

    var rings = [
      { altKm: 2000,  color: 0x38bdf8, opacity: 0.28 },
      { altKm: 20200, color: 0x4ade80, opacity: 0.25 },
      { altKm: 35786, color: 0xeab308, opacity: 0.30 }
    ];

    var segs = 180;
    for (var i = 0; i < rings.length; i++) {
      var rUnits = (CFG.EARTH_RADIUS_KM + rings[i].altKm) * CFG.KM_TO_UNITS;
      var pts = [];
      for (var s = 0; s < segs; s++) {
        var a = (s / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rUnits, 0, -Math.sin(a) * rUnits));
      }
      var geo = new THREE.BufferGeometry().setFromPoints(pts);
      var mat = new THREE.LineBasicMaterial({
        color: rings[i].color,
        transparent: true,
        opacity: rings[i].opacity
      });
      refRingsGroup.add(new THREE.LineLoop(geo, mat));
    }

    parentGroup.add(refRingsGroup);
  }

  function clearOrbit() {
    if (selectedOrbitLine) {
      if (selectedOrbitLine.parent) {
        selectedOrbitLine.parent.remove(selectedOrbitLine);
      }
      if (selectedOrbitLine.geometry) selectedOrbitLine.geometry.dispose();
      if (selectedOrbitLine.material) selectedOrbitLine.material.dispose();
      selectedOrbitLine = null;
    }
  }

  function clearGroupOrbits() {
    if (groupOrbitLines) {
      if (groupOrbitLines.parent) {
        groupOrbitLines.parent.remove(groupOrbitLines);
      }
      if (groupOrbitLines.geometry) groupOrbitLines.geometry.dispose();
      if (groupOrbitLines.material) groupOrbitLines.material.dispose();
      groupOrbitLines = null;
    }
  }

  var scratchEci = { x: 0, y: 0, z: 0 };

  function getOrbitSampleScene(sat, sampleDate, outVec) {
    if (sat.isCircular && SAT.data && SAT.data.propagateCircularEci) {
      SAT.data.propagateCircularEci(sat, sampleDate, scratchEci, null);
      SAT.sun.eciToScene(scratchEci.x, scratchEci.y, scratchEci.z, CFG.KM_TO_UNITS, outVec);
      return true;
    }
    if (!sat.satrec) return false;
    var pv = satellite.propagate(sat.satrec, sampleDate);
    if (pv && pv.position && !isNaN(pv.position.x)) {
      SAT.sun.eciToScene(pv.position.x, pv.position.y, pv.position.z, CFG.KM_TO_UNITS, outVec);
      return true;
    }
    return false;
  }

  function showOrbit(sat, simDate) {
    clearOrbit();
    if (!sat || (!sat.satrec && !sat.isCircular) || !parentGroup) return;

    var periodMin = THREE.MathUtils.clamp(sat.periodMin || (1440 / (sat.meanMotion || 15)), 80, 3000);
    var periodMs = periodMin * 60000;
    var steps = sat.orbitClass === 'HEO' ? 360 : 220;

    var points = [];
    var baseMs = simDate.getTime();
    var sampleDate = new Date(baseMs);

    for (var i = 0; i <= steps; i++) {
      var tMs = baseMs + ((i / steps) - 0.5) * periodMs;
      sampleDate.setTime(tMs);
      try {
        if (getOrbitSampleScene(sat, sampleDate, scratchVec)) {
          points.push(scratchVec.x, scratchVec.y, scratchVec.z);
        }
      } catch (e) {
        // Skip invalid sample step
      }
    }

    if (points.length < 6) return;

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    var mat = new THREE.LineBasicMaterial({
      color: 0x22ff66,
      transparent: true,
      opacity: 0.95
    });

    selectedOrbitLine = new THREE.Line(geo, mat);
    parentGroup.add(selectedOrbitLine);
  }

  function showGroupOrbits(satList, simDate, selectedNoradId) {
    clearGroupOrbits();
    if (!satList || satList.length === 0 || !parentGroup) return;

    var positions = [];
    var colors = [];
    var baseMs = simDate.getTime();
    var sampleDate = new Date(baseMs);

    for (var k = 0; k < satList.length; k++) {
      var sat = satList[k];
      if (!sat || (!sat.satrec && !sat.isCircular)) continue;
      if (selectedNoradId && sat.noradId === selectedNoradId) continue;

      var periodMin = THREE.MathUtils.clamp(sat.periodMin || (1440 / (sat.meanMotion || 15)), 80, 3000);
      var periodMs = periodMin * 60000;
      var steps = sat.orbitClass === 'HEO' ? 140 : 96;

      var lineCol = sat.type === 'DEB' ? CFG.COLORS.DEB : (sat.type === 'R/B' ? CFG.COLORS.RB : CFG.COLORS.PAY);
      var cr = lineCol[0];
      var cg = lineCol[1];
      var cb = lineCol[2];

      var prevValid = false;
      var prevX = 0, prevY = 0, prevZ = 0;

      for (var i = 0; i <= steps; i++) {
        var tMs = baseMs + ((i / steps) - 0.5) * periodMs;
        sampleDate.setTime(tMs);
        try {
          if (getOrbitSampleScene(sat, sampleDate, scratchVec)) {
            if (prevValid) {
              positions.push(prevX, prevY, prevZ, scratchVec.x, scratchVec.y, scratchVec.z);
              colors.push(cr, cg, cb, cr, cg, cb);
            }
            prevX = scratchVec.x;
            prevY = scratchVec.y;
            prevZ = scratchVec.z;
            prevValid = true;
          } else {
            prevValid = false;
          }
        } catch (e) {
          prevValid = false;
        }
      }
    }

    if (positions.length < 6) return;

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    var mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      depthWrite: false
    });

    groupOrbitLines = new THREE.LineSegments(geo, mat);
    parentGroup.add(groupOrbitLines);
  }

  function setReferenceRingsVisible(visible) {
    if (refRingsGroup) {
      refRingsGroup.visible = !!visible;
    }
  }

  SAT.orbits = {
    createReferenceRings: createReferenceRings,
    showOrbit: showOrbit,
    clearOrbit: clearOrbit,
    showGroupOrbits: showGroupOrbits,
    clearGroupOrbits: clearGroupOrbits,
    setReferenceRingsVisible: setReferenceRingsVisible
  };
})(window.SAT);
