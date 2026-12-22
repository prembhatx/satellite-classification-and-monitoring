/* Offline AI debris-likeness prediction reader & color mapper (reads CSV or static DEBRIS_PREDICTIONS) */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG || {};

  var ml = {
    results: {},
    mode: 'type',
    threshold: 0.5,
    model: 'HistGB(balanced)',
    count: 0,
    validCount: 0,
    debrisCount: 0,
    activeCount: 0,
    hasPredictions: false,
    info: 'AI results: not loaded yet',
    countsText: ''
  };

  var scratchRgb = [0.392, 0.455, 0.545];

  function isNonLeoNote(note) {
    return /non-LEO/i.test(String(note || ''));
  }

  function normKey(id) {
    if (id === undefined || id === null || id === '') return '';
    var n = parseInt(id, 10);
    return isFinite(n) && n > 0 ? String(n) : String(id).trim();
  }

  function getColors() {
    var cfg = SAT.CONFIG || SAT.config || CFG;
    return cfg.ML_COLORS || {
      ACTIVE:    [0.133, 0.773, 0.369],
      UNCERTAIN: [0.980, 0.800, 0.082],
      DEBRIS:    [0.937, 0.267, 0.267],
      NA:        [0.392, 0.455, 0.545]
    };
  }

  function reload(predictionsOpt, metaOpt) {
    var list = Array.isArray(predictionsOpt)
      ? predictionsOpt
      : (Array.isArray(window.DEBRIS_PREDICTIONS) ? window.DEBRIS_PREDICTIONS : []);
    var meta = (metaOpt && typeof metaOpt === 'object')
      ? metaOpt
      : (window.DEBRIS_META && typeof window.DEBRIS_META === 'object' ? window.DEBRIS_META : {});

    ml.model = meta.model ? String(meta.model) : 'HistGB(balanced)';
    ml.threshold = (typeof meta.threshold === 'number' && isFinite(meta.threshold)) ? meta.threshold : 0.5;
    ml.results = {};

    var uniqueCount = 0;
    var validPCount = 0;
    var debrisCount = 0;
    var activeCount = 0;

    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item || typeof item !== 'object') continue;
      var nKey = normKey(item.norad);
      if (!nKey || ml.results[nKey]) continue;

      var pVal = (typeof item.p === 'number' && isFinite(item.p)) ? Math.max(0, Math.min(1, item.p)) : null;
      var statusRaw = String(item.status || (pVal === null ? 'REFUSED' : 'OK')).trim().toUpperCase();
      var statusVal = 'REFUSED';
      if (statusRaw === 'OK') statusVal = 'OK';
      else if (statusRaw.indexOf('WARN') === 0) statusVal = 'WARN';
      else if (statusRaw.indexOf('REFUS') === 0) statusVal = 'REFUSED';

      var predVal = (item.pred === 1 || item.pred === 0) ? item.pred : -1;

      var noteStr = item.note ? String(item.note).trim() : '';
      var isOutOfScope = statusVal === 'WARN' && isNonLeoNote(noteStr);
      var unavailable = false;

      if (isOutOfScope) {
        pVal = null;
        predVal = -1;
        unavailable = true;
        noteStr = 'Model valid for LEO only';
      } else if (pVal === null || statusVal === 'REFUSED') {
        pVal = null;
        predVal = -1;
        unavailable = true;
      } else if (statusVal === 'WARN' && !noteStr) {
        noteStr = 'unreliable';
      }

      if (!unavailable && pVal !== null) {
        validPCount++;
        if (predVal === 1) debrisCount++;
        else if (predVal === 0) activeCount++;
      }

      ml.results[nKey] = {
        p: pVal,
        pred: predVal,
        status: statusVal,
        note: noteStr,
        unavailable: unavailable
      };
      uniqueCount++;
    }

    ml.count = uniqueCount;
    ml.validCount = validPCount;
    ml.debrisCount = debrisCount;
    ml.activeCount = activeCount;
    ml.hasPredictions = validPCount > 0;
    ml.info = validPCount > 0
      ? ('AI results: ' + validPCount.toLocaleString() + ' objects')
      : 'AI results: not loaded yet';
    ml.countsText = validPCount > 0
      ? ('Debris: ' + debrisCount.toLocaleString() + ' | Active: ' + activeCount.toLocaleString())
      : '';

    return ml;
  }

  function get(id) {
    var key = normKey(id);
    if (!key) return undefined;
    return ml.results[key];
  }

  function colorFor(id) {
    var colors = getColors();
    var res = get(id);
    if (!res || res.unavailable || res.status === 'REFUSED' || res.pred === -1 || res.p === null || typeof res.p !== 'number' || !isFinite(res.p)) {
      return colors.NA;
    }

    var p = Math.max(0, Math.min(1, res.p));
    var c0, c1, t;
    if (p <= 0.5) {
      c0 = colors.ACTIVE;
      c1 = colors.UNCERTAIN;
      t = p * 2.0;
    } else {
      c0 = colors.UNCERTAIN;
      c1 = colors.DEBRIS;
      t = (p - 0.5) * 2.0;
    }
    var r = c0[0] + (c1[0] - c0[0]) * t;
    var g = c0[1] + (c1[1] - c0[1]) * t;
    var b = c0[2] + (c1[2] - c0[2]) * t;

    if (res.status === 'WARN') {
      r *= 0.42;
      g *= 0.42;
      b *= 0.42;
    }

    scratchRgb[0] = r;
    scratchRgb[1] = g;
    scratchRgb[2] = b;
    return scratchRgb;
  }

  function isWarnStatus(id) {
    var res = get(id);
    return !!(res && res.status === 'WARN');
  }

  function isDebrisLikePrediction(sat) {
    if (!sat) return false;
    var res = get(sat.noradId);
    return !!(res && !res.unavailable && res.pred === 1);
  }

  ml.reload = reload;
  ml.get = get;
  ml.colorFor = colorFor;
  ml.isWarnStatus = isWarnStatus;
  ml.isDebrisLikePrediction = isDebrisLikePrediction;

  SAT.ml = ml;
})(window.SAT);
