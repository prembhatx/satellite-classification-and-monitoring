/* Satellite GP data fetching, in-memory 2h caching, OMM->TLE conversion & fallback */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG;

  var cache = {
    satellites: null,
    records: [],
    updatedAtMs: 0,
    sourceLabel: 'None',
    failedGroups: []
  };

  var ALPHA5 = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZ';

  function formatNoradId(idNum) {
    var n = parseInt(idNum, 10) || 0;
    if (n <= 99999) {
      return String(n).padStart(5, '0');
    }
    var lead = Math.floor(n / 10000);
    if (lead >= 10 && lead < ALPHA5.length) {
      return ALPHA5.charAt(lead) + String(n % 10000).padStart(4, '0');
    }
    return String(n % 100000).padStart(5, '0');
  }

  function tleChecksum(line68) {
    var sum = 0;
    for (var i = 0; i < 68; i++) {
      var ch = line68.charAt(i);
      if (ch >= '0' && ch <= '9') {
        sum += ch.charCodeAt(0) - 48;
      } else if (ch === '-') {
        sum += 1;
      }
    }
    return String(sum % 10);
  }

  function formatExpTle(val) {
    var num = Number(val);
    if (!num || !isFinite(num)) {
      return ' 00000-0';
    }
    var sign = num < 0 ? '-' : ' ';
    var abs = Math.abs(num);
    var exp = Math.floor(Math.log10(abs)) + 1;
    var mant = abs / Math.pow(10, exp);
    var digits = Math.round(mant * 100000);
    if (digits >= 100000) {
      digits = Math.round(digits / 10);
      exp += 1;
    }
    if (exp < -9 || digits === 0) {
      return ' 00000-0';
    }
    if (exp > 9) {
      exp = 9;
    }
    var expSign = exp < 0 ? '-' : '+';
    return sign + String(digits).padStart(5, '0') + expSign + String(Math.abs(exp));
  }

  function formatMeanMotionDot(val) {
    var num = Number(val) || 0;
    var sign = num < 0 ? '-' : ' ';
    var abs = Math.min(Math.abs(num), 0.99999999);
    var frac = Math.round(abs * 1e8);
    return sign + '.' + String(frac).padStart(8, '0');
  }

  function formatIntlDesig(objectId) {
    if (!objectId || typeof objectId !== 'string') {
      return '00000A  ';
    }
    var cleaned = objectId.trim().replace(/^(\d{2})(\d{2})-/, '$2');
    return cleaned.slice(0, 8).padEnd(8, ' ');
  }

  function formatEpochTle(epochStr) {
    var s = String(epochStr || '').trim();
    if (s && !/[zZ]|[+\-]\d{2}:?\d{2}$/.test(s)) {
      s += 'Z';
    }
    var d = new Date(s);
    if (isNaN(d.getTime())) {
      d = new Date();
    }
    var yr = d.getUTCFullYear();
    var yy = String(yr % 100).padStart(2, '0');
    var startOfYear = Date.UTC(yr, 0, 1, 0, 0, 0, 0);
    var doy = (d.getTime() - startOfYear) / 86400000 + 1.0;
    var doyInt = Math.floor(doy);
    var doyFrac = Math.round((doy - doyInt) * 1e8);
    if (doyFrac >= 1e8) {
      doyInt += 1;
      doyFrac = 0;
    }
    return {
      tleEpoch: yy + String(doyInt).padStart(3, '0') + '.' + String(doyFrac).padStart(8, '0'),
      epochMs: d.getTime()
    };
  }

  function normAngle(deg) {
    var v = Number(deg) || 0;
    return ((v % 360) + 360) % 360;
  }

  function ommToSatrec(omm) {
    if (typeof satellite.json2satrec === 'function') {
      try {
        var srNative = satellite.json2satrec(omm);
        if (srNative && !srNative.error) {
          var epochInfoNative = formatEpochTle(omm.EPOCH);
          return { satrec: srNative, epochMs: epochInfoNative.epochMs };
        }
      } catch (e) {
        // Fall through to TLE synthesis
      }
    }

    var idStr = formatNoradId(omm.NORAD_CAT_ID);
    var cls = String(omm.CLASSIFICATION_TYPE || 'U').charAt(0) || 'U';
    var intl = formatIntlDesig(omm.OBJECT_ID);
    var ep = formatEpochTle(omm.EPOCH);
    var nDot = formatMeanMotionDot(omm.MEAN_MOTION_DOT);
    var nDDot = formatExpTle(omm.MEAN_MOTION_DDOT);
    var bstar = formatExpTle(omm.BSTAR);
    var ephType = String(omm.EPHEMERIS_TYPE || '0').charAt(0) || '0';
    var elSet = String(parseInt(omm.ELEMENT_SET_NO, 10) || 999).slice(-4).padStart(4, ' ');

    var l1Body = '1 ' + idStr + cls + ' ' + intl + ' ' + ep.tleEpoch + ' ' + nDot + ' ' + nDDot + ' ' + bstar + ' ' + ephType + ' ' + elSet;
    l1Body = l1Body.slice(0, 68).padEnd(68, ' ');
    var line1 = l1Body + tleChecksum(l1Body);

    var inc = normAngle(omm.INCLINATION).toFixed(4).padStart(8, ' ');
    var raan = normAngle(omm.RA_OF_ASC_NODE).toFixed(4).padStart(8, ' ');
    var eccNum = Math.max(0, Math.min(0.9999999, Number(omm.ECCENTRICITY) || 0));
    var ecc = String(Math.min(9999999, Math.round(eccNum * 1e7))).padStart(7, '0');
    var argp = normAngle(omm.ARG_OF_PERICENTER).toFixed(4).padStart(8, ' ');
    var ma = normAngle(omm.MEAN_ANOMALY).toFixed(4).padStart(8, ' ');
    var mm = Math.max(0.01, Math.min(20, Number(omm.MEAN_MOTION) || 15)).toFixed(8).padStart(11, ' ');
    var rev = String(parseInt(omm.REV_AT_EPOCH, 10) || 0).slice(-5).padStart(5, ' ');

    var l2Body = '2 ' + idStr + ' ' + inc + ' ' + raan + ' ' + ecc + ' ' + argp + ' ' + ma + ' ' + mm + rev;
    l2Body = l2Body.slice(0, 68).padEnd(68, ' ');
    var line2 = l2Body + tleChecksum(l2Body);

    var satrec = satellite.twoline2satrec(line1, line2);
    return { satrec: satrec, epochMs: ep.epochMs };
  }

  function classifyType(name) {
    var upper = name.toUpperCase();
    if (upper.indexOf('DEB') !== -1) return 'DEB';
    if (upper.indexOf('R/B') !== -1) return 'R/B';
    return 'PAY';
  }

  function computeOrbitMeta(meanMotion, eccentricity, groupName, upperName) {
    var n = Math.max(0.05, Number(meanMotion) || 15);
    var e = Math.max(0, Math.min(0.999, Number(eccentricity) || 0));
    var nRadSec = (n * 2 * Math.PI) / 86400;
    var aKm = Math.cbrt(CFG.MU_EARTH / (nRadSec * nRadSec));
    var perigeeKm = aKm * (1 - e) - CFG.EARTH_RADIUS_KM;
    var apogeeKm = aKm * (1 + e) - CFG.EARTH_RADIUS_KM;
    var meanAltKm = aKm - CFG.EARTH_RADIUS_KM;
    var periodMin = 1440 / n;

    var orbitClass = 'LEO';
    if (e >= 0.25) {
      orbitClass = 'HEO';
    } else if (meanAltKm >= 33000 && meanAltKm <= 38500) {
      orbitClass = 'GEO';
    } else if (meanAltKm > 2000 && meanAltKm < 33000) {
      orbitClass = 'MEO';
    }

    var isGnss =
      groupName === 'gps-ops' ||
      groupName === 'galileo' ||
      groupName === 'glo-ops' ||
      groupName === 'beidou' ||
      (orbitClass === 'MEO' && /GPS|NAVSTAR|GALILEO|GLONASS|BEIDOU|GSAT/i.test(upperName));

    return {
      apogeeKm: apogeeKm,
      perigeeKm: perigeeKm,
      periodMin: periodMin,
      orbitClass: orbitClass,
      isGnss: isGnss
    };
  }

  function pickDisplayColor(type, orbitClass, isGnss) {
    if (type === 'DEB') return CFG.COLORS.DEB;
    if (type === 'R/B') return CFG.COLORS.RB;
    if (orbitClass === 'GEO') return CFG.COLORS.GEO;
    if (isGnss) return CFG.COLORS.GNSS;
    return CFG.COLORS.PAY;
  }

  function isFavoriteName(upperName, noradId) {
    if (noradId === 25544 || noradId === 20580 || noradId === 48274) return true;
    if (upperName.indexOf('ISS (ZARYA)') !== -1) return true;
    if (upperName.indexOf('HST') !== -1 || upperName.indexOf('HUBBLE') !== -1) return true;
    if (upperName.indexOf('TIANHE') !== -1 || upperName.indexOf('TIANGONG') !== -1) return true;
    if (upperName === 'STARLINK-1007' || upperName === 'STARLINK-4497') return true;
    return false;
  }

  function buildRecordFromOmm(omm, groupName) {
    try {
      var noradId = parseInt(omm.NORAD_CAT_ID, 10);
      if (!noradId) return null;

      var parsed = ommToSatrec(omm);
      if (!parsed || !parsed.satrec || parsed.satrec.error) return null;

      var name = String(omm.OBJECT_NAME || ('NORAD ' + noradId)).trim();
      var upper = name.toUpperCase();
      var type = classifyType(upper);
      var meta = computeOrbitMeta(omm.MEAN_MOTION, omm.ECCENTRICITY, groupName, upper);

      return {
        noradId: noradId,
        name: name,
        upperName: upper,
        type: type,
        group: groupName,
        satrec: parsed.satrec,
        epochMs: parsed.epochMs,
        inclinationDeg: Number(omm.INCLINATION) || 0,
        eccentricity: Number(omm.ECCENTRICITY) || 0,
        meanMotion: Number(omm.MEAN_MOTION) || 15,
        periodMin: meta.periodMin,
        apogeeKm: meta.apogeeKm,
        perigeeKm: meta.perigeeKm,
        orbitClass: meta.orbitClass,
        isGnss: meta.isGnss,
        color: pickDisplayColor(type, meta.orbitClass, meta.isGnss),
        isFavorite: isFavoriteName(upper, noradId),
        altKm: 0,
        speedKmS: 0,
        latDeg: 0,
        lonDeg: 0,
        decayed: false
      };
    } catch (e) {
      return null;
    }
  }

  function parseTleMmDot(line1) {
    if (!line1 || line1.length < 43) return 0;
    var v = parseFloat(line1.substring(33, 43).trim());
    return isFinite(v) ? v : 0;
  }

  function parseTleBstar(line1) {
    if (!line1 || line1.length < 61) return 0;
    var s = line1.substring(53, 61).trim();
    if (!s || s === '00000-0' || s === '00000+0') return 0;
    var m = s.match(/^([+\-]?)(\d+)([+\-]\d+)$/);
    if (!m) return 0;
    var sign = m[1] === '-' ? -1 : 1;
    var mant = parseFloat('0.' + m[2]);
    var exp = parseInt(m[3], 10);
    var val = sign * mant * Math.pow(10, exp);
    return isFinite(val) ? val : 0;
  }

  function toGpRecord(sat, bstarVal, mmDotVal) {
    return {
      NORAD_CAT_ID: sat.noradId,
      OBJECT_NAME: sat.name,
      MEAN_MOTION: sat.meanMotion,
      ECCENTRICITY: sat.eccentricity,
      BSTAR: bstarVal !== undefined ? bstarVal : (sat.bstar || 0),
      MEAN_MOTION_DOT: mmDotVal !== undefined ? mmDotVal : (sat.meanMotionDot || 0)
    };
  }

  function propagateCircularEci(sat, simDate, outPosKm, outVelKmS) {
    var rKm = sat.radiusKm || (CFG.EARTH_RADIUS_KM + (sat.altKmInit || 550));
    var periodSec = sat.periodSec || (2 * Math.PI * Math.sqrt((rKm * rKm * rKm) / CFG.MU_EARTH));
    var nRadSec = (2 * Math.PI) / periodSec;
    var dtSec = (simDate.getTime() - sat.epochMs) / 1000;
    var u = sat.phaseRad + nRadSec * dtSec;

    var cosU = Math.cos(u);
    var sinU = Math.sin(u);
    var xOrb = rKm * cosU;
    var yOrb = rKm * sinU;

    var cosO = sat.cosRaan;
    var sinO = sat.sinRaan;
    var cosI = sat.cosInc;
    var sinI = sat.sinInc;

    outPosKm.x = cosO * xOrb - sinO * cosI * yOrb;
    outPosKm.y = sinO * xOrb + cosO * cosI * yOrb;
    outPosKm.z = sinI * yOrb;

    if (outVelKmS) {
      var vKmS = nRadSec * rKm;
      var vxOrb = -vKmS * sinU;
      var vyOrb = vKmS * cosU;
      outVelKmS.x = cosO * vxOrb - sinO * cosI * vyOrb;
      outVelKmS.y = sinO * vxOrb + cosO * cosI * vyOrb;
      outVelKmS.z = sinI * vyOrb;
    }
    return true;
  }

  function buildPredictionsCatalog(rawPredictions, refTimeMs) {
    var src = Array.isArray(rawPredictions) ? rawPredictions : window.DEBRIS_PREDICTIONS;
    if (!Array.isArray(src) || src.length === 0) return null;

    var out = [];
    var seen = {};
    var epochMs = refTimeMs || Date.now();
    var DEG2RAD = Math.PI / 180;

    for (var i = 0; i < src.length; i++) {
      var item = src[i];
      if (!item || typeof item !== 'object') continue;
      var noradId = parseInt(item.norad, 10);
      if (!noradId || !isFinite(noradId) || noradId <= 0 || seen[noradId]) continue;
      seen[noradId] = true;

      var name = String(item.name || ('SAT-' + noradId)).trim() || ('SAT-' + noradId);
      var upper = name.toUpperCase();
      var groupName = item.group ? String(item.group) : 'active';
      var rawType = String(item.type || '').toUpperCase();
      var type = (rawType === 'PAY' || rawType === 'DEB' || rawType === 'R/B')
        ? rawType
        : ((groupName.indexOf('debris') !== -1 || upper.indexOf('DEB') !== -1) ? 'DEB' : 'PAY');

      var altKm = Number(item.alt_km);
      if (!isFinite(altKm) || altKm < 140) altKm = 550;
      var incDeg = Number(item.inc_deg);
      if (!isFinite(incDeg)) incDeg = 53.0;
      var raanDeg = Number(item.raan_deg);
      if (!isFinite(raanDeg)) raanDeg = (i * 37) % 360;
      var phaseDeg = Number(item.phase_deg);
      if (!isFinite(phaseDeg)) phaseDeg = (i * 53) % 360;
      var ecc = Number(item.ecc);
      if (!isFinite(ecc) || ecc < 0) ecc = 0;

      var radiusKm = CFG.EARTH_RADIUS_KM + altKm;
      var computedPeriodSec = 2 * Math.PI * Math.sqrt((radiusKm * radiusKm * radiusKm) / CFG.MU_EARTH);
      var periodMin = Number(item.period_min);
      if (!isFinite(periodMin) || periodMin <= 0) {
        periodMin = computedPeriodSec / 60;
      }
      var periodSec = periodMin * 60;
      var meanMotion = 1440 / periodMin;

      var perigeeKm = Number(item.perigee_km);
      if (!isFinite(perigeeKm)) perigeeKm = altKm;
      var apogeeKm = Number(item.apogee_km);
      if (!isFinite(apogeeKm)) apogeeKm = altKm;

      var orbitClass = 'LEO';
      if (ecc >= 0.25) orbitClass = 'HEO';
      else if (altKm >= 33000 && altKm <= 38500) orbitClass = 'GEO';
      else if (altKm > 2000 && altKm < 33000) orbitClass = 'MEO';

      var incRad = incDeg * DEG2RAD;
      var raanRad = raanDeg * DEG2RAD;
      var phaseRad = phaseDeg * DEG2RAD;

      out.push({
        noradId: noradId,
        name: name,
        upperName: upper,
        type: type,
        group: groupName,
        satrec: null,
        isCircular: true,
        epochMs: epochMs,
        radiusKm: radiusKm,
        altKmInit: altKm,
        inclinationDeg: incDeg,
        eccentricity: ecc,
        meanMotion: meanMotion,
        incRad: incRad,
        raanRad: raanRad,
        phaseRad: phaseRad,
        cosInc: Math.cos(incRad),
        sinInc: Math.sin(incRad),
        cosRaan: Math.cos(raanRad),
        sinRaan: Math.sin(raanRad),
        periodMin: periodMin,
        periodSec: periodSec,
        apogeeKm: apogeeKm,
        perigeeKm: perigeeKm,
        orbitClass: orbitClass,
        isGnss: false,
        color: pickDisplayColor(type, orbitClass, false),
        isFavorite: true,
        isFeatured: true,
        altKm: altKm,
        speedKmS: (2 * Math.PI * radiusKm) / periodSec,
        latDeg: 0,
        lonDeg: 0,
        decayed: false
      });
    }

    return out.length > 0 ? out : null;
  }

  function buildFallbackCatalog() {
    var list = window.FALLBACK_TLES || [];
    var out = [];
    var seen = {};
    var starlinkAdded = false;

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      try {
        var satrec = satellite.twoline2satrec(item.line1, item.line2);
        if (!satrec || satrec.error) continue;
        var noradId = parseInt(satrec.satnum, 10) || (90000 + i);
        if (seen[noradId]) continue;
        seen[noradId] = true;

        var name = String(item.name || ('SAT-' + noradId)).trim();
        var upper = name.toUpperCase();
        var type = classifyType(upper);
        var mm = parseFloat(item.line2.substring(52, 63)) || 15;
        var ecc = parseFloat('0.' + item.line2.substring(26, 33).trim()) || 0;
        var inc = parseFloat(item.line2.substring(8, 16)) || 0;
        var bstarVal = parseTleBstar(item.line1);
        var mmDotVal = parseTleMmDot(item.line1);
        var meta = computeOrbitMeta(mm, ecc, item.group || 'fallback', upper);

        var fullYr = satrec.epochyr < 57 ? 2000 + satrec.epochyr : 1900 + satrec.epochyr;
        var epochMs = Date.UTC(fullYr, 0, 1) + (satrec.epochdays - 1) * 86400000;

        var fav = isFavoriteName(upper, noradId);
        if (!starlinkAdded && upper.indexOf('STARLINK') !== -1) {
          fav = true;
          starlinkAdded = true;
        }

        out.push({
          noradId: noradId,
          name: name,
          upperName: upper,
          type: type,
          group: item.group || 'fallback',
          satrec: satrec,
          epochMs: epochMs,
          inclinationDeg: inc,
          eccentricity: ecc,
          meanMotion: mm,
          bstar: bstarVal,
          meanMotionDot: mmDotVal,
          periodMin: meta.periodMin,
          apogeeKm: meta.apogeeKm,
          perigeeKm: meta.perigeeKm,
          orbitClass: meta.orbitClass,
          isGnss: meta.isGnss,
          color: pickDisplayColor(type, meta.orbitClass, meta.isGnss),
          isFavorite: fav,
          altKm: 0,
          speedKmS: 0,
          latDeg: 0,
          lonDeg: 0,
          decayed: false
        });
      } catch (e) {
        // Skip invalid fallback line
      }
    }
    return out;
  }

  function fetchGroup(groupName) {
    var url = CFG.CELESTRAK_URL.replace('{GROUP}', encodeURIComponent(groupName));
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, CFG.FETCH_TIMEOUT_MS) : null;

    return fetch(url, controller ? { signal: controller.signal } : undefined)
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (arr) {
        if (!Array.isArray(arr)) throw new Error('Invalid JSON');
        return { ok: true, group: groupName, records: arr };
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        return { ok: false, group: groupName, error: err && err.message ? err.message : 'Fetch error' };
      });
  }

  var QUICK_GROUPS = [
    'stations',
    'science',
    'gps-ops',
    'cosmos-1408-debris',
    'iridium-33-debris'
  ];

  function fetchSequential(groups, onProgress) {
    var results = [];
    var completed = 0;
    var total = groups.length;
    var chain = Promise.resolve();

    groups.forEach(function (grp) {
      chain = chain.then(function () {
        return fetchGroup(grp).then(function (result) {
          completed++;
          if (typeof onProgress === 'function') {
            onProgress(completed, total, grp, result.ok);
          }
          results.push(result);
        });
      });
    });

    return chain.then(function () { return results; });
  }

  function processGroupResults(results, ensureFallbackExtras) {
    var byId = {};
    var list = [];
    var rawRecords = [];
    var failed = [];
    var successGroups = 0;
    var starlinkFavAssigned = false;

    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      if (!r.ok) {
        if (r.group !== 'noaa') {
          failed.push(r.group);
        }
        continue;
      }
      successGroups++;
      for (var j = 0; j < r.records.length; j++) {
        var omm = r.records[j];
        var id = parseInt(omm.NORAD_CAT_ID, 10);
        if (!id || byId[id]) continue;

        var sat = buildRecordFromOmm(omm, r.group);
        if (!sat) continue;

        if (!starlinkFavAssigned && sat.upperName.indexOf('STARLINK') !== -1) {
          sat.isFavorite = true;
          starlinkFavAssigned = true;
        }

        byId[id] = true;
        list.push(sat);
        rawRecords.push(omm);
      }
    }

    var sourceLabel = 'CelesTrak';
    if (successGroups === 0 || list.length === 0) {
      list = buildFallbackCatalog();
      rawRecords = [];
      for (var fb = 0; fb < list.length; fb++) {
        rawRecords.push(toGpRecord(list[fb]));
      }
      sourceLabel = 'Fallback TLEs';
    } else if (ensureFallbackExtras) {
      var extras = buildFallbackCatalog();
      for (var k = 0; k < extras.length; k++) {
        var ex = extras[k];
        if (!byId[ex.noradId] && (ex.orbitClass === 'GEO' || ex.orbitClass === 'HEO' || ex.type !== 'PAY')) {
          byId[ex.noradId] = true;
          list.push(ex);
          rawRecords.push(toGpRecord(ex));
        }
      }
    }

    return {
      satellites: list,
      rawRecords: rawRecords,
      updatedAtMs: Date.now(),
      sourceLabel: sourceLabel,
      failedGroups: failed
    };
  }

  function loadQuickCatalog(onProgress) {
    return fetchSequential(QUICK_GROUPS, onProgress).then(function (results) {
      var processed = processGroupResults(results, true);
      if (!cache.satellites) {
        cache.satellites = processed.satellites;
        cache.records = processed.rawRecords;
        cache.updatedAtMs = processed.updatedAtMs;
        cache.sourceLabel = processed.sourceLabel;
        cache.failedGroups = processed.failedGroups;
      }
      SAT.data.records = processed.rawRecords;
      return processed;
    });
  }

  var fullPromise = null;

  function loadCatalog(onProgress) {
    var now = Date.now();
    if (cache.satellites && cache.isFull && (now - cache.updatedAtMs) < CFG.CACHE_TTL_MS) {
      SAT.data.records = cache.records || [];
      return Promise.resolve({
        satellites: cache.satellites,
        rawRecords: cache.records || [],
        updatedAtMs: cache.updatedAtMs,
        sourceLabel: cache.sourceLabel,
        failedGroups: cache.failedGroups
      });
    }

    if (fullPromise) return fullPromise;

    fullPromise = fetchSequential(CFG.CELESTRAK_GROUPS, onProgress).then(function (results) {
      var processed = processGroupResults(results);
      cache.satellites = processed.satellites;
      cache.records = processed.rawRecords;
      cache.updatedAtMs = processed.updatedAtMs;
      cache.sourceLabel = processed.sourceLabel;
      cache.failedGroups = processed.failedGroups;
      cache.isFull = true;
      SAT.data.records = processed.rawRecords;
      fullPromise = null;
      return processed;
    }, function (err) {
      fullPromise = null;
      throw err;
    });

    return fullPromise;
  }

  function createCustomSatelliteRecord(opts) {
    var o = opts || {};
    var name = String(o.name || 'CUSTOM-SAT').trim() || 'CUSTOM-SAT';
    var upper = name.toUpperCase();
    var noradId = parseInt(o.noradId, 10) || (98000 + Math.floor(Math.random() * 1900));
    var typeOverride = (o.type === 'DEB' || o.type === 'R/B' || o.type === 'PAY') ? o.type : null;

    var satrec = null;
    var epochMs = Date.now();
    var inc = Number(o.inclinationDeg);
    var ecc = Number(o.eccentricity);
    var mm = Number(o.meanMotion);

    if (o.line1 && o.line2) {
      try {
        satrec = satellite.twoline2satrec(String(o.line1).trim(), String(o.line2).trim());
        if (!satrec || satrec.error) return null;
        noradId = parseInt(satrec.satnum, 10) || noradId;
        mm = parseFloat(String(o.line2).substring(52, 63)) || 15;
        ecc = parseFloat('0.' + String(o.line2).substring(26, 33).trim()) || 0;
        inc = parseFloat(String(o.line2).substring(8, 16)) || 0;
        var fullYr = satrec.epochyr < 57 ? 2000 + satrec.epochyr : 1900 + satrec.epochyr;
        epochMs = Date.UTC(fullYr, 0, 1) + (satrec.epochdays - 1) * 86400000;
      } catch (e) {
        return null;
      }
    } else {
      var altKm = isFinite(Number(o.altKm)) ? Math.max(160, Number(o.altKm)) : 550;
      var aKm = CFG.EARTH_RADIUS_KM + altKm;
      var periodSec = 2 * Math.PI * Math.sqrt((aKm * aKm * aKm) / CFG.MU_EARTH);
      mm = isFinite(mm) && mm > 0 ? mm : (86400 / periodSec);
      inc = isFinite(inc) ? normAngle(inc) : 53.0;
      ecc = isFinite(ecc) ? Math.max(0, Math.min(0.85, ecc)) : 0.0005;
      var raan = isFinite(Number(o.raanDeg)) ? normAngle(Number(o.raanDeg)) : 0;

      var parsed = ommToSatrec({
        NORAD_CAT_ID: noradId,
        OBJECT_NAME: name,
        EPOCH: new Date().toISOString(),
        INCLINATION: inc,
        RA_OF_ASC_NODE: raan,
        ECCENTRICITY: ecc,
        ARG_OF_PERICENTER: 0,
        MEAN_ANOMALY: isFinite(Number(o.meanAnomalyDeg)) ? normAngle(Number(o.meanAnomalyDeg)) : 0,
        MEAN_MOTION: mm,
        MEAN_MOTION_DOT: 0,
        MEAN_MOTION_DDOT: 0,
        BSTAR: 0
      });
      if (!parsed || !parsed.satrec || parsed.satrec.error) return null;
      satrec = parsed.satrec;
      epochMs = parsed.epochMs;
    }

    var bstarCustom = o.line1 ? parseTleBstar(o.line1) : 0;
    var mmDotCustom = o.line1 ? parseTleMmDot(o.line1) : 0;
    var finalType = typeOverride || classifyType(upper);
    var meta = computeOrbitMeta(mm, ecc, 'custom', upper);
    return {
      noradId: noradId,
      name: name,
      upperName: upper,
      type: finalType,
      group: 'custom',
      satrec: satrec,
      epochMs: epochMs,
      inclinationDeg: inc,
      eccentricity: ecc,
      meanMotion: mm,
      bstar: bstarCustom,
      meanMotionDot: mmDotCustom,
      periodMin: meta.periodMin,
      apogeeKm: meta.apogeeKm,
      perigeeKm: meta.perigeeKm,
      orbitClass: meta.orbitClass,
      isGnss: meta.isGnss,
      color: pickDisplayColor(finalType, meta.orbitClass, meta.isGnss),
      isFavorite: true,
      altKm: 0,
      speedKmS: 0,
      latDeg: 0,
      lonDeg: 0,
      decayed: false
    };
  }

  function parseCsvRow(line) {
    var out = [];
    var cur = '';
    var inQuote = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line.charAt(i);
      if (ch === '"') {
        inQuote = !inQuote;
      } else if (ch === ',' && !inQuote) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function parseOptionalNum(rawStr) {
    if (rawStr === undefined || rawStr === null) {
      return { present: false, valid: false, value: NaN };
    }
    var s = String(rawStr).trim();
    if (!s || /^(null|none|na|n\/a|nan|-)$/i.test(s)) {
      return { present: false, valid: false, value: NaN };
    }
    var n = Number(s);
    if (!isFinite(n)) {
      return { present: true, valid: false, value: NaN };
    }
    return { present: true, valid: true, value: n };
  }

  function deterministicPhaseDeg(noradId) {
    var x = (Math.imul(noradId | 0, 2654435761) >>> 0);
    x = ((x >>> 16) ^ x) >>> 0;
    x = Math.imul(x, 0x45d9f3b) >>> 0;
    x = ((x >>> 16) ^ x) >>> 0;
    return (x / 4294967296) * 360;
  }

  function parseEpochMs(epochStr, fallbackMs) {
    var s = String(epochStr || '').trim();
    if (!s) return fallbackMs;
    if (/^\d{10,13}$/.test(s)) {
      var num = Number(s);
      if (isFinite(num) && num > 0) {
        return s.length <= 10 ? num * 1000 : num;
      }
    }
    if (!/[zZ]|[+\-]\d{2}:?\d{2}$/.test(s)) {
      s += 'Z';
    }
    var d = new Date(s);
    return isNaN(d.getTime()) ? fallbackMs : d.getTime();
  }

  function parsePredValue(rawPred, pVal, statusVal) {
    if (statusVal === 'REFUSED' || pVal === null) {
      if (rawPred === undefined || rawPred === null || String(rawPred).trim() === '') return -1;
    }
    var s = String(rawPred === undefined || rawPred === null ? '' : rawPred).trim().toLowerCase();
    if (!s || s === 'null' || s === 'none' || s === 'nan' || s === 'n/a') {
      if (pVal !== null && statusVal !== 'REFUSED') {
        return pVal >= 0.5 ? 1 : 0;
      }
      return -1;
    }
    if (s === '1' || s === 'true' || s === 'debris' || s === 'debris-like') return 1;
    if (s === '0' || s === 'false' || s === 'active' || s === 'active-like') return 0;
    if (s === '-1') return -1;
    var n = Number(s);
    if (n === 1 || n === 0 || n === -1) return n;
    return pVal !== null && statusVal !== 'REFUSED' ? (pVal >= 0.5 ? 1 : 0) : -1;
  }

  function parseCustomCatalogText(text) {
    var normalizedText = String(text || '').replace(/^\uFEFF/, '');
    var lines = normalizedText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    var cleanLines = [];
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (t) cleanLines.push(t);
    }
    if (cleanLines.length === 0) {
      return { satellites: [], predictions: [], skipped: 0 };
    }

    var added = [];
    var predictions = [];
    var modelRows = [];
    var seenNorad = {};
    var skippedCount = 0;
    var nextId = 99000;
    var nowMs = Date.now();
    var DEG2RAD = Math.PI / 180;

    // 1. Check for raw 2-line / 3-line TLE text
    var hasTleLines = false;
    for (var k = 0; k < cleanLines.length; k++) {
      if (/^1 \d{5}/.test(cleanLines[k])) {
        hasTleLines = true;
        break;
      }
    }

    if (hasTleLines) {
      for (var tIdx = 0; tIdx < cleanLines.length; tIdx++) {
        var curLine = cleanLines[tIdx];
        if (/^1 /.test(curLine) && tIdx + 1 < cleanLines.length && /^2 /.test(cleanLines[tIdx + 1])) {
          var prevName = (tIdx > 0 && !/^[12] /.test(cleanLines[tIdx - 1])) ? cleanLines[tIdx - 1] : ('CUSTOM-' + (nextId++));
          var rec = createCustomSatelliteRecord({ name: prevName, line1: curLine, line2: cleanLines[tIdx + 1] });
          if (rec && !seenNorad[rec.noradId]) {
            seenNorad[rec.noradId] = true;
            added.push(rec);
          } else {
            skippedCount++;
          }
          tIdx++;
        }
      }
      return { satellites: added, predictions: predictions, skipped: skippedCount };
    }

    // 2. CSV parsing (TLE CSV or circular orbital + optional AI/label CSV)
    var firstCols = parseCsvRow(cleanLines[0]);
    var lowerCols = firstCols.map(function (c) { return c.toLowerCase(); });
    var knownHeaders = {
      name: true, object_name: true, satellite: true,
      norad_cat_id: true, norad: true, norad_id: true, id: true,
      alt: true, alt_km: true, altitude: true, altitude_km: true,
      inclination: true, inc_deg: true, inc: true,
      ra_of_asc_node: true, raan_deg: true, raan: true,
      eccentricity: true, ecc: true, mean_motion: true,
      bstar: true, mean_motion_dot: true,
      arg_of_pericenter: true, mean_anomaly: true, epoch: true,
      type: true, object_type: true, category: true,
      p_debris: true, p: true, pred: true, status: true,
      label_true: true, breakup_group: true, source_group: true,
      line1: true, tle1: true, tle_line1: true,
      line2: true, tle2: true, tle_line2: true
    };
    var hasHeader = lowerCols.some(function (c) { return !!knownHeaders[c]; });

    var startRow = hasHeader ? 1 : 0;
    var colMap = {};
    if (hasHeader) {
      for (var c = 0; c < lowerCols.length; c++) {
        colMap[lowerCols[c]] = c;
      }
    }

    var requiredModelCols = [
      { key: 'norad_cat_id', label: 'NORAD_CAT_ID' },
      { key: 'mean_motion', label: 'MEAN_MOTION' },
      { key: 'eccentricity', label: 'ECCENTRICITY' },
      { key: 'bstar', label: 'BSTAR' },
      { key: 'mean_motion_dot', label: 'MEAN_MOTION_DOT' }
    ];
    var missingRequired = [];
    for (var reqIdx = 0; reqIdx < requiredModelCols.length; reqIdx++) {
      if (!hasHeader || colMap[requiredModelCols[reqIdx].key] === undefined) {
        missingRequired.push(requiredModelCols[reqIdx].label);
      }
    }
    if (missingRequired.length > 0) {
      return {
        satellites: [],
        predictions: [],
        modelRows: [],
        skipped: 0,
        error: 'Missing required column(s): ' + missingRequired.join(', ')
      };
    }

    var hasNoradCol = hasHeader && (
      colMap.norad_cat_id !== undefined ||
      colMap.norad !== undefined ||
      colMap.norad_id !== undefined ||
      colMap.id !== undefined
    );

    function getCol(cols, names, fallbackIdx) {
      if (hasHeader) {
        for (var m = 0; m < names.length; m++) {
          if (colMap[names[m]] !== undefined) {
            var idxCol = colMap[names[m]];
            return idxCol < cols.length ? cols[idxCol] : '';
          }
        }
        return '';
      }
      return fallbackIdx >= 0 && fallbackIdx < cols.length ? cols[fallbackIdx] : '';
    }

    for (var r = startRow; r < cleanLines.length; r++) {
      var cols = parseCsvRow(cleanLines[r]);
      if (cols.length < 2) {
        skippedCount++;
        continue;
      }

      var line1 = getCol(cols, ['line1', 'tle1', 'tle_line1'], -1);
      var line2 = getCol(cols, ['line2', 'tle2', 'tle_line2'], -1);
      if (!line1 && cols.length >= 3 && /^1 /.test(cols[1]) && /^2 /.test(cols[2])) {
        line1 = cols[1];
        line2 = cols[2];
      }

      if (line1 && line2) {
        var tleName = getCol(cols, ['object_name', 'name', 'satellite'], 0);
        var tleRec = createCustomSatelliteRecord({ name: tleName, line1: line1, line2: line2 });
        if (tleRec && !seenNorad[tleRec.noradId]) {
          seenNorad[tleRec.noradId] = true;
          added.push(tleRec);
        } else {
          skippedCount++;
        }
        continue;
      }

      // NORAD ID validation + deduplication
      var noradId;
      if (hasNoradCol) {
        var noradInfo = parseOptionalNum(getCol(cols, ['norad_cat_id', 'norad', 'norad_id', 'id'], -1));
        if (!noradInfo.valid || Math.floor(noradInfo.value) <= 0) {
          skippedCount++;
          continue;
        }
        noradId = Math.floor(noradInfo.value);
      } else {
        noradId = nextId++;
      }

      if (seenNorad[noradId]) {
        skippedCount++;
        continue;
      }

      var rawMmStr = getCol(cols, ['mean_motion'], -1);
      var rawEccStr = getCol(cols, ['eccentricity'], -1);
      var rawBstarStr = getCol(cols, ['bstar'], -1);
      var rawMmDotStr = getCol(cols, ['mean_motion_dot'], -1);

      var altInfo = parseOptionalNum(getCol(cols, ['alt_km', 'altitude_km', 'alt', 'altitude'], -1));
      var mmInfo = parseOptionalNum(rawMmStr);
      var incInfo = parseOptionalNum(getCol(cols, ['inclination', 'inc_deg', 'inc'], -1));
      var raanInfo = parseOptionalNum(getCol(cols, ['ra_of_asc_node', 'raan_deg', 'raan'], -1));
      var eccInfo = parseOptionalNum(rawEccStr);
      var argpInfo = parseOptionalNum(getCol(cols, ['arg_of_pericenter'], -1));
      var maInfo = parseOptionalNum(getCol(cols, ['mean_anomaly'], -1));

      var hasMm = mmInfo.valid && mmInfo.value > 0 && mmInfo.value <= 30;
      var hasAlt = altInfo.valid && altInfo.value > 0 && altInfo.value <= 500000;
      var orbitValid = hasMm;

      var meanMotion = hasMm ? mmInfo.value : 0;
      var periodMin = hasMm ? (1440 / meanMotion) : 0;
      var periodSec = hasMm ? (86400 / meanMotion) : 0;
      var altKm = 0;
      if (hasMm) {
        if (hasAlt) {
          altKm = Math.max(0, altInfo.value);
        } else {
          var nRadMm = (meanMotion * 2 * Math.PI) / 86400;
          altKm = Math.cbrt(CFG.MU_EARTH / (nRadMm * nRadMm)) - CFG.EARTH_RADIUS_KM;
        }
      }

      var radiusKm = CFG.EARTH_RADIUS_KM + Math.max(0, altKm);
      var incDeg = incInfo.valid ? Math.max(0, Math.min(180, incInfo.value)) : 0;
      var raanDeg = raanInfo.valid ? normAngle(raanInfo.value) : 0;
      var phaseDeg = (argpInfo.valid || maInfo.valid)
        ? normAngle((argpInfo.valid ? argpInfo.value : 0) + (maInfo.valid ? maInfo.value : 0))
        : deterministicPhaseDeg(noradId);
      var ecc = (eccInfo.valid && eccInfo.value >= 0 && eccInfo.value < 1) ? eccInfo.value : 0;
      if (!eccInfo.valid || eccInfo.value < 0 || eccInfo.value >= 1) {
        orbitValid = false;
      }

      var perigeeKm = orbitValid ? (radiusKm * (1 - ecc) - CFG.EARTH_RADIUS_KM) : 0;
      var apogeeKm = orbitValid ? (radiusKm * (1 + ecc) - CFG.EARTH_RADIUS_KM) : 0;

      var orbitClass = 'LEO';
      if (!orbitValid) orbitClass = 'UNKNOWN';
      else if (ecc >= 0.25) orbitClass = 'HEO';
      else if (altKm >= 33000 && altKm <= 38500) orbitClass = 'GEO';
      else if (altKm > 2000 && altKm < 33000) orbitClass = 'MEO';

      var rawName = getCol(cols, ['object_name', 'name', 'satellite'], -1);
      var name = String(rawName || ('SAT-' + noradId)).trim() || ('SAT-' + noradId);
      var upper = name.toUpperCase();

      var breakupGroup = String(getCol(cols, ['breakup_group'], -1) || '').trim();
      var sourceGroup = String(getCol(cols, ['source_group'], -1) || '').trim();

      // TYPE is for display and filters only; never used for prediction
      var typeRaw = String(getCol(cols, ['type', 'object_type', 'category'], -1) || '').toUpperCase();
      var typeVal;
      if (typeRaw.indexOf('DEB') !== -1) typeVal = 'DEB';
      else if (typeRaw.indexOf('R/B') !== -1 || typeRaw.indexOf('ROCKET') !== -1) typeVal = 'R/B';
      else if (typeRaw.indexOf('PAY') !== -1 || typeRaw.indexOf('ACT') !== -1) typeVal = 'PAY';
      else typeVal = classifyType(upper);

      var groupName = breakupGroup || sourceGroup || 'csv';
      var epochMs = parseEpochMs(getCol(cols, ['epoch'], -1), nowMs);

      seenNorad[noradId] = true;

      // Never read P_DEBRIS, PRED, STATUS, TYPE, or name as predictions.
      // Send only required raw orbital values to the model server.
      modelRows.push({
        NORAD_CAT_ID: noradId,
        MEAN_MOTION: rawMmStr === '' ? null : rawMmStr,
        ECCENTRICITY: rawEccStr === '' ? null : rawEccStr,
        BSTAR: rawBstarStr === '' ? null : rawBstarStr,
        MEAN_MOTION_DOT: rawMmDotStr === '' ? null : rawMmDotStr
      });

      var incRad = incDeg * DEG2RAD;
      var raanRad = raanDeg * DEG2RAD;
      var phaseRad = phaseDeg * DEG2RAD;
      var nRadSec = periodSec > 0 ? ((2 * Math.PI) / periodSec) : 0;

      added.push({
        noradId: noradId,
        name: name,
        upperName: upper,
        type: typeVal,
        group: groupName,
        labelTrue: '',
        breakupGroup: breakupGroup,
        sourceGroup: sourceGroup,
        satrec: null,
        isCircular: true,
        epochMs: epochMs,
        radiusKm: radiusKm,
        altKmInit: altKm,
        inclinationDeg: incDeg,
        eccentricity: ecc,
        meanMotion: meanMotion,
        incRad: incRad,
        raanRad: raanRad,
        phaseRad: phaseRad,
        cosInc: Math.cos(incRad),
        sinInc: Math.sin(incRad),
        cosRaan: Math.cos(raanRad),
        sinRaan: Math.sin(raanRad),
        periodMin: periodMin,
        periodSec: periodSec,
        apogeeKm: apogeeKm,
        perigeeKm: perigeeKm,
        orbitClass: orbitClass,
        isGnss: false,
        color: pickDisplayColor(typeVal, orbitClass, false),
        isFavorite: noradId === 25544,
        isFeatured: false,
        altKm: altKm,
        speedKmS: nRadSec * radiusKm,
        latDeg: 0,
        lonDeg: 0,
        decayed: !orbitValid
      });
    }

    return {
      satellites: added,
      predictions: predictions,
      modelRows: modelRows,
      columns: firstCols,
      skipped: skippedCount,
      error: null
    };
  }

  SAT.data = {
    records: [],
    loadQuickCatalog: loadQuickCatalog,
    loadCatalog: loadCatalog,
    buildPredictionsCatalog: buildPredictionsCatalog,
    propagateCircularEci: propagateCircularEci,
    buildFallbackCatalog: buildFallbackCatalog,
    createCustomSatelliteRecord: createCustomSatelliteRecord,
    parseCustomCatalogText: parseCustomCatalogText,
    toGpRecord: toGpRecord,
    getCache: function () { return cache; }
  };
})(window.SAT);
