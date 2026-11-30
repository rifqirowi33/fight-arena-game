const FIGHTER = {
  id: "fighter",
  name: "Fighter",
  spriteSet: {
    base: "fighter",
    baseR: "fighterR",
    attack: "fighterAttacks",
    attackR: "fighterAttacksR",
    kick: "fighterKicks",
    kickR: "fighterKicksR",
    special: "fighterSpecial",
    specialR: "fighterSpecialR",
    death: "fighterDeath",
    deathR: "fighterDeathR",
    deathNumIndices: 5,
    deathFramesPerIndex: 4,
    specialNumIndices: 6,
    specialFramesPerIndex: 3,
    specialHitIndex: 3,
  },
  maxHp: 105,
  power: 22,
  guard: 16,
  swift: 16,
  spirit: 16,
  specialType: "damage",
  maxEnergy: 100,
  energyRegen: 15,
  specialEnergyCost: 35,
  critChance: 14,
  movespeed: { x: 6, y: 4 },
  punchDamage: 21,
  kickDamage: 26,
  specialDamage: 34,
  specialCooldownMs: 3800,
  tint: null,
  accentColor: "#e5e7eb",
  getSpecialAttackData(isRight) {
    return {
      type: "special",
      damage: this.specialDamage,
      knockback: { x: isRight ? 24 : -24, y: -5 },
      hitbox: isRight
        ? { size: { x: 78, y: 54 }, offset: { x: 2, y: -36 } }
        : { size: { x: 78, y: 54 }, offset: { x: -80, y: -36 } },
    };
  },
};

module.exports = FIGHTER;