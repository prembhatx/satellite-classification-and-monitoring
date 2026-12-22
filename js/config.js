/* Global namespace & application constants */
window.SAT = window.SAT || {};

(function (SAT) {
  'use strict';

  var TEXTURE_BASE = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/textures/planets/';

  SAT.CONFIG = {
    EARTH_RADIUS_KM: 6371.0,
    EARTH_RADIUS: 6.371,
    CLOUDS_RADIUS: 6.45,
    ATMOS_RADIUS: 6.66,
    KM_TO_UNITS: 0.001,
    MU_EARTH: 398600.4418,

    MOON_RADIUS: 1.7374,
    MOON_DISTANCE: 48,
    MOON_INCLINATION_DEG: 5.14,
    MOON_PERIOD_DAYS: 27.321661,

    CAMERA_FOV: 45,
    CAMERA_NEAR: 0.1,
    CAMERA_FAR: 8000,
    CONTROLS_MIN_DIST: 8.0,
    CONTROLS_MAX_DIST: 1400,
    EARTH_CAM_POS: { x: 0, y: 10, z: 23 },
    SOLAR_CAM_POS: { x: 0, y: 74, z: 138 },
    FLY_DURATION_SEC: 1.0,

    DEFAULT_SPEED: 1,

    CELESTRAK_URL: 'https://celestrak.org/NORAD/elements/gp.php?GROUP={GROUP}&FORMAT=json',
    CELESTRAK_GROUPS: [
      'stations',
      'active',
      'geo',
      'gps-ops',
      'galileo',
      'glo-ops',
      'beidou',
      'weather',
      'noaa',
      'science',
      'cosmos-1408-debris',
      'fengyun-1c-debris',
      'iridium-33-debris',
      'cosmos-2251-debris'
    ],
    CACHE_TTL_MS: 2 * 60 * 60 * 1000,
    FETCH_TIMEOUT_MS: 12000,

    TEXTURES: {
      EARTH_DAY: TEXTURE_BASE + 'earth_atmos_2048.jpg',
      EARTH_NIGHT: TEXTURE_BASE + 'earth_lights_2048.png',
      EARTH_CLOUDS: TEXTURE_BASE + 'earth_clouds_1024.png',
      EARTH_SPECULAR: TEXTURE_BASE + 'earth_specular_2048.jpg',
      EARTH_NORMAL: TEXTURE_BASE + 'earth_normal_2048.jpg',
      MOON: TEXTURE_BASE + 'moon_1024.jpg'
    },

    COLORS: {
      PAY: [0.133, 0.827, 0.933],
      DEB: [0.937, 0.267, 0.267],
      RB:  [0.976, 0.451, 0.086],
      GEO: [0.133, 0.827, 0.933],
      GNSS:[0.133, 0.827, 0.933],
      SEL: [0.133, 1.000, 0.400]
    },

    ML_COLORS: {
      ACTIVE:    [0.133, 0.773, 0.369],
      UNCERTAIN: [0.980, 0.800, 0.082],
      DEBRIS:    [0.937, 0.267, 0.267],
      NA:        [0.392, 0.455, 0.545]
    },

    PERF: {
      MAX_DELTA_SEC: 0.05,
      WARMUP_SEC: 1.5,
      LOW_FPS_THRESHOLD: 45,
      HIGH_FPS_THRESHOLD: 58,
      HIGH_FPS_SUSTAIN_SEC: 5.0,
      PR_STEP: 0.25,
      PR_MIN: 1.0,
      PR_MAX_DESKTOP: 2.0,
      PR_MAX_MOBILE: 1.5,
      BG_BATCH_DIVISOR: 60,
      UI_UPDATE_INTERVAL_SEC: 0.25,
      LOADING_SAFETY_MS: 2500,
      PICK_RADIUS_MOUSE_PX: 22,
      PICK_RADIUS_TOUCH_PX: 38,
      FEATURED_ACTIVE_COUNT: 10,
      FEATURED_RUBBISH_COUNT: 10
    }
  };
  SAT.config = SAT.CONFIG;
})(window.SAT);
