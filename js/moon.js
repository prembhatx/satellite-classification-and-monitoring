/* Moon mesh, inclined orbit, tidal locking, and follow-camera delta helper */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG;
  var PERIOD_SEC = CFG.MOON_PERIOD_DAYS * 86400;
  var J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
  var INC_RAD = THREE.MathUtils.degToRad(CFG.MOON_INCLINATION_DEG);

  var moonOrbitGroup = null;
  var moonMesh = null;
  var moonRing = null;
  var moonVisible = true;
  var moonTextureRef = null;

  var prevPos = new THREE.Vector3();
  var currPos = new THREE.Vector3();
  var deltaPos = new THREE.Vector3();
  var originVec = new THREE.Vector3(0, 0, 0);
  var hasInitializedPos = false;
  var visualOrbitRad = 0;

  function createMoon(earthSystemGroup, renderer, onTextureDone) {
    moonOrbitGroup = new THREE.Group();
    moonOrbitGroup.rotation.z = INC_RAD;
    earthSystemGroup.add(moonOrbitGroup);

    var geo = new THREE.SphereGeometry(CFG.MOON_RADIUS, 36, 24);
    var mat = new THREE.MeshPhongMaterial({
      color: 0xdbe2ec,
      emissive: 0x475569,
      emissiveIntensity: 0.55,
      shininess: 4,
      transparent: false,
      depthWrite: true
    });

    moonMesh = new THREE.Mesh(geo, mat);
    moonOrbitGroup.add(moonMesh);

    var segs = 256;
    var pts = [];
    for (var i = 0; i < segs; i++) {
      var a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(
        Math.cos(a) * CFG.MOON_DISTANCE,
        0,
        -Math.sin(a) * CFG.MOON_DISTANCE
      ));
    }
    var ringGeo = new THREE.BufferGeometry().setFromPoints(pts);
    var ringMat = new THREE.LineBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.48
    });
    moonRing = new THREE.LineLoop(ringGeo, ringMat);
    moonOrbitGroup.add(moonRing);

    var loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      CFG.TEXTURES.MOON,
      function (tex) {
        tex.encoding = THREE.sRGBEncoding;
        if (renderer.capabilities.getMaxAnisotropy) {
          tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        }
        moonTextureRef = tex;
        mat.map = tex;
        mat.emissiveMap = tex;
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 0.28;
        mat.color.setHex(0xffffff);
        mat.needsUpdate = true;
        if (SAT.solar && SAT.solar.onMoonTextureReady) {
          SAT.solar.onMoonTextureReady(tex);
        }
        if (typeof onTextureDone === 'function') onTextureDone(true);
      },
      undefined,
      function () {
        if (typeof onTextureDone === 'function') onTextureDone(false);
      }
    );

    updateMoon(new Date());
    hasInitializedPos = true;
    prevPos.copy(currPos);
  }

  function updateMoon(simDate, deltaSec, timeSpeed) {
    if (!moonMesh) return;

    if (hasInitializedPos) {
      prevPos.copy(currPos);
    }

    var elapsedSec = (simDate.getTime() - J2000_MS) / 1000;
    if (deltaSec && timeSpeed && timeSpeed > 0) {
      var rate = Math.pow(timeSpeed, 0.35);
      visualOrbitRad += (deltaSec / 16) * Math.PI * 2 * rate;
    }
    var angle = 3.8 + (elapsedSec / PERIOD_SEC) * Math.PI * 2 + visualOrbitRad;

    moonMesh.position.set(
      Math.cos(angle) * CFG.MOON_DISTANCE,
      0,
      -Math.sin(angle) * CFG.MOON_DISTANCE
    );

    moonOrbitGroup.updateMatrixWorld(true);
    moonMesh.getWorldPosition(currPos);
    if (moonOrbitGroup.parent) {
      moonOrbitGroup.parent.getWorldPosition(originVec);
    } else {
      originVec.set(0, 0, 0);
    }
    moonMesh.lookAt(originVec);

    if (!hasInitializedPos) {
      prevPos.copy(currPos);
      hasInitializedPos = true;
    }
    deltaPos.subVectors(currPos, prevPos);
  }

  function setVisible(visible) {
    moonVisible = !!visible;
    if (moonOrbitGroup) {
      moonOrbitGroup.visible = moonVisible;
    }
  }

  function getWorldPosition(outVec) {
    return outVec.copy(currPos);
  }

  function getDeltaPosition(outVec) {
    return outVec.copy(deltaPos);
  }

  SAT.moon = {
    createMoon: createMoon,
    updateMoon: updateMoon,
    setVisible: setVisible,
    isVisible: function () { return moonVisible; },
    getTexture: function () { return moonTextureRef; },
    getWorldPosition: getWorldPosition,
    getDeltaPosition: getDeltaPosition
  };
})(window.SAT);
