/* UI wiring: search, time controls, view switchers, checkboxes, modals, info panel, FPS & UTC clock */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var els = {};
  var callbacks = {};
  var noticeTimer = null;
  var lastPanelUpdateSec = 0;
  var tableSort = { key: null, dir: 'desc' };

  function cacheElements() {
    els.topBar = document.getElementById('top-bar');
    els.btnToggleHud = document.getElementById('btn-toggle-hud');
    els.btnUploadCsv = document.getElementById('btn-upload-csv');
    els.csvFileInput = document.getElementById('csv-file-input');
    els.btnDataTable = document.getElementById('btn-data-table');
    els.btnAddSat = document.getElementById('btn-add-sat');
    els.btnResetDefault = document.getElementById('btn-reset-default');

    els.loadingOverlay = document.getElementById('loading-overlay');
    els.loadingStatus = document.getElementById('loading-status');
    els.objectCount = document.getElementById('object-count');
    els.mobileCount = document.getElementById('mobile-count');
    els.utcClock = document.getElementById('utc-clock');
    els.fpsReadout = document.getElementById('fps-readout');
    els.searchInput = document.getElementById('sat-search');
    els.searchClear = document.getElementById('search-clear');
    els.searchResults = document.getElementById('search-results');
    els.statusNotice = document.getElementById('status-notice');

    els.chkIssOnly = document.getElementById('chk-iss-only');
    els.chkShowAll = document.getElementById('chk-show-all');
    els.chkHideOthers = document.getElementById('chk-hide-others');
    els.chkRings = document.getElementById('chk-rings');
    els.chkMoon = document.getElementById('chk-moon');

    els.chkCatDebris = document.getElementById('chk-cat-debris');
    els.chkCatActive = document.getElementById('chk-cat-active');
    els.btnCatIss = document.getElementById('btn-cat-iss');

    els.dataTableModal = document.getElementById('data-table-modal');
    els.tableModalClose = document.getElementById('table-modal-close');
    els.tableModalSub = document.getElementById('table-modal-sub');
    els.tableFilterInput = document.getElementById('table-filter-input');
    els.satTableBody = document.getElementById('sat-table-body');

    els.addSatModal = document.getElementById('add-sat-modal');
    els.addModalClose = document.getElementById('add-modal-close');
    els.addSatCancel = document.getElementById('add-sat-cancel');
    els.addSatForm = document.getElementById('add-sat-form');
    els.addName = document.getElementById('add-name');
    els.addType = document.getElementById('add-type');
    els.addAlt = document.getElementById('add-alt');
    els.addInc = document.getElementById('add-inc');
    els.addRaan = document.getElementById('add-raan');
    els.addEcc = document.getElementById('add-ecc');
    els.addTle1 = document.getElementById('add-tle1');
    els.addTle2 = document.getElementById('add-tle2');

    els.infoPanel = document.getElementById('info-panel');
    els.infoClose = document.getElementById('info-close');
    els.infoName = document.getElementById('info-name');
    els.infoSub = document.getElementById('info-sub');
    els.infoAlt = document.getElementById('info-alt');
    els.infoSpeed = document.getElementById('info-speed');
    els.infoLat = document.getElementById('info-lat');
    els.infoLon = document.getElementById('info-lon');
    els.infoInc = document.getElementById('info-inc');
    els.infoEcc = document.getElementById('info-ecc');
    els.infoPeriod = document.getElementById('info-period');
    els.infoApsis = document.getElementById('info-apsis');
    els.infoClass = document.getElementById('info-class');
    els.infoEpoch = document.getElementById('info-epoch');
    els.infoMlVal = document.getElementById('info-ml-val');
    els.infoMlNote = document.getElementById('info-ml-note');
    els.infoDatasetRow = document.getElementById('info-dataset-row');
    els.infoDatasetVal = document.getElementById('info-dataset-val');
    els.tableHeaders = document.querySelectorAll('#sat-data-table th[data-sort]');

    els.viewBtns = document.querySelectorAll('[data-view]');
    els.speedBtns = document.querySelectorAll('[data-speed]');
    els.orbitBtns = document.querySelectorAll('[data-orbit]');
    els.colorModeBtns = document.querySelectorAll('[data-colormode]');

    els.btnColorAi = document.getElementById('btn-color-ai');
    els.chkDebrisLike = document.getElementById('chk-debris-like');
    els.aiStatus = document.getElementById('ai-status');
    els.aiCounts = document.getElementById('ai-counts');
    els.legendTypeItems = document.getElementById('legend-type-items');
    els.legendAiItems = document.getElementById('legend-ai-items');
  }

  function formatUtcTime(d) {
    var hh = String(d.getUTCHours()).padStart(2, '0');
    var mm = String(d.getUTCMinutes()).padStart(2, '0');
    var ss = String(d.getUTCSeconds()).padStart(2, '0');
    return hh + ':' + mm + ':' + ss + ' UTC';
  }

  function formatEpochAge(epochMs, simDate) {
    var diffH = (simDate.getTime() - epochMs) / 3600000;
    var absH = Math.abs(diffH);
    var sign = diffH < 0 ? '-' : '';
    if (absH >= 24) return sign + (absH / 24).toFixed(1) + ' d';
    if (absH >= 1) return sign + absH.toFixed(1) + ' h';
    return sign + Math.round(absH * 60) + ' m';
  }

  function setActiveButton(nodeList, attr, val) {
    for (var i = 0; i < nodeList.length; i++) {
      var btn = nodeList[i];
      if (btn.getAttribute(attr) === String(val)) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    }
  }

  function renderSearchResults(query) {
    var list = SAT.satellites.search(query, 35);
    els.searchResults.innerHTML = '';

    if (!query.trim()) {
      els.searchResults.classList.remove('open');
      return;
    }

    if (list.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'search-item';
      empty.textContent = 'No matching objects';
      els.searchResults.appendChild(empty);
      els.searchResults.classList.add('open');
      return;
    }

    var frag = document.createDocumentFragment();
    for (var i = 0; i < list.length; i++) {
      (function (item) {
        var row = document.createElement('div');
        row.className = 'search-item';
        row.setAttribute('role', 'option');
        row.tabIndex = 0;

        var nameSpan = document.createElement('span');
        nameSpan.className = 'search-item-name';
        nameSpan.textContent = item.sat.name;

        var metaSpan = document.createElement('span');
        metaSpan.className = 'search-item-meta';
        metaSpan.textContent = item.sat.noradId + ' · ' + item.sat.orbitClass + ' · ' + item.sat.type;

        row.appendChild(nameSpan);
        row.appendChild(metaSpan);

        row.addEventListener('click', function () {
          els.searchResults.classList.remove('open');
          els.searchInput.value = item.sat.name;
          els.searchClear.classList.add('visible');
          if (callbacks.onSelectSatellite) callbacks.onSelectSatellite(item.index);
        });
        frag.appendChild(row);
      })(list[i]);
    }
    els.searchResults.appendChild(frag);
    els.searchResults.classList.add('open');
  }

  function updateTableSortHeaders() {
    if (!els.tableHeaders) return;
    for (var i = 0; i < els.tableHeaders.length; i++) {
      var th = els.tableHeaders[i];
      var key = th.getAttribute('data-sort');
      var ind = th.querySelector('.sort-ind');
      var isActive = tableSort.key === key;
      th.classList.toggle('sort-active', isActive);
      if (ind) {
        ind.textContent = isActive ? (tableSort.dir === 'asc' ? '▲' : '▼') : '';
      }
    }
  }

  function renderDataTable(query) {
    if (!els.satTableBody) return;
    var catalog = SAT.satellites.getCatalog();
    var q = String(query || '').trim().toUpperCase();
    var matched = [];

    for (var i = 0; i < catalog.length; i++) {
      var sat = catalog[i];
      var statusLabel = sat.decayed ? 'Unavailable' : (sat.type === 'PAY' ? 'Active' : sat.type);
      var mlRes = SAT.ml && SAT.ml.get ? SAT.ml.get(sat.noradId) : undefined;
      var mlUnavailable = !mlRes || !!mlRes.unavailable || mlRes.status === 'REFUSED' || mlRes.pred === -1 || mlRes.p === null || typeof mlRes.p !== 'number' || !isFinite(mlRes.p);
      var pNum = mlUnavailable ? null : mlRes.p;
      var predNum = (!mlUnavailable && (mlRes.pred === 1 || mlRes.pred === 0)) ? mlRes.pred : (mlRes ? -1 : null);
      var mlStatus = (mlRes && mlRes.status) ? mlRes.status : 'REFUSED';
      var mlNote = (mlRes && mlRes.note) ? mlRes.note : '';

      if (q) {
        var hay = (
          sat.upperName + ' ' +
          sat.noradId + ' ' +
          sat.orbitClass + ' ' +
          statusLabel + ' ' +
          mlStatus + ' ' +
          (sat.group || '')
        ).toUpperCase();
        if (hay.indexOf(q) === -1) continue;
      }
      matched.push({
        index: i,
        sat: sat,
        statusLabel: statusLabel,
        pNum: pNum,
        predNum: predNum,
        mlStatus: mlStatus,
        mlNote: mlNote,
        mlUnavailable: mlUnavailable
      });
    }

    if (tableSort.key) {
      var sortKey = tableSort.key;
      var dirMul = tableSort.dir === 'asc' ? 1 : -1;
      matched.sort(function (a, b) {
        var va, vb;
        if (sortKey === 'p_debris') {
          if (a.pNum === null && b.pNum === null) return 0;
          if (a.pNum === null) return 1;
          if (b.pNum === null) return -1;
          return (a.pNum - b.pNum) * dirMul;
        }
        if (sortKey === 'pred') {
          if (a.predNum === null && b.predNum === null) return 0;
          if (a.predNum === null) return 1;
          if (b.predNum === null) return -1;
          return (a.predNum - b.predNum) * dirMul;
        }
        if (sortKey === 'status') {
          va = a.mlStatus;
          vb = b.mlStatus;
          return va < vb ? -dirMul : (va > vb ? dirMul : 0);
        }
        if (sortKey === 'norad') return (a.sat.noradId - b.sat.noradId) * dirMul;
        if (sortKey === 'inc') return (a.sat.inclinationDeg - b.sat.inclinationDeg) * dirMul;
        if (sortKey === 'period') return (a.sat.periodMin - b.sat.periodMin) * dirMul;
        if (sortKey === 'apsis') return (a.sat.apogeeKm - b.sat.apogeeKm) * dirMul;
        if (sortKey === 'orbit') {
          va = a.sat.orbitClass;
          vb = b.sat.orbitClass;
          return va < vb ? -dirMul : (va > vb ? dirMul : 0);
        }
        if (sortKey === 'type') {
          va = a.statusLabel;
          vb = b.statusLabel;
          return va < vb ? -dirMul : (va > vb ? dirMul : 0);
        }
        va = a.sat.upperName;
        vb = b.sat.upperName;
        return va < vb ? -dirMul : (va > vb ? dirMul : 0);
      });
    }

    updateTableSortHeaders();

    if (els.tableModalSub) {
      els.tableModalSub.textContent = matched.length.toLocaleString() + ' matching of ' + catalog.length.toLocaleString() + ' objects (click row to focus, click column to sort)';
    }

    els.satTableBody.innerHTML = '';
    var frag = document.createDocumentFragment();
    var maxRows = Math.min(matched.length, 200);

    for (var r = 0; r < maxRows; r++) {
      (function (entry) {
        var s = entry.sat;
        var tr = document.createElement('tr');
        var pText = entry.pNum !== null ? entry.pNum.toFixed(3) : '—';
        var predText = (entry.predNum === 1 || entry.predNum === 0) ? String(entry.predNum) : '—';
        var statusText = (entry.mlUnavailable && entry.mlNote === 'Model valid for LEO only')
          ? 'OUT OF SCOPE'
          : entry.mlStatus;
        var vals = [
          s.name,
          String(s.noradId),
          entry.statusLabel,
          s.orbitClass,
          s.inclinationDeg.toFixed(1) + '°',
          s.periodMin.toFixed(1) + 'm',
          Math.round(s.apogeeKm) + ' / ' + Math.round(s.perigeeKm) + ' km',
          pText,
          predText,
          statusText
        ];
        for (var c = 0; c < vals.length; c++) {
          var td = document.createElement('td');
          td.textContent = vals[c];
          if (c === 9) {
            if (entry.mlNote) td.title = entry.mlNote;
            if (entry.mlStatus === 'WARN') td.className = 'td-status-warn';
            else if (entry.mlStatus === 'REFUSED') td.className = 'td-status-refused';
          }
          tr.appendChild(td);
        }
        tr.addEventListener('click', function () {
          closeDataTable();
          if (callbacks.onSelectSatellite) callbacks.onSelectSatellite(entry.index);
        });
        frag.appendChild(tr);
      })(matched[r]);
    }
    els.satTableBody.appendChild(frag);
  }

  function openDataTable() {
    if (!els.dataTableModal) return;
    if (els.tableFilterInput) els.tableFilterInput.value = '';
    renderDataTable('');
    els.dataTableModal.classList.add('open');
    els.dataTableModal.setAttribute('aria-hidden', 'false');
    if (els.tableFilterInput) els.tableFilterInput.focus();
  }

  function closeDataTable() {
    if (!els.dataTableModal) return;
    els.dataTableModal.classList.remove('open');
    els.dataTableModal.setAttribute('aria-hidden', 'true');
  }

  function openAddSatModal() {
    if (!els.addSatModal) return;
    els.addSatModal.classList.add('open');
    els.addSatModal.setAttribute('aria-hidden', 'false');
    if (els.addName) els.addName.focus();
  }

  function closeAddSatModal() {
    if (!els.addSatModal) return;
    els.addSatModal.classList.remove('open');
    els.addSatModal.setAttribute('aria-hidden', 'true');
  }

  function updateChipActiveClasses() {
    var chips = [els.chkCatDebris, els.chkCatActive];
    for (var i = 0; i < chips.length; i++) {
      var inp = chips[i];
      if (inp && inp.parentElement) {
        inp.parentElement.classList.toggle('active', !!inp.checked);
      }
    }
  }

  function initUI(opts) {
    callbacks = opts || {};
    cacheElements();

    if (els.btnToggleHud && els.topBar) {
      els.btnToggleHud.addEventListener('click', function () {
        var collapsed = els.topBar.classList.toggle('hud-collapsed');
        els.btnToggleHud.setAttribute('aria-expanded', String(!collapsed));
        els.btnToggleHud.innerHTML = collapsed ? '&#9660; Show' : '&#9650; Hide';
      });
    }

    if (els.btnUploadCsv && els.csvFileInput) {
      els.btnUploadCsv.addEventListener('click', function () {
        els.csvFileInput.value = '';
        els.csvFileInput.click();
      });
      els.csvFileInput.addEventListener('change', function () {
        var file = els.csvFileInput.files && els.csvFileInput.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () {
          if (callbacks.onUploadCsvText) {
            callbacks.onUploadCsvText(String(reader.result || ''), file.name);
          }
        };
        reader.readAsText(file);
      });
    }

    if (els.btnDataTable) {
      els.btnDataTable.addEventListener('click', function () {
        if (callbacks.onOpenDataTable) callbacks.onOpenDataTable();
        openDataTable();
      });
    }
    if (els.tableModalClose) els.tableModalClose.addEventListener('click', closeDataTable);
    if (els.dataTableModal) {
      els.dataTableModal.addEventListener('click', function (e) {
        if (e.target === els.dataTableModal) closeDataTable();
      });
    }
    if (els.tableFilterInput) {
      els.tableFilterInput.addEventListener('input', function () {
        renderDataTable(els.tableFilterInput.value);
      });
    }
    if (els.tableHeaders) {
      for (var thIdx = 0; thIdx < els.tableHeaders.length; thIdx++) {
        els.tableHeaders[thIdx].addEventListener('click', function (e) {
          var key = e.currentTarget.getAttribute('data-sort');
          if (!key) return;
          if (tableSort.key === key) {
            tableSort.dir = tableSort.dir === 'desc' ? 'asc' : 'desc';
          } else {
            tableSort.key = key;
            tableSort.dir = (key === 'p_debris' || key === 'pred' || key === 'inc' || key === 'period' || key === 'apsis') ? 'desc' : 'asc';
          }
          renderDataTable(els.tableFilterInput ? els.tableFilterInput.value : '');
        });
      }
    }

    if (els.btnAddSat) els.btnAddSat.addEventListener('click', openAddSatModal);
    if (els.addModalClose) els.addModalClose.addEventListener('click', closeAddSatModal);
    if (els.addSatCancel) els.addSatCancel.addEventListener('click', closeAddSatModal);
    if (els.addSatModal) {
      els.addSatModal.addEventListener('click', function (e) {
        if (e.target === els.addSatModal) closeAddSatModal();
      });
    }
    if (els.addSatForm) {
      els.addSatForm.addEventListener('submit', function (e) {
        e.preventDefault();
        if (callbacks.onAddSatellite) {
          var ok = callbacks.onAddSatellite({
            name: els.addName ? els.addName.value : 'CUSTOM-SAT',
            type: els.addType ? els.addType.value : 'PAY',
            altKm: els.addAlt ? Number(els.addAlt.value) : 550,
            inclinationDeg: els.addInc ? Number(els.addInc.value) : 53,
            raanDeg: els.addRaan ? Number(els.addRaan.value) : 120,
            eccentricity: els.addEcc ? Number(els.addEcc.value) : 0.001,
            line1: els.addTle1 ? els.addTle1.value.trim() : '',
            line2: els.addTle2 ? els.addTle2.value.trim() : ''
          });
          if (ok !== false) closeAddSatModal();
        }
      });
    }

    if (els.btnResetDefault) {
      els.btnResetDefault.addEventListener('click', function () {
        if (callbacks.onResetDefault) callbacks.onResetDefault();
      });
    }

    for (var v = 0; v < els.viewBtns.length; v++) {
      els.viewBtns[v].addEventListener('click', function (e) {
        var view = e.currentTarget.getAttribute('data-view');
        setActiveButton(els.viewBtns, 'data-view', view);
        if (callbacks.onViewChange) callbacks.onViewChange(view);
      });
    }

    for (var s = 0; s < els.speedBtns.length; s++) {
      els.speedBtns[s].addEventListener('click', function (e) {
        var spd = Number(e.currentTarget.getAttribute('data-speed'));
        setActiveButton(els.speedBtns, 'data-speed', spd);
        if (callbacks.onSpeedChange) callbacks.onSpeedChange(spd);
      });
    }

    for (var o = 0; o < els.orbitBtns.length; o++) {
      els.orbitBtns[o].addEventListener('click', function (e) {
        var orb = e.currentTarget.getAttribute('data-orbit');
        setActiveButton(els.orbitBtns, 'data-orbit', orb);
        if (callbacks.onOrbitFilterChange) callbacks.onOrbitFilterChange(orb);
      });
    }

    for (var cm = 0; cm < els.colorModeBtns.length; cm++) {
      els.colorModeBtns[cm].addEventListener('click', function (e) {
        var btn = e.currentTarget;
        if (btn.disabled) return;
        var mode = btn.getAttribute('data-colormode');
        if (callbacks.onColorModeChange) callbacks.onColorModeChange(mode);
      });
    }

    if (els.chkDebrisLike) {
      els.chkDebrisLike.addEventListener('change', function () {
        if (callbacks.onDebrisLikeFilterChange) callbacks.onDebrisLikeFilterChange(els.chkDebrisLike.checked);
      });
    }

    if (els.chkIssOnly) {
      els.chkIssOnly.addEventListener('change', function () {
        if (callbacks.onIssOnlyChange) callbacks.onIssOnlyChange(els.chkIssOnly.checked);
      });
    }

    if (els.chkShowAll) {
      els.chkShowAll.addEventListener('change', function () {
        if (callbacks.onShowAllChange) callbacks.onShowAllChange(els.chkShowAll.checked);
      });
    }

    if (els.chkHideOthers) {
      els.chkHideOthers.addEventListener('change', function () {
        if (callbacks.onHideOthersChange) callbacks.onHideOthersChange(els.chkHideOthers.checked);
      });
    }

    if (els.chkRings) {
      els.chkRings.addEventListener('change', function () {
        if (callbacks.onRingsChange) callbacks.onRingsChange(els.chkRings.checked);
      });
    }

    if (els.chkMoon) {
      els.chkMoon.addEventListener('change', function () {
        if (callbacks.onMoonChange) callbacks.onMoonChange(els.chkMoon.checked);
      });
    }

    if (els.chkCatDebris) {
      els.chkCatDebris.addEventListener('change', function () {
        updateChipActiveClasses();
        if (callbacks.onCategoryChange) callbacks.onCategoryChange('debris', els.chkCatDebris.checked);
      });
    }
    if (els.chkCatActive) {
      els.chkCatActive.addEventListener('change', function () {
        updateChipActiveClasses();
        if (callbacks.onCategoryChange) callbacks.onCategoryChange('active', els.chkCatActive.checked);
      });
    }
    if (els.btnCatIss) {
      els.btnCatIss.addEventListener('click', function () {
        if (callbacks.onFocusIss) callbacks.onFocusIss();
      });
    }

    els.searchInput.addEventListener('input', function () {
      var val = els.searchInput.value;
      if (val) els.searchClear.classList.add('visible');
      else els.searchClear.classList.remove('visible');
      renderSearchResults(val);
    });

    els.searchInput.addEventListener('focus', function () {
      if (callbacks.onSearchFocus) callbacks.onSearchFocus();
      if (els.searchInput.value.trim()) {
        renderSearchResults(els.searchInput.value);
      }
    });

    els.searchClear.addEventListener('click', function () {
      els.searchInput.value = '';
      els.searchClear.classList.remove('visible');
      els.searchResults.classList.remove('open');
      els.searchInput.focus();
    });

    document.addEventListener('click', function (e) {
      if (!els.searchResults.contains(e.target) && e.target !== els.searchInput) {
        els.searchResults.classList.remove('open');
      }
    });

    els.infoClose.addEventListener('click', function () {
      if (callbacks.onCloseInfo) callbacks.onCloseInfo();
    });

    updateChipActiveClasses();
  }

  function showInfoPanel(sat, simDate) {
    if (!sat) {
      hideInfoPanel();
      return;
    }
    document.body.classList.add('panel-open');
    els.infoPanel.classList.add('open');
    els.infoPanel.setAttribute('aria-hidden', 'false');
    updateInfoPanelValues(sat, simDate, true);
  }

  function hideInfoPanel() {
    document.body.classList.remove('panel-open');
    els.infoPanel.classList.remove('open');
    els.infoPanel.setAttribute('aria-hidden', 'true');
  }

  function updateInfoPanelValues(sat, simDate, force) {
    if (!sat) return;
    var nowSec = performance.now() / 1000;
    if (!force && (nowSec - lastPanelUpdateSec) < SAT.CONFIG.PERF.UI_UPDATE_INTERVAL_SEC) {
      return;
    }
    lastPanelUpdateSec = nowSec;

    els.infoName.textContent = sat.name;
    els.infoSub.textContent = 'NORAD ' + sat.noradId + ' · ' + sat.type + ' · ' + sat.group;

    var kmh = sat.speedKmS * 3600;
    els.infoAlt.textContent = sat.altKm.toFixed(1) + ' km';
    els.infoSpeed.textContent = sat.speedKmS.toFixed(2) + ' km/s (' + Math.round(kmh).toLocaleString() + ' km/h)';
    els.infoLat.textContent = sat.latDeg.toFixed(2) + '°';
    els.infoLon.textContent = sat.lonDeg.toFixed(2) + '°';
    els.infoInc.textContent = sat.inclinationDeg.toFixed(2) + '°';
    els.infoEcc.textContent = sat.eccentricity.toFixed(5);
    els.infoPeriod.textContent = sat.periodMin.toFixed(1) + ' min';
    els.infoApsis.textContent = Math.round(sat.apogeeKm).toLocaleString() + ' / ' + Math.round(sat.perigeeKm).toLocaleString() + ' km';
    els.infoClass.textContent = sat.orbitClass;
    els.infoEpoch.textContent = formatEpochAge(sat.epochMs, simDate);

    if (els.infoMlVal && els.infoMlNote) {
      var mlRes = SAT.ml && SAT.ml.get ? SAT.ml.get(sat.noradId) : undefined;
      if (!mlRes || mlRes.unavailable || mlRes.status === 'REFUSED' || mlRes.pred === -1 || mlRes.p === null || typeof mlRes.p !== 'number' || !isFinite(mlRes.p)) {
        els.infoMlVal.textContent = '—';
        els.infoMlVal.style.color = '#94a3b8';
        if (mlRes && mlRes.note) {
          els.infoMlNote.textContent = (mlRes.status === 'REFUSED' && mlRes.note.indexOf('REFUSED') !== 0)
            ? ('REFUSED: ' + mlRes.note)
            : mlRes.note;
          els.infoMlNote.hidden = false;
        } else {
          els.infoMlNote.hidden = true;
          els.infoMlNote.textContent = '';
        }
      } else {
        var pct = Math.round(mlRes.p * 100);
        var label = mlRes.pred === 1 ? 'debris-like' : 'active-like';
        els.infoMlVal.textContent = pct + '% (' + label + ')';
        els.infoMlVal.style.color = mlRes.p >= 0.65 ? '#ef4444' : (mlRes.p >= 0.35 ? '#eab308' : '#22c55e');
        if (mlRes.status === 'WARN') {
          var warnMsg = mlRes.note || 'unreliable';
          els.infoMlNote.textContent = warnMsg.indexOf('WARN') === 0 ? warnMsg : ('WARN: ' + warnMsg);
          els.infoMlNote.hidden = false;
        } else if (mlRes.status === 'REFUSED' && mlRes.note) {
          els.infoMlNote.textContent = 'REFUSED: ' + mlRes.note;
          els.infoMlNote.hidden = false;
        } else {
          els.infoMlNote.hidden = true;
          els.infoMlNote.textContent = '';
        }
      }
    }

    if (els.infoDatasetRow && els.infoDatasetVal) {
      var rawTrue = sat.labelTrue ? String(sat.labelTrue).trim() : '';
      if (rawTrue) {
        var ltLow = rawTrue.toLowerCase();
        var baseLabel = rawTrue;
        if (ltLow === '1' || ltLow === 'true' || ltLow === 'deb' || ltLow === 'debris' || ltLow === 'debris-like') {
          baseLabel = 'debris';
        } else if (ltLow === '0' || ltLow === 'false' || ltLow === 'pay' || ltLow === 'active' || ltLow === 'active-like') {
          baseLabel = 'active';
        }
        var grpDetail = sat.breakupGroup || (baseLabel === 'debris' ? sat.sourceGroup : '');
        if (grpDetail && grpDetail.toLowerCase() !== baseLabel.toLowerCase() && grpDetail.toLowerCase() !== 'none') {
          els.infoDatasetVal.textContent = baseLabel + ' (' + grpDetail + ')';
        } else {
          els.infoDatasetVal.textContent = baseLabel;
        }
        els.infoDatasetRow.hidden = false;
      } else {
        els.infoDatasetRow.hidden = true;
        els.infoDatasetVal.textContent = '--';
      }
    }
  }

  function updateClock(simDate) {
    if (els.utcClock) {
      els.utcClock.textContent = formatUtcTime(simDate);
    }
  }

  function setFpsReadout(fps, pixelRatio) {
    if (els.fpsReadout) {
      els.fpsReadout.textContent = Math.round(fps) + ' FPS · ' + pixelRatio.toFixed(2) + 'x';
    }
  }

  function setObjectCount(count, sourceLabel, updatedAtMs) {
    var d = new Date(updatedAtMs || Date.now());
    var hh = String(d.getUTCHours()).padStart(2, '0');
    var mm = String(d.getUTCMinutes()).padStart(2, '0');
    var msg = count.toLocaleString() + ' objects loaded (' + sourceLabel + ', updated ' + hh + ':' + mm + ' UTC)';
    if (els.objectCount) els.objectCount.textContent = msg;
    if (els.mobileCount) els.mobileCount.textContent = '· ' + count.toLocaleString() + ' objects';
  }

  function setLoadingStatus(text) {
    if (els.loadingStatus) els.loadingStatus.textContent = text;
  }

  function hideLoading() {
    if (els.loadingOverlay) {
      els.loadingOverlay.classList.add('hidden');
    }
  }

  function showNotice(text, durationMs) {
    if (!els.statusNotice) return;
    els.statusNotice.textContent = text;
    els.statusNotice.classList.add('visible');
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (durationMs !== 0) {
      noticeTimer = setTimeout(function () {
        els.statusNotice.classList.remove('visible');
      }, durationMs || 4500);
    }
  }

  function hideNotice() {
    if (!els.statusNotice) return;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    els.statusNotice.classList.remove('visible');
  }

  function syncMoonCheckbox(checked) {
    if (els.chkMoon) els.chkMoon.checked = !!checked;
  }

  function syncHideOthersCheckbox(checked) {
    if (els.chkHideOthers) els.chkHideOthers.checked = !!checked;
  }

  function syncIssOnlyCheckbox(checked) {
    if (els.chkIssOnly) els.chkIssOnly.checked = !!checked;
  }

  function syncShowAllCheckbox(checked) {
    if (els.chkShowAll) els.chkShowAll.checked = !!checked;
  }

  function syncRingsCheckbox(checked) {
    if (els.chkRings) els.chkRings.checked = !!checked;
  }

  function syncCategoryCheckboxes(state) {
    if (state.debris !== undefined && els.chkCatDebris) els.chkCatDebris.checked = !!state.debris;
    if (state.active !== undefined && els.chkCatActive) els.chkCatActive.checked = !!state.active;
    if (state.issSelected !== undefined && els.btnCatIss) els.btnCatIss.classList.toggle('active', !!state.issSelected);
    updateChipActiveClasses();
  }

  function syncViewButtons(view) {
    setActiveButton(els.viewBtns, 'data-view', view);
  }

  function syncSpeedButtons(spd) {
    setActiveButton(els.speedBtns, 'data-speed', spd);
  }

  function syncOrbitButtons(orb) {
    setActiveButton(els.orbitBtns, 'data-orbit', orb);
  }

  function syncDebrisLikeCheckbox(checked) {
    if (els.chkDebrisLike) els.chkDebrisLike.checked = !!checked;
  }

  function syncMlState() {
    var ml = SAT.ml || { mode: 'type', hasPredictions: false, info: 'AI results: not loaded yet' };
    var mode = ml.mode === 'ai' ? 'ai' : 'type';

    if (els.btnColorAi) {
      els.btnColorAi.disabled = false;
    }

    if (els.chkDebrisLike) {
      els.chkDebrisLike.disabled = false;
    }

    if (els.aiStatus) {
      els.aiStatus.textContent = ml.info || 'AI results: not loaded yet';
      els.aiStatus.classList.toggle('is-loaded', !!ml.hasPredictions);
      els.aiStatus.classList.toggle('is-empty', !ml.hasPredictions);
    }

    if (els.aiCounts) {
      var showCounts = !!(ml.hasPredictions && ml.countsText);
      els.aiCounts.hidden = !showCounts;
      els.aiCounts.textContent = showCounts ? ml.countsText : '';
      els.aiCounts.classList.toggle('is-loaded', showCounts);
      els.aiCounts.classList.toggle('is-empty', !showCounts);
    }

    if (els.colorModeBtns) {
      setActiveButton(els.colorModeBtns, 'data-colormode', mode);
    }

    var isAiMode = mode === 'ai';
    if (els.legendTypeItems) els.legendTypeItems.hidden = isAiMode;
    if (els.legendAiItems) els.legendAiItems.hidden = !isAiMode;
  }

  SAT.ui = {
    initUI: initUI,
    showInfoPanel: showInfoPanel,
    hideInfoPanel: hideInfoPanel,
    updateInfoPanelValues: updateInfoPanelValues,
    updateClock: updateClock,
    setFpsReadout: setFpsReadout,
    setObjectCount: setObjectCount,
    setLoadingStatus: setLoadingStatus,
    hideLoading: hideLoading,
    showNotice: showNotice,
    hideNotice: hideNotice,
    syncMoonCheckbox: syncMoonCheckbox,
    syncHideOthersCheckbox: syncHideOthersCheckbox,
    syncIssOnlyCheckbox: syncIssOnlyCheckbox,
    syncShowAllCheckbox: syncShowAllCheckbox,
    syncRingsCheckbox: syncRingsCheckbox,
    syncCategoryCheckboxes: syncCategoryCheckboxes,
    syncViewButtons: syncViewButtons,
    syncSpeedButtons: syncSpeedButtons,
    syncOrbitButtons: syncOrbitButtons,
    syncDebrisLikeCheckbox: syncDebrisLikeCheckbox,
    syncMlState: syncMlState,
    refreshDataTableIfOpen: function () {
      if (els.dataTableModal && els.dataTableModal.classList.contains('open')) {
        renderDataTable(els.tableFilterInput ? els.tableFilterInput.value : '');
      }
    }
  };
})(window.SAT);
