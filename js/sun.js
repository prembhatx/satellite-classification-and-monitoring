/* Astronomical Sun direction in Three.js Y-up coordinates (aligned with ECI) */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var DEG2RAD = Math.PI / 180;

  function getSunDirection(date, outVec) {
    var target = outVec || new THREE.Vector3();

    var jd = date.getTime() / 86400000 + 2440587.5;
    var n = jd - 2451545.0;

    var L = ((280.460 + 0.9856474 * n) % 360 + 360) % 360;
    var gDeg = ((357.528 + 0.9856003 * n) % 360 + 360) % 360;
    var g = gDeg * DEG2RAD;

    var lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG2RAD;
    var eps = (23.439 - 0.0000004 * n) * DEG2RAD;

    var sinLambda = Math.sin(lambda);
    var sxEci = Math.cos(lambda);
    var syEci = Math.cos(eps) * sinLambda;
    var szEci = Math.sin(eps) * sinLambda;

    target.set(sxEci, szEci, -syEci).normalize();
    return target;
  }

  function eciToScene(eciX, eciY, eciZ, scale, outVec) {
    var s = scale === undefined ? 1 : scale;
    outVec.set(eciX * s, eciZ * s, -eciY * s);
    return outVec;
  }

  SAT.sun = {
    getSunDirection: getSunDirection,
    eciToScene: eciToScene
  };
})(window.SAT);
