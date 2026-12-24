// iTech Cambodia — AI Robot Mascot — central configuration
// Single source of truth for the mascot's rig, palette, sizing, timing and
// feature flags.
//
// SWITCHING TO A REAL .glb MODEL LATER: change `model.type` from "rig" to
// "glb" and point `model.glbUrl` at the exported file. robot.js reads only
// this one value to decide which renderer to build. A real .glb is loaded
// through robot/vendor/GLTFLoader.js and its bones are matched *by name*
// against BONE_NAMES below — export your rig from Blender/Mixamo/etc. with
// bones named exactly as listed there (a Blender "Rigify"-style human rig
// renamed to these names works fine) and every gesture in
// robot-animation.js keeps working completely unchanged, because it only
// ever touches `rig.bones.<name>`, never raw geometry.
//
// "static-glb" is the default today: a single fused (non-rigged) .glb
// export, rendered with OrbitControls for free drag-rotate + wheel-zoom
// directly on the mascot. No per-part gestures possible (nothing to move
// independently), but createAnimator() gives it a whole-body gesture set
// built on the same floater/tilter wrappers every rig uses, so the public
// API (wave/nod/celebrate/etc.) still works. robot.js loads its unlit
// texture as a MeshBasicMaterial so scene lighting can't wash it out, and
// runs a one-time post-render sanity check that swaps to "flat-png"
// automatically if the render still comes out blank.
//
// "flat-png" is the automatic (and manually selectable) fallback: the flat
// reference art (background removed) billboarded on a single unlit plane.
// Least "3D," but the most reliable — MeshBasicMaterial ignores scene
// lighting entirely, so it always shows exactly the PNG's own pixels.
// Uses the same whole-body gesture set as "static-glb". Swap to a real
// rigged "glb" the moment one exists; nothing else changes.

// The canonical bone/part names every renderer (procedural rig today, a
// loaded .glb tomorrow) must expose on `rig.bones`. robot-animation.js and
// the per-part click map in robot.js are written entirely in terms of this
// list — nothing else in the codebase names a bone directly.
export const BONE_NAMES = [
  "hip",
  "torso",
  "neck",
  "head",
  "eyeL",
  "eyeR",
  "eyelidL",
  "eyelidR",
  "mouth",
  "armL_upper",
  "armL_fore",
  "armL_hand",
  "fingersL",
  "armR_upper",
  "armR_fore",
  "armR_hand",
  "fingersR",
  "tablet",
  "legL_upper",
  "legL_lower",
  "footL",
  "legR_upper",
  "legR_lower",
  "footR",
];

// Bone -> clickable "part" a visitor can interact with. Several bones share
// one part (e.g. the whole left leg reacts as one zone) — see
// robot.js#reactToPart. Every raycast hit walks up parents until it finds an
// object whose userData.part is a key here.
export const PART_TO_BONES = {
  head: ["head", "neck"],
  eyes: ["eyeL", "eyeR", "eyelidL", "eyelidR"],
  mouth: ["mouth"],
  torso: ["torso"],
  hip: ["hip"],
  armL: ["armL_upper", "armL_fore", "armL_hand", "fingersL"],
  armR: ["armR_upper", "armR_fore", "armR_hand", "fingersR"],
  legL: ["legL_upper", "legL_lower", "footL"],
  legR: ["legR_upper", "legR_lower", "footR"],
  tablet: ["tablet"],
};

export const CONFIG = {
  model: {
    // "auto-rig": load the fused Meshy mesh and give it a real skeleton at
    // runtime (robot/robot-autorig.js), so every per-bone gesture works.
    // Falls back to "static-glb" behaviour if rigging fails.
    type: "auto-rig", // "rig" (procedural) | "flat-png" (billboarded art) | "static-glb" (interactive fused mesh, today) | "glb" (future rigged export)
    glbUrl: "assets/robot.glb",
    // Meshy AI "iTech Mascot" (image-to-3D, PBR textured). Optimised from the
    // 90 MB / 2.27M-triangle export down to ~4.8 MB / 136k triangles with
    // 2048px textures — see .gitignore for the raw file.
    staticGlbUrl: "assets/robot-mascot-3d.glb",
    staticGlbVersion: 2,
    // Resting turn (degrees) so the tour guide on the left faces into the page.
    restYawDeg: 22,
    // The flat mascot artwork with its background removed — rendered
    // directly as an unlit billboard when model.type is "flat-png".
    spritePngUrl: "assets/robot-mascot-sprite.png",
    spritePngVersion: 1,
    // Original, unprocessed reference art (opaque black background) — the
    // procedural rig's colors/proportions were sampled from this. Not
    // rendered directly; robot-mascot-sprite.png is the cutout derived
    // from it.
    referencePng: "assets/Robot-V1.png",
  },

  // Palette sampled directly from assets/robot.png's alpha-covered pixels
  // (white/light-grey shell, near-black visor, navy trim/tablet) so the 3D
  // rig reads as the same character, not a redesign. Retune here only if a
  // future art revision changes the source palette.
  palette: {
    shellLight: 0xf3f4f6,
    shellMid: 0xd7dae0,
    shellShadow: 0xaeb4bd,
    visorDark: 0x070f1c,
    trimNavy: 0x1c3350,
    trimNavyDark: 0x16283f,
    jointNavy: 0x24344a,
    eyeGlow: 0x8fe3ff,
    tabletScreen: 0x1c3350,
    tabletGlow: 0x8fe3ff,
    accentOrange: 0xf36a1f,
  },

  // Mirrored in robot/css/robot.css media queries — keep both in sync.
  // Widths in px; the canvas is portrait (height = width * aspect) so a
  // standing tour guide fills it instead of floating in a square.
  size: {
    desktop: 160, // px
    tablet: 124, // px, <= tabletBreakpoint
    mobile: 96, // px, <= mobileBreakpoint
    aspect: 1.5,
    tabletBreakpoint: 1024,
    mobileBreakpoint: 600,
    maxPixelRatio: 2,
  },

  // Joint map for the runtime auto-rig of the Meshy mascot, in the model's
  // own coordinates (Y up, facing +Z, bbox ~x±0.5 y±0.95 z±0.39), measured
  // from the mesh by slicing it (see robot-autorig.js). "R" = +X side, the
  // same convention the gesture library and procedural rig use. Joints are
  // pivots; rotating one moves everything skinned below it.
  autoRig: {
    joints: {
      hip: [0, -0.47, 0.01],
      torso: [0, -0.4, 0.01],
      neck: [0, 0.1, 0],
      head: [0, 0.16, 0],
      armR_upper: [0.33, 0.05, -0.01],
      armR_fore: [0.4, -0.34, 0.04],
      armR_hand: [0.4, -0.585, 0.09],
      fingersR: [0.4, -0.7, 0.1],
      legR_upper: [0.18, -0.53, 0.01],
      legR_lower: [0.17, -0.72, 0.02],
      footR: [0.18, -0.79, 0.02],
      eyeR: [0.12, 0.62, 0.36],
      mouth: [0, 0.5, 0.37],
    },
    // Region boundaries + soft blend bands (y = height, ax = |x|)
    regions: {
      armTopY: 0.105, // arms exist below this height
      armBottomY: -0.772, // …and above this (curled fingertips reach ~-0.76; feet start at -0.775)
      shoulderInnerX: 0.25, // shoulder pads blend arm<->torso between these |x|
      shoulderOuterX: 0.3,
      armInnerX: 0.3025, // below the shoulder: clear gap between arm and torso/leg
      shoulderZoneY: -0.15,
      elbowBand: [-0.38, -0.3],
      wristBand: [-0.61, -0.56],
      legTopY: -0.49,
      crotchBand: [0.02, 0.07], // |x| where thigh takes over from pelvis near the centre
      hipBand: [-0.57, -0.49],
      kneeBand: [-0.745, -0.7],
      ankleBand: [-0.805, -0.775],
      neckBand: [0.08, 0.13],
      headBand: [0.13, 0.19],
      waistBand: [-0.45, -0.36],
      // Hands rest against the thighs: inside this zone the hand/thigh split
      // is decided by surface distance from clear seeds (robot-autorig.js).
      contactZone: { minY: -0.774, maxY: -0.49, armSeedMinX: 0.36, legSeedMaxX: 0.24 },
    },
    // Eyes + smile are painted cyan in the texture: this box (model space)
    // limits the blink/glow shader to the face visor, not the ears or feet.
    visorBox: { minY: 0.38, maxY: 0.88, minZ: 0.2, maxAbsX: 0.34 },
  },

  // Tour guide stands bottom-left. Visitors can drag it elsewhere with the
  // grip handle; that spot is remembered per browser under storageKey.
  position: {
    left: 16,
    bottom: 16,
    storageKey: "itech-robot-pos",
  },

  // Mouse/touch orbit: full 360° turn, generous up/down range (40°–125°) so every side
  // of the model can be inspected, zoom kept within a readable band.
  orbit: {
    minPolarDeg: 40,
    maxPolarDeg: 125,
    minZoom: 0.8,
    maxZoom: 1.8,
  },

  camera: {
    fovDeg: 32,
    // Whole-head/eye turn toward the cursor is capped here — never the
    // whole robot spinning to face the mouse, just a subtle "aware" turn.
    maxLookDeg: 15,
  },

  performance: {
    pauseWhenHidden: true,
    idleInitDelayMs: 300,
  },

  timing: {
    blinkMinMs: 2600,
    blinkMaxMs: 6500,
    lookAroundMinMs: 5000,
    lookAroundMaxMs: 10000,
    randomEventMinMs: 20000,
    randomEventMaxMs: 60000,
    greetingDelayMs: 900,
    pageIntroHideMs: 7000,
    speechAutoHideMs: 5000,
    doubleClickWindowMs: 320,
    hologramAutoHideMs: 2600,
  },

  greetings: [
    "Hello 👋",
    "Welcome to iTech Cambodia",
    "Need IT consultation?",
    "How may I help you?",
  ],

  // One spoken intro per page, said when the visitor lands on it (first
  // visit or a menu click). Nothing is said while scrolling between
  // sections — the guide only speaks again when asked (chat, Enter key).
  pageMessages: {
    home: "Welcome to iTech Cambodia! I'm your guide. Use the menu to explore, or ask me anything.",
    about: "This is About Us — who we are, our vision, and the certified team behind iTech Cambodia.",
    services: "Here are our services — IT infrastructure, data center and cloud, digital solutions, and managed IT services.",
    partners: "These are our technology partners — world-class brands we design and deliver with.",
    customers: "Meet some of the leading Cambodian businesses that trust iTech Cambodia.",
    contact: "Let's talk! Send us a message or call — our team will get back to you quickly.",
  },

  // Full idle-behavior library — never the same one twice in a row.
  randomEvents: [
    "wave",
    "raiseHand",
    "smile",
    "tiltHead",
    "checkTablet",
    "lookAround",
    "stretch",
    "dance",
    "walk",
    "repairServer",
    "showShield",
    "launchHologram",
  ],

  hologramTopics: ["Cloud", "Cybersecurity", "VMware", "Networking", "AI", "SAP"],

  easterEggs: {
    clickCount: 10,
  },

  // Real MP3s — dropped in later at these paths. Missing files fail silently
  // (caught promise rejection) so the site never errors before they exist.
  sounds: {
    basePath: "assets/sounds/",
    hello: "hello.mp3",
    wave: "wave.mp3",
    happy: "happy.mp3",
    thinking: "thinking.mp3",
    click: "click.mp3",
    volume: 0.5,
    storageKey: "itech-robot-muted",
    enabledByDefault: true,
  },

  tts: {
    enabled: true,
    lang: "en-US",
    rate: 1.02,
    pitch: 1.08,
    volume: 0.85,
    voiceNameHints: ["Google US English", "Samantha", "Microsoft Aria", "Microsoft Jenny"],
  },

  hoverAwareness: {
    selectors: ".btn, .card, .pillar-card, .customer-card, .value-row, .svc-tab, .partner-logo",
  },
  ctaSelectors: ".btn-primary",

  // sessionStorage key listing pages that already played their intro this
  // visit, so each page introduces itself only once per session.
  session: {
    introsKey: "itech-robot-intros",
  },

  a11y: {
    label: "iTech Cambodia AI assistant mascot. Press Enter to greet.",
  },
};

export const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
