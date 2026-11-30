const NEON_WARRIOR = {
  id: "neon",
  name: "Neon Warrior",
  spriteSet: {
    base: "neonWarrior",
    baseR: "neonWarriorR",
    attack: "neonWarriorAttacks",
    attackR: "neonWarriorAttacksR",
    kick: "neonKick",
    kickR: "neonKickR",
    special: "neonSpecial",
    specialR: "neonSpecialR",
    death: "neonDeath",
    deathR: "neonDeathR",
    deathNumIndices: 5,
    deathFramesPerIndex: 4,
    specialNumIndices: 6,
    specialFramesPerIndex: 4,
    specialHitIndex: 4,
  },
  maxHp: 110,
  power: 28,
  guard: 14,
  swift: 18,
  spirit: 22,
  specialType: "damage",
  maxEnergy: 100,
  energyRegen: 15,
  specialEnergyCost: 35,
  critChance: 15,
  movespeed: { x: 6.4, y: 4.4 },
  punchDamage: 20,
  kickDamage: 26,
  specialDamage: 38,
  specialCooldownMs: 3600,
  tint: null,
  accentColor: "#06b6d4",
  getSpecialAttackData(isRight) {
    return {
      type: "special",
      damage: this.specialDamage,
      knockback: { x: isRight ? 26 : -26, y: 0 },
      hitbox: isRight
        ? { size: { x: 210, y: 34 }, offset: { x: 10, y: -17 } }
        : { size: { x: 210, y: 34 }, offset: { x: -220, y: -17 } },
    };
  },
};

module.exports = NEON_WARRIOR;