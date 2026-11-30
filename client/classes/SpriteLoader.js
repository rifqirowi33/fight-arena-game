const Sprite = require("./Sprite");

const STICKMAN_PATH = "/img/stickMan";
const FIGHTER_PATH = "/img/stickFighter";
const STONE_BRUISER_PATH = "/img/stoneBruiser";
const NEON_PATH = "/img/neonWarrior";

// 4 frame pertama masing-masing 1 kotak (64px)
// Frame ke-5 (laser 1) = 4 kotak (256px) mulai di sx: 256
// Frame ke-6 (laser 2) = 4 kotak (256px) mulai di sx: 512
const NEON_SPECIAL_R_FRAMES = [
  { sx: 0, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 64, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 128, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 192, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 256, sw: 256, sh: 64, ox: -32, oy: -62 },
  { sx: 512, sw: 256, sh: 64, ox: -32, oy: -62 },
];

const NEON_SPECIAL_L_FRAMES = [
  { sx: 0, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 64, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 128, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 192, sw: 64, sh: 64, ox: -32, oy: -62 },
  { sx: 256, sw: 256, sh: 64, ox: -214, oy: -62 },
  { sx: 512, sw: 256, sh: 64, ox: -214, oy: -62 },
];

// Dimensi asli file special fighter: 768x128 (6 frame x 128px lebar, 128px tinggi)
const FIGHTER_SPECIAL_R_FRAMES = [
  { sx: 0, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 128, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 256, sw: 128, sh: 128, ox: -64, oy: -127 },
  { sx: 384, sw: 128, sh: 128, ox: -64, oy: -128 },
  { sx: 512, sw: 128, sh: 128, ox: -64, oy: -128 },
  { sx: 640, sw: 128, sh: 128, ox: -64, oy: -126 },
];

const FIGHTER_SPECIAL_L_FRAMES = [
  { sx: 0, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 128, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 256, sw: 128, sh: 128, ox: -46, oy: -127 },
  { sx: 384, sw: 128, sh: 128, ox: -46, oy: -128 },
  { sx: 512, sw: 128, sh: 128, ox: -46, oy: -128 },
  { sx: 640, sw: 128, sh: 128, ox: -46, oy: -126 },
];

// Tinggi frame special & selancar Stone Bruiser disamakan dengan special Fighter (128px)
const BRUISER_SPECIAL_FRAMES = [
  { sx: 0, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 128, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 256, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 384, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 512, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 640, sw: 128, sh: 128, ox: -64, oy: -126 },
];

// Menghadap kiri (bruiserActivated.png): ox dinaikkan ke -46 agar bergeser ke kanan mendekati bayangan
const BRUISER_ACTIVATED_L_FRAMES = [
  { sx: 0, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 128, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 256, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 384, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 512, sw: 128, sh: 128, ox: -46, oy: -126 },
  { sx: 640, sw: 128, sh: 128, ox: -46, oy: -126 },
];

// Menghadap kanan (bruiserActivatedR.png)
const BRUISER_ACTIVATED_R_FRAMES = [
  { sx: 0, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 128, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 256, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 384, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 512, sw: 128, sh: 128, ox: -64, oy: -126 },
  { sx: 640, sw: 128, sh: 128, ox: -64, oy: -126 },
];

const spriteData = [
  // StickMan
  {
    spriteKey: "stickman",
    filename: `${STICKMAN_PATH}/stickman.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "stickmanR",
    filename: `${STICKMAN_PATH}/stickmanR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "stickmanAttacks",
    filename: `${STICKMAN_PATH}/stickmanAttacks.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -96, y: -62 },
  },
  {
    spriteKey: "stickmanAttacksR",
    filename: `${STICKMAN_PATH}/stickmanAttacksR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "stickmanShadow",
    filename: `${STICKMAN_PATH}/stickmanShadow.png`,
    cellSize: { x: 64, y: 32 },
    offset: { x: -32, y: -16 },
  },

  // Fighter - Base, Punch, Kick & Special
  {
    spriteKey: "fighter",
    filename: `${FIGHTER_PATH}/fighter.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "fighterR",
    filename: `${FIGHTER_PATH}/fighterR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "fighterAttacks",
    filename: `${FIGHTER_PATH}/fighterAttacks.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -96, y: -62 },
  },
  {
    spriteKey: "fighterAttacksR",
    filename: `${FIGHTER_PATH}/fighterAttacksR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "fighterKicks",
    filename: `${FIGHTER_PATH}/fighterKicks.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -96, y: -62 },
  },
  {
    spriteKey: "fighterKicksR",
    filename: `${FIGHTER_PATH}/fighterKicksR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "fighterSpecial",
    filename: `${FIGHTER_PATH}/fighterSpecial.png`,
    cellSize: { x: 128, y: 128 },
    offset: { x: -46, y: -126 },
    frames: FIGHTER_SPECIAL_L_FRAMES,
  },
  {
    spriteKey: "fighterSpecialR",
    filename: `${FIGHTER_PATH}/fighterSpecialR.png`,
    cellSize: { x: 128, y: 128 },
    offset: { x: -64, y: -126 },
    frames: FIGHTER_SPECIAL_R_FRAMES,
  },
  {
    spriteKey: "fighterDeath",
    filename: `${FIGHTER_PATH}/fighterDeath.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "fighterDeathR",
    filename: `${FIGHTER_PATH}/fighterDeathR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },

  // Stone Bruiser - Base, Punch, Kick, Special, Activated Surf & Death
  {
    spriteKey: "bruiser",
    filename: `${STONE_BRUISER_PATH}/bruiser.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "bruiserR",
    filename: `${STONE_BRUISER_PATH}/bruiserR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "bruiserAttacks",
    filename: `${STONE_BRUISER_PATH}/bruiserAttacks.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -80, y: -62 },
  },
  {
    spriteKey: "bruiserAttacksR",
    filename: `${STONE_BRUISER_PATH}/bruiserAttacksR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -48, y: -62 },
  },
  {
    spriteKey: "bruiserKicks",
    filename: `${STONE_BRUISER_PATH}/bruiserKicks.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -80, y: -62 },
  },
  {
    spriteKey: "bruiserKicksR",
    filename: `${STONE_BRUISER_PATH}/bruiserKicksR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -48, y: -62 },
  },
  {
    spriteKey: "bruiserSpecial",
    filename: `${STONE_BRUISER_PATH}/bruiserSpecial.png`,
    cellSize: { x: 128, y: 128 },
    offset: { x: -64, y: -126 },
    frames: BRUISER_SPECIAL_FRAMES,
  },
  {
    spriteKey: "bruiserSpecialR",
    filename: `${STONE_BRUISER_PATH}/bruiserSpecialR.png`,
    cellSize: { x: 128, y: 128 },
    offset: { x: -64, y: -126 },
    frames: BRUISER_SPECIAL_FRAMES,
  },
  {
    spriteKey: "bruiserActivated",
    filename: `${STONE_BRUISER_PATH}/bruiserActivated.png`,
    cellSize: { x: 128, y: 128 },
    offset: { x: -46, y: -126 },
    frames: BRUISER_ACTIVATED_L_FRAMES,
  },
  {
    spriteKey: "bruiserActivatedR",
    filename: `${STONE_BRUISER_PATH}/bruiserActivatedR.png`,
    cellSize: { x: 128, y: 128 },
    offset: { x: -64, y: -126 },
    frames: BRUISER_ACTIVATED_R_FRAMES,
  },
  {
    spriteKey: "bruiserDeath",
    filename: `${STONE_BRUISER_PATH}/bruiserDeath.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "bruiserDeathR",
    filename: `${STONE_BRUISER_PATH}/bruiserDeathR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },

  // Neon Warrior - Base & Punch
  {
    spriteKey: "neonWarrior",
    filename: `${NEON_PATH}/neon.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "neonWarriorR",
    filename: `${NEON_PATH}/neonR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "neonWarriorAttacks",
    filename: `${NEON_PATH}/neonAttacks.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -96, y: -62 },
  },
  {
    spriteKey: "neonWarriorAttacksR",
    filename: `${NEON_PATH}/neonAttacksR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -32, y: -62 },
  },

  // Neon Warrior - Kick
  {
    spriteKey: "neonKick",
    filename: `${NEON_PATH}/neonKick.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -96, y: -62 },
  },
  {
    spriteKey: "neonKickR",
    filename: `${NEON_PATH}/neonKickR.png`,
    cellSize: { x: 128, y: 64 },
    offset: { x: -32, y: -62 },
  },

  // Neon Warrior - Special (6 frame: 4x 64px + 2x laser 256px)
  {
    spriteKey: "neonSpecial",
    filename: `${NEON_PATH}/neonSpecial.png`,
    cellSize: { x: 256, y: 64 },
    offset: { x: -214, y: -62 },
    frames: NEON_SPECIAL_L_FRAMES,
  },
  {
    spriteKey: "neonSpecialR",
    filename: `${NEON_PATH}/neonSpecialR.png`,
    cellSize: { x: 256, y: 64 },
    offset: { x: -32, y: -62 },
    frames: NEON_SPECIAL_R_FRAMES,
  },

  // Neon Warrior - Death (5 frame x 64px)
  {
    spriteKey: "neonDeath",
    filename: `${NEON_PATH}/neonDeath.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
  {
    spriteKey: "neonDeathR",
    filename: `${NEON_PATH}/neonDeathR.png`,
    cellSize: { x: 64, y: 64 },
    offset: { x: -32, y: -62 },
  },
];

class SpriteLoader {
  constructor() {
    this.sprites = {};

    spriteData.forEach(({ spriteKey, filename, cellSize, offset, frames }) => {
      const image = new Image();
      image.src = filename;
      const sprite = new Sprite(image, cellSize, offset, frames);
      this.sprites[spriteKey] = sprite;
    });
  }
}

module.exports = SpriteLoader;