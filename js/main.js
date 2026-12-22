/* Main entry point: scene, camera, renderer, lights, view tweening, adaptive DPR & render loop */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var CFG = SAT.CONFIG;

  var scene, camera, renderer, controls;
  var sunDirLight, solarPointLight, ambientLight;
  var earthSystemGroup;

  var currentView = 'earth';
  var timeSpeed = CFG.DEFAULT_SPEED;
  var simDate = new Date();
  var lastClockUpdateMs = 0;

  var isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth < 768;
  var initialPR = Math.min(window.devicePixelRatio || 1, isMobile ? CFG.PERF.PR_MAX_MOBILE : CFG.PERF.PR_MAX_DESKTOP);
  var currentPR = initialPR;
  var prCap = initialPR;
  var hasRaisedPR = false;
  var totalRunSec = 0;
  var fpsFrames = 0;
  var fpsWindowSec = 0;
  var currentFps = 60;
  var highFpsSustainSec = 0;
  var prDropCooldownSec = 0;
  var userDeselected = false;
  var isIssOnlyMode = true;
  var catActive = true;
  var catDebris = true;
  var baseCatalogResult = null;
  var customSatellites = [];
  var backendErrorActive = false;
  var backendPollTimer = null;
  var BACKEND_DOWN_MSG = 'Backend not running. Start server.py and upload again.';

  var tween = {
    active: false,
    elapsed: 0,
    duration: CFG.FLY_DURATION_SEC,
    startPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    endTarget: new THREE.Vector3()
  };

  var pointerState = {
    downX: 0,
    downY: 0,
    type: 'mouse'
  };

  var sunDir = new THREE.Vector3(1, 0, 0);
  var earthWorldPos = new THREE.Vector3(0, 0, 0);
  var prevEarthPos = new THREE.Vector3(0, 0, 0);
  var earthDelta = new THREE.Vector3(0, 0, 0);
  var sunOriginVec = new THREE.Vector3(0, 0, 0);
  var moonWorldPos = new THREE.Vector3();
  var moonDelta = new THREE.Vector3();

  function applyPixelRatio(pr) {
    currentPR = pr;
    renderer.setPixelRatio(pr);
    SAT.earth.setStarPixelRatio(pr);
    SAT.satellites.setPixelRatio(pr);
  }

  function deselectSatellite() {
    SAT.satellites.selectByIndex(-1, simDate);
    SAT.ui.hideInfoPanel();
  }

  function refreshVisibleOrbits() {
    var sel = SAT.satellites.getSelected();
    var sample = SAT.satellites.getVisibleSample(24);
    SAT.orbits.showGroupOrbits(sample, simDate, sel ? sel.noradId : 0);
  }

  function startTween(endPosX, endPosY, endPosZ, endTargetX, endTargetY, endTargetZ) {
    tween.active = true;
    tween.elapsed = 0;
    tween.startPos.copy(camera.position);
    tween.startTarget.copy(controls.target);
    tween.endPos.set(endPosX, endPosY, endPosZ);
    tween.endTarget.set(endTargetX, endTargetY, endTargetZ);
  }

  function switchView(view) {
    if (view !== 'earth') {
      deselectSatellite();
    }

    currentView = view;
    SAT.ui.syncViewButtons(view);

    var solarGroup = SAT.solar.getGroup();

    if (view === 'earth') {
      earthSystemGroup.visible = true;
      SAT.solar.setEarthHelioVisible(true);
      SAT.solar.updateEarthHelioSystem(simDate, sunDir, 0, earthWorldPos, sunDir);
      prevEarthPos.copy(earthWorldPos);
      earthSystemGroup.position.copy(earthWorldPos);
      earthSystemGroup.updateMatrixWorld(true);
      if (solarGroup) solarGroup.visible = false;
      ambientLight.color.setHex(0x283655);
      ambientLight.intensity = 0.35;
      sunDirLight.intensity = 1.35;
      solarPointLight.intensity = 0;
      if (currentPR > prCap) applyPixelRatio(prCap);
      controls.minDistance = CFG.CONTROLS_MIN_DIST;
      controls.maxDistance = CFG.CONTROLS_MAX_DIST;
      startTween(
        earthWorldPos.x + CFG.EARTH_CAM_POS.x,
        earthWorldPos.y + CFG.EARTH_CAM_POS.y,
        earthWorldPos.z + CFG.EARTH_CAM_POS.z,
        earthWorldPos.x,
        earthWorldPos.y,
        earthWorldPos.z
      );
    } else if (view === 'moon') {
      earthSystemGroup.visible = true;
      SAT.solar.setEarthHelioVisible(true);
      SAT.solar.updateEarthHelioSystem(simDate, sunDir, 0, earthWorldPos, sunDir);
      prevEarthPos.copy(earthWorldPos);
      earthSystemGroup.position.copy(earthWorldPos);
      earthSystemGroup.updateMatrixWorld(true);
      SAT.moon.updateMoon(simDate);
      if (solarGroup) solarGroup.visible = false;
      ambientLight.color.setHex(0x8aa4cf);
      ambientLight.intensity = 0.45;
      sunDirLight.intensity = 1.35;
      solarPointLight.intensity = 0;
      if (currentPR > prCap) applyPixelRatio(prCap);

      if (!SAT.moon.isVisible()) {
        SAT.moon.setVisible(true);
        SAT.ui.syncMoonCheckbox(true);
      }

      SAT.moon.getWorldPosition(moonWorldPos);
      var moonCamOffset = sunDir.clone().multiplyScalar(5.8);
      moonCamOffset.y += 2.2;
      moonCamOffset.x += 2.2;
      controls.minDistance = 3.2;
      controls.maxDistance = CFG.CONTROLS_MAX_DIST;
      startTween(
        moonWorldPos.x + moonCamOffset.x,
        moonWorldPos.y + moonCamOffset.y,
        moonWorldPos.z + moonCamOffset.z,
        moonWorldPos.x,
        moonWorldPos.y,
        moonWorldPos.z
      );
    } else if (view === 'solar') {
      earthSystemGroup.visible = false;
      SAT.solar.setEarthHelioVisible(false);
      solarGroup = SAT.solar.ensureCreated(scene);
      if (solarGroup) solarGroup.visible = true;
      ambientLight.color.setHex(0xdbe8ff);
      ambientLight.intensity = 0.90;
      sunDirLight.intensity = 0;
      solarPointLight.intensity = 2.2;
      if (!isMobile) {
        var solarPR = Math.min(window.devicePixelRatio || 1, 2.0);
        if (solarPR > currentPR) applyPixelRatio(solarPR);
      }
      controls.minDistance = 14;
      controls.maxDistance = CFG.CONTROLS_MAX_DIST;
      startTween(CFG.SOLAR_CAM_POS.x, CFG.SOLAR_CAM_POS.y, CFG.SOLAR_CAM_POS.z, 0, 0, 0);
    }
  }

  function handleCanvasTap(clientX, clientY, pointerType) {
    if (currentView !== 'earth') return;
    var threshold = pointerType === 'touch' ? CFG.PERF.PICK_RADIUS_TOUCH_PX : CFG.PERF.PICK_RADIUS_MOUSE_PX;
    var idx = SAT.satellites.pickAtScreen(clientX, clientY, window.innerWidth, window.innerHeight, camera, threshold);
    if (idx >= 0) {
      userDeselected = false;
      var sat = SAT.satellites.selectByIndex(idx, simDate);
      SAT.ui.showInfoPanel(sat, simDate);
      var isIss = !!(sat && sat.noradId === 25544);
      if (!isIss) {
        isIssOnlyMode = false;
        SAT.ui.syncIssOnlyCheckbox(false);
      }
      SAT.ui.syncCategoryCheckboxes({ issSelected: isIss });
      refreshVisibleOrbits();
    } else {
      userDeselected = true;
      isIssOnlyMode = false;
      SAT.ui.syncIssOnlyCheckbox(false);
      SAT.ui.syncHideOthersCheckbox(false);
      SAT.ui.syncCategoryCheckboxes({ issSelected: false });
      SAT.satellites.setHideOthers(false, simDate);
      deselectSatellite();
      refreshVisibleOrbits();
    }
  }

  function init() {
    if (typeof THREE === 'undefined' || typeof satellite === 'undefined') {
      var statusEl = document.getElementById('loading-status');
      if (statusEl) statusEl.textContent = 'Failed to load Three.js or satellite.js libraries.';
      return;
    }

    var container = document.getElementById('canvas-container');

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x03060d);

    camera = new THREE.PerspectiveCamera(
      CFG.CAMERA_FOV,
      window.innerWidth / window.innerHeight,
      CFG.CAMERA_NEAR,
      CFG.CAMERA_FAR
    );
    camera.position.set(CFG.EARTH_CAM_POS.x, CFG.EARTH_CAM_POS.y, CFG.EARTH_CAM_POS.z);

    renderer = new THREE.WebGLRenderer({
      antialias: !isMobile,
      powerPreference: isMobile ? 'default' : 'high-performance'
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    renderer.domElement.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
    });

    try {
      var glCtx = renderer.getContext();
      var dbgExt = glCtx && glCtx.getExtension('WEBGL_debug_renderer_info');
      if (dbgExt) {
        var rendStr = String(glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) || '');
        if (/SwiftShader|llvmpipe|softpipe|Software|Microsoft Basic Render/i.test(rendStr)) {
          currentPR = 1.0;
          prCap = 1.0;
        }
      }
    } catch (e) {
      // Ignore debug info errors
    }

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = CFG.CONTROLS_MIN_DIST;
    controls.maxDistance = CFG.CONTROLS_MAX_DIST;
    controls.addEventListener('start', function () {
      tween.active = false;
    });

    ambientLight = new THREE.AmbientLight(0x283655, 0.35);
    scene.add(ambientLight);

    sunDirLight = new THREE.DirectionalLight(0xfff8eb, 1.35);
    scene.add(sunDirLight);
    scene.add(sunDirLight.target);

    solarPointLight = new THREE.PointLight(0xfff5de, 0, 1200, 0.25);
    solarPointLight.position.set(0, 0, 0);
    scene.add(solarPointLight);

    var texturesDone = 0;
    var totalTextures = 6;
    var loadingHidden = false;

    function markLoadingDone() {
      if (loadingHidden) return;
      loadingHidden = true;
      SAT.ui.hideLoading();
    }

    var safetyTimer = setTimeout(markLoadingDone, CFG.PERF.LOADING_SAFETY_MS);

    function onTextureStep(ok, texName) {
      texturesDone++;
      SAT.ui.setLoadingStatus('Loading textures (' + texturesDone + '/' + totalTextures + ')...');
      if (texName === 'earth-day' || texturesDone >= totalTextures) {
        clearTimeout(safetyTimer);
        markLoadingDone();
      }
    }

    earthSystemGroup = SAT.earth.createEarth(scene, renderer, onTextureStep);
    SAT.moon.createMoon(earthSystemGroup, renderer, onTextureStep);
    SAT.orbits.createReferenceRings(earthSystemGroup);
    SAT.solar.createEarthHelioSystem(scene);

    SAT.sun.getSunDirection(simDate, sunDir);
    SAT.solar.updateEarthHelioSystem(simDate, sunDir, 0, earthWorldPos, sunDir);
    prevEarthPos.copy(earthWorldPos);
    earthSystemGroup.position.copy(earthWorldPos);
    earthSystemGroup.updateMatrixWorld(true);
    sunDirLight.target.position.copy(earthWorldPos);
    sunDirLight.position.copy(earthWorldPos).addScaledVector(sunDir, 120);
    SAT.earth.updateEarth(simDate, sunDir);
    SAT.moon.updateMoon(simDate);
    camera.position.set(
      earthWorldPos.x + CFG.EARTH_CAM_POS.x,
      earthWorldPos.y + CFG.EARTH_CAM_POS.y,
      earthWorldPos.z + CFG.EARTH_CAM_POS.z
    );
    controls.target.copy(earthWorldPos);
    controls.update();

    applyPixelRatio(currentPR);

    function applyCatalogResult(result, keepCustom) {
      var prevSat = SAT.satellites.getSelected();
      var targetNorad = prevSat ? prevSat.noradId : 25544;
      var targetName = prevSat ? prevSat.name : 'ISS (ZARYA)';

      var combined = result.satellites.slice();
      if (keepCustom && customSatellites.length > 0) {
        for (var c = 0; c < customSatellites.length; c++) {
          combined.push(customSatellites[c]);
        }
      }

      SAT.satellites.buildSatellites(combined, earthSystemGroup, simDate);
      applyPixelRatio(currentPR);
      SAT.ui.setObjectCount(combined.length, result.sourceLabel, result.updatedAtMs);

      if (!userDeselected && currentView === 'earth') {
        var nextIdx = SAT.satellites.findIndexByNoradOrName(targetNorad, targetName);
        if (nextIdx >= 0) {
          var selected = SAT.satellites.selectByIndex(nextIdx, simDate);
          SAT.ui.showInfoPanel(selected, simDate);
        }
      }
      SAT.ui.refreshDataTableIfOpen();
      refreshVisibleOrbits();
    }

    function getInitialCatalogResult() {
      var predList = SAT.data.buildPredictionsCatalog(window.DEBRIS_PREDICTIONS, simDate.getTime());
      if (predList && predList.length > 0) {
        return {
          satellites: predList,
          sourceLabel: 'AI dataset',
          updatedAtMs: Date.now(),
          failedGroups: []
        };
      }
      return {
        satellites: SAT.data.buildFallbackCatalog(),
        sourceLabel: 'Fallback TLEs',
        updatedAtMs: Date.now(),
        failedGroups: []
      };
    }

    function selectIssAndFocus(flyTo) {
      userDeselected = false;
      if (currentView !== 'earth') {
        switchView('earth');
      }
      var issIdx = SAT.satellites.findIndexByNoradOrName(25544, 'ISS (ZARYA)');
      if (issIdx >= 0) {
        var issSat = SAT.satellites.selectByIndex(issIdx, simDate);
        SAT.ui.showInfoPanel(issSat, simDate);
        SAT.ui.syncCategoryCheckboxes({ issSelected: true });
        if (flyTo) {
          var issPos = new THREE.Vector3();
          if (SAT.satellites.getSelectedPosition(issPos)) {
            issPos.normalize().multiplyScalar(23.5);
            issPos.y += 5.5;
            issPos.normalize().multiplyScalar(24.5);
            startTween(
              earthWorldPos.x + issPos.x,
              earthWorldPos.y + issPos.y,
              earthWorldPos.z + issPos.z,
              earthWorldPos.x,
              earthWorldPos.y,
              earthWorldPos.z
            );
          }
        }
      }
    }

    function enterIssOnlyMode(flyTo) {
      isIssOnlyMode = true;
      catActive = true;
      catDebris = true;
      selectIssAndFocus(flyTo);
      SAT.satellites.setCategoryVisibility(true, true, simDate);
      SAT.satellites.setHideOthers(true, simDate);
      SAT.ui.syncIssOnlyCheckbox(true);
      SAT.ui.syncHideOthersCheckbox(true);
      SAT.ui.syncCategoryCheckboxes({ debris: false, active: false, issSelected: true });
      refreshVisibleOrbits();
    }

    function exitIssOnlyAndRevealAll(checkShowAllBox) {
      isIssOnlyMode = false;
      userDeselected = false;
      catActive = true;
      catDebris = true;
      SAT.ui.syncIssOnlyCheckbox(false);
      SAT.ui.syncHideOthersCheckbox(false);
      if (checkShowAllBox) SAT.ui.syncShowAllCheckbox(true);
      SAT.satellites.setHideOthers(false, simDate);
      SAT.satellites.setFeaturedOnly(false, simDate);
      SAT.satellites.setCategoryVisibility(true, true, simDate);
      var sel = SAT.satellites.getSelected();
      SAT.ui.syncCategoryCheckboxes({
        debris: true,
        active: true,
        issSelected: !!(sel && sel.noradId === 25544)
      });
      refreshVisibleOrbits();
    }

    function replaceCatalogWithCsv(parsed, filename, metaOpt) {
      var list = parsed && Array.isArray(parsed.satellites) ? parsed.satellites : [];
      var preds = parsed && Array.isArray(parsed.predictions) ? parsed.predictions : [];
      var skipped = (parsed && parsed.skipped) ? parsed.skipped : 0;
      if (list.length === 0) return;

      customSatellites = [];
      if (SAT.ml && SAT.ml.reload) {
        SAT.ml.reload(preds, metaOpt || { model: 'HistGB(balanced)', threshold: 0.5 });
      }

      isIssOnlyMode = false;
      userDeselected = true;
      catActive = true;
      catDebris = true;

      if (currentView !== 'earth') {
        switchView('earth');
      }

      SAT.ui.hideInfoPanel();
      SAT.orbits.clearOrbit();
      SAT.satellites.setDebrisLikeFilter(false, simDate);
      SAT.ui.syncDebrisLikeCheckbox(false);
      SAT.satellites.setHideOthers(false, simDate);
      SAT.satellites.setFeaturedOnly(false, simDate);
      SAT.satellites.setCategoryVisibility(true, true, simDate);

      SAT.satellites.buildSatellites(list, earthSystemGroup, simDate);
      applyPixelRatio(currentPR);
      SAT.ui.setObjectCount(list.length, 'CSV', Date.now());

      SAT.ui.syncIssOnlyCheckbox(false);
      SAT.ui.syncHideOthersCheckbox(false);
      SAT.ui.syncShowAllCheckbox(true);
      SAT.ui.syncCategoryCheckboxes({ debris: true, active: true, issSelected: false });
      SAT.ui.syncMlState();
      SAT.ui.refreshDataTableIfOpen();
      refreshVisibleOrbits();

      var msg = 'Loaded ' + list.length.toLocaleString() + ' objects from ' + filename;
      if (skipped > 0) {
        msg += ' (' + skipped.toLocaleString() + (skipped === 1 ? ' row skipped)' : ' rows skipped)');
      }
      SAT.ui.showNotice(msg, 4500);
    }

    function appendAndSelectCustom(newRecords, sourceLabel) {
      if (!newRecords || newRecords.length === 0) return;
      for (var i = 0; i < newRecords.length; i++) {
        customSatellites.push(newRecords[i]);
      }
      var curList = SAT.satellites.getCatalog().slice();
      for (var j = 0; j < newRecords.length; j++) {
        curList.push(newRecords[j]);
      }
      SAT.satellites.buildSatellites(curList, earthSystemGroup, simDate);
      applyPixelRatio(currentPR);
      SAT.ui.setObjectCount(curList.length, sourceLabel, Date.now());
      exitIssOnlyAndRevealAll(false);

      var firstRec = newRecords[0];
      var idx = SAT.satellites.findIndexByNoradOrName(firstRec.noradId, firstRec.name);
      if (idx >= 0) {
        if (currentView !== 'earth') switchView('earth');
        var selSat = SAT.satellites.selectByIndex(idx, simDate);
        SAT.ui.showInfoPanel(selSat, simDate);
        SAT.ui.syncCategoryCheckboxes({ issSelected: selSat && selSat.noradId === 25544 });
      }
      SAT.ui.refreshDataTableIfOpen();
      refreshVisibleOrbits();
    }

    SAT.ui.initUI({
      onViewChange: switchView,
      onSpeedChange: function (spd) {
        timeSpeed = spd;
      },
      onOrbitFilterChange: function (orb) {
        if (isIssOnlyMode && orb !== 'ALL') {
          exitIssOnlyAndRevealAll(false);
        }
        SAT.satellites.setOrbitFilter(orb, simDate);
        refreshVisibleOrbits();
      },
      onColorModeChange: function (mode) {
        if (!SAT.ml) return;
        SAT.ml.mode = (mode === 'ai') ? 'ai' : 'type';
        if (SAT.ml.mode === 'ai' && isIssOnlyMode) {
          exitIssOnlyAndRevealAll(false);
        }
        SAT.satellites.applyColorMode();
        SAT.ui.syncMlState();
      },
      onDebrisLikeFilterChange: function (checked) {
        if (checked && isIssOnlyMode) {
          exitIssOnlyAndRevealAll(false);
        }
        if (checked) {
          var curSel = SAT.satellites.getSelected();
          if (curSel && !(SAT.ml && SAT.ml.isDebrisLikePrediction(curSel))) {
            deselectSatellite();
            SAT.ui.syncCategoryCheckboxes({ issSelected: false });
          }
          var catList = SAT.satellites.getCatalog();
          var debCount = 0;
          for (var d = 0; d < catList.length; d++) {
            if (SAT.ml && SAT.ml.isDebrisLikePrediction(catList[d])) debCount++;
          }
          if (debCount === 0) {
            SAT.ui.showNotice('No objects with pred === 1 in AI results yet', 3500);
          }
        }
        SAT.satellites.setDebrisLikeFilter(checked, simDate);
        SAT.ui.syncDebrisLikeCheckbox(checked);
        refreshVisibleOrbits();
      },
      onIssOnlyChange: function (issOnly) {
        if (issOnly) {
          enterIssOnlyMode(false);
        } else {
          exitIssOnlyAndRevealAll(false);
        }
      },
      onShowAllChange: function (showAll) {
        if (showAll) {
          exitIssOnlyAndRevealAll(true);
        } else {
          SAT.satellites.setFeaturedOnly(true, simDate);
          refreshVisibleOrbits();
        }
      },
      onHideOthersChange: function (hide) {
        if (hide) {
          if (!SAT.satellites.getSelected()) {
            selectIssAndFocus(false);
          }
          var sel = SAT.satellites.getSelected();
          isIssOnlyMode = !!(sel && sel.noradId === 25544);
          SAT.ui.syncIssOnlyCheckbox(isIssOnlyMode);
          SAT.satellites.setHideOthers(true, simDate);
          refreshVisibleOrbits();
        } else {
          exitIssOnlyAndRevealAll(false);
        }
      },
      onRingsChange: function (show) {
        SAT.orbits.setReferenceRingsVisible(show);
        if (show && isIssOnlyMode) {
          exitIssOnlyAndRevealAll(false);
        }
      },
      onMoonChange: function (show) {
        SAT.moon.setVisible(show);
      },
      onCategoryChange: function (cat, checked) {
        if (isIssOnlyMode) {
          exitIssOnlyAndRevealAll(false);
          return;
        }
        if (cat === 'debris') {
          catDebris = checked;
        } else if (cat === 'active') {
          catActive = checked;
        }
        SAT.satellites.setCategoryVisibility(catActive, catDebris, simDate);
        SAT.ui.syncCategoryCheckboxes({ debris: catDebris, active: catActive });
        refreshVisibleOrbits();
      },
      onFocusIss: function () {
        selectIssAndFocus(true);
        refreshVisibleOrbits();
      },
      onUploadCsvText: function (text, filename) {
        var parsed = SAT.data.parseCustomCatalogText(text);
        if (parsed && parsed.error) {
          SAT.ui.showNotice(parsed.error, 6500);
          return;
        }
        if (!parsed || !parsed.satellites || parsed.satellites.length === 0) {
          var emptyMsg = 'No valid TLE or CSV satellite rows found in ' + filename;
          if (parsed && parsed.skipped > 0) {
            emptyMsg += ' (' + parsed.skipped.toLocaleString() + (parsed.skipped === 1 ? ' row skipped)' : ' rows skipped)');
          }
          SAT.ui.showNotice(emptyMsg, 4200);
          return;
        }
        if (!Array.isArray(parsed.modelRows) || parsed.modelRows.length === 0) {
          replaceCatalogWithCsv(parsed, filename);
          return;
        }
        SAT.ui.showNotice('Running debris-likeness model on ' + parsed.modelRows.length.toLocaleString() + ' objects...', 10000);
        fetch('/api/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sats: parsed.modelRows, columns: parsed.columns || null })
        })
          .then(function (res) {
            return res.json().catch(function () { return null; }).then(function (body) {
              if (!res.ok) {
                if (body && body.detail) {
                  var valErr = new Error(String(body.detail));
                  valErr.isValidation = true;
                  throw valErr;
                }
                throw new Error(BACKEND_DOWN_MSG);
              }
              if (!body || !body.results) {
                throw new Error(BACKEND_DOWN_MSG);
              }
              return body;
            });
          })
          .then(function (body) {
            clearBackendError();
            var map = body.results || {};
            var keys = Object.keys(map);
            var modelPreds = [];
            for (var i = 0; i < keys.length; i++) {
              var k = keys[i];
              var r = map[k];
              if (!r) continue;
              modelPreds.push({
                norad: Number(k),
                p: r.p,
                pred: r.pred,
                status: r.status,
                note: r.note || ''
              });
            }
            parsed.predictions = modelPreds;
            replaceCatalogWithCsv(parsed, filename, { model: (body && body.model) || 'HistGB(balanced)', threshold: 0.5 });
          })
          .catch(function (err) {
            if (err && err.isValidation) {
              clearBackendError();
              SAT.ui.showNotice(err.message, 6500);
              return;
            }
            if (SAT.ml && SAT.ml.reload) {
              SAT.ml.reload([]);
              SAT.satellites.applyColorMode();
              SAT.ui.syncMlState();
              SAT.ui.refreshDataTableIfOpen();
            }
            showBackendError();
          });
      },
      onAddSatellite: function (formOpts) {
        var rec = SAT.data.createCustomSatelliteRecord(formOpts);
        if (!rec) {
          SAT.ui.showNotice('Invalid orbital parameters or TLE lines', 3800);
          return false;
        }
        appendAndSelectCustom([rec], 'Custom');
        SAT.ui.showNotice('Added "' + rec.name + '" to tracker', 3500);
        return true;
      },
      onResetDefault: function () {
        customSatellites = [];
        var restoreRes = baseCatalogResult || getInitialCatalogResult();
        timeSpeed = CFG.DEFAULT_SPEED;
        simDate = new Date();
        SAT.ui.syncSpeedButtons(CFG.DEFAULT_SPEED);
        SAT.ui.syncOrbitButtons('ALL');
        SAT.satellites.setOrbitFilter('ALL', simDate);
        SAT.ui.syncRingsCheckbox(false);
        SAT.orbits.setReferenceRingsVisible(false);
        SAT.ui.syncShowAllCheckbox(false);
        SAT.satellites.setFeaturedOnly(true, simDate);
        SAT.ui.syncMoonCheckbox(true);
        SAT.moon.setVisible(true);
        if (SAT.ml) {
          if (SAT.ml.reload) SAT.ml.reload();
          SAT.ml.mode = 'type';
        }
        SAT.satellites.setDebrisLikeFilter(false, simDate);
        SAT.ui.syncDebrisLikeCheckbox(false);
        SAT.ui.syncMlState();
        applyCatalogResult(restoreRes, false);
        enterIssOnlyMode(true);
        SAT.ui.showNotice('Reset to default (ISS only)', 2800);
      },
      onSelectSatellite: function (idx) {
        userDeselected = false;
        if (currentView !== 'earth' || camera.position.distanceTo(earthWorldPos) > 155) {
          switchView('earth');
        }
        var sat = SAT.satellites.selectByIndex(idx, simDate);
        SAT.ui.showInfoPanel(sat, simDate);
        var isIss = !!(sat && sat.noradId === 25544);
        if (!isIss) {
          isIssOnlyMode = false;
          SAT.ui.syncIssOnlyCheckbox(false);
        }
        SAT.ui.syncCategoryCheckboxes({ issSelected: isIss });
        refreshVisibleOrbits();
      },
      onCloseInfo: function () {
        userDeselected = true;
        isIssOnlyMode = false;
        SAT.ui.syncIssOnlyCheckbox(false);
        SAT.ui.syncHideOthersCheckbox(false);
        SAT.ui.syncCategoryCheckboxes({ issSelected: false });
        SAT.satellites.setHideOthers(false, simDate);
        deselectSatellite();
        refreshVisibleOrbits();
      }
    });

    // Immediate 0ms startup: load static 20 named satellites (or fallback) with ISS selected by default
    if (SAT.ml && SAT.ml.reload) {
      SAT.ml.reload();
    }

    function stopBackendPoll() {
      if (backendPollTimer) {
        clearInterval(backendPollTimer);
        backendPollTimer = null;
      }
    }

    function clearBackendError() {
      if (backendErrorActive) {
        backendErrorActive = false;
        SAT.ui.hideNotice();
      }
      stopBackendPoll();
    }

    function showBackendError() {
      backendErrorActive = true;
      SAT.ui.showNotice(BACKEND_DOWN_MSG, 0);
      if (!backendPollTimer) {
        backendPollTimer = setInterval(checkBackendHealth, 3000);
      }
    }

    function checkBackendHealth() {
      fetch('/api/health')
        .then(function (res) {
          if (!res.ok) throw new Error('down');
          return res.json();
        })
        .then(function (body) {
          if (!body || !body.ok) throw new Error('down');
          clearBackendError();
        })
        .catch(function () {
          showBackendError();
        });
    }

    SAT.satellites.setFeaturedOnly(true, simDate);
    SAT.satellites.setHideOthers(true, simDate);
    SAT.ui.syncIssOnlyCheckbox(true);
    SAT.ui.syncHideOthersCheckbox(true);
    SAT.ui.syncCategoryCheckboxes({ debris: false, active: false, issSelected: true });
    checkBackendHealth();

    baseCatalogResult = getInitialCatalogResult();
    var initialList = baseCatalogResult.satellites;
    SAT.satellites.buildSatellites(initialList, earthSystemGroup, simDate);
    applyPixelRatio(currentPR);
    SAT.ui.setObjectCount(initialList.length, baseCatalogResult.sourceLabel, baseCatalogResult.updatedAtMs);

    var initialIssIdx = SAT.satellites.findIndexByNoradOrName(25544, 'ISS (ZARYA)');
    if (initialIssIdx >= 0) {
      var initialIss = SAT.satellites.selectByIndex(initialIssIdx, simDate);
      SAT.ui.showInfoPanel(initialIss, simDate);
      var issPos = new THREE.Vector3();
      if (SAT.satellites.getSelectedPosition(issPos)) {
        issPos.normalize().multiplyScalar(23.5);
        issPos.y += 5.5;
        issPos.normalize().multiplyScalar(24.5);
        camera.position.copy(earthWorldPos).add(issPos);
        controls.target.copy(earthWorldPos);
        controls.update();
      }
    }
    refreshVisibleOrbits();

    var dom = renderer.domElement;
    dom.addEventListener('pointerdown', function (e) {
      pointerState.downX = e.clientX;
      pointerState.downY = e.clientY;
      pointerState.type = e.pointerType || 'mouse';
    });

    dom.addEventListener('pointerup', function (e) {
      var dx = e.clientX - pointerState.downX;
      var dy = e.clientY - pointerState.downY;
      if (dx * dx + dy * dy <= 64) {
        handleCanvasTap(e.clientX, e.clientY, pointerState.type);
      }
    });

    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    SAT.ui.syncMlState();

    var lastTimeMs = performance.now();

    function updateAdaptiveResolution(deltaSec) {
      totalRunSec += deltaSec;
      fpsFrames++;
      fpsWindowSec += deltaSec;
      if (prDropCooldownSec > 0) prDropCooldownSec -= deltaSec;

      if (fpsWindowSec >= 0.5) {
        currentFps = fpsFrames / fpsWindowSec;
        fpsFrames = 0;
        fpsWindowSec = 0;
        SAT.ui.setFpsReadout(currentFps, currentPR);

        if (totalRunSec >= CFG.PERF.WARMUP_SEC) {
          if (currentFps < CFG.PERF.LOW_FPS_THRESHOLD && prDropCooldownSec <= 0) {
            highFpsSustainSec = 0;
            if (currentPR > CFG.PERF.PR_MIN) {
              var nextDown = Math.max(CFG.PERF.PR_MIN, +(currentPR - CFG.PERF.PR_STEP).toFixed(2));
              applyPixelRatio(nextDown);
              prDropCooldownSec = 2.0;
            }
          } else if (currentFps >= CFG.PERF.HIGH_FPS_THRESHOLD) {
            highFpsSustainSec += 0.5;
            if (highFpsSustainSec >= CFG.PERF.HIGH_FPS_SUSTAIN_SEC) {
              highFpsSustainSec = 0;
              if (currentPR < prCap) {
                var nextUp = Math.min(prCap, +(currentPR + CFG.PERF.PR_STEP).toFixed(2));
                hasRaisedPR = true;
                applyPixelRatio(nextUp);
              }
            }
          } else {
            highFpsSustainSec = 0;
          }
        }
      }
    }

    function animate(nowMs) {
      requestAnimationFrame(animate);

      var deltaSec = Math.min((nowMs - lastTimeMs) / 1000, CFG.PERF.MAX_DELTA_SEC);
      if (deltaSec < 0) deltaSec = 0;
      lastTimeMs = nowMs;

      if (timeSpeed > 0) {
        simDate.setTime(simDate.getTime() + deltaSec * timeSpeed * 1000);
      }

      if (Math.abs(nowMs - lastClockUpdateMs) >= 200) {
        lastClockUpdateMs = nowMs;
        SAT.ui.updateClock(simDate);
      }

      SAT.sun.getSunDirection(simDate, sunDir);
      SAT.solar.advanceOrbitClock(deltaSec, timeSpeed);
      prevEarthPos.copy(earthWorldPos);
      SAT.solar.updateEarthHelioSystem(simDate, sunDir, deltaSec, earthWorldPos, sunDir);
      earthDelta.subVectors(earthWorldPos, prevEarthPos);

      earthSystemGroup.position.copy(earthWorldPos);
      earthSystemGroup.updateMatrixWorld(true);

      sunDirLight.target.position.copy(earthWorldPos);
      sunDirLight.position.copy(earthWorldPos).addScaledVector(sunDir, 120);

      SAT.earth.updateEarth(simDate, sunDir, deltaSec, timeSpeed);
      SAT.moon.updateMoon(simDate, deltaSec, timeSpeed);
      SAT.satellites.updateSatellites(simDate);
      SAT.solar.updateSolarSystem(simDate, deltaSec);

      if (currentView === 'moon') {
        SAT.moon.getDeltaPosition(moonDelta);
        if (tween.active) {
          tween.endPos.add(moonDelta);
          tween.endTarget.add(moonDelta);
        } else {
          camera.position.add(moonDelta);
          controls.target.add(moonDelta);
        }
      } else if (currentView === 'earth') {
        if (tween.active) {
          tween.endPos.add(earthDelta);
          tween.endTarget.add(earthDelta);
        } else {
          var camDistFromEarth = camera.position.distanceTo(earthWorldPos);
          if (camDistFromEarth < 155) {
            camera.position.add(earthDelta);
            controls.target.add(earthDelta);
          } else if (camDistFromEarth < 195) {
            var followBlend = 1 - (camDistFromEarth - 155) / 40;
            camera.position.addScaledVector(earthDelta, followBlend);
            controls.target.addScaledVector(earthDelta, followBlend);
          } else {
            var sunEase = 1 - Math.exp(-deltaSec * 2.5);
            controls.target.lerp(sunOriginVec, sunEase);
          }
        }
      }

      if (tween.active) {
        tween.elapsed += deltaSec;
        var t = Math.min(1, tween.elapsed / tween.duration);
        var ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        camera.position.lerpVectors(tween.startPos, tween.endPos, ease);
        controls.target.lerpVectors(tween.startTarget, tween.endTarget, ease);
        if (t >= 1) {
          tween.active = false;
        }
      }

      var selectedSat = SAT.satellites.getSelected();
      if (selectedSat) {
        SAT.ui.updateInfoPanelValues(selectedSat, simDate, false);
      }

      controls.update();
      camera.updateMatrixWorld(true);
      SAT.solar.updateLabels(camera, currentView, SAT.moon.isVisible(), earthWorldPos);
      renderer.render(scene, camera);
      updateAdaptiveResolution(deltaSec);
    }

    requestAnimationFrame(animate);
  }

  window.addEventListener('DOMContentLoaded', init);
})(window.SAT);
