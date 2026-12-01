const crypto = require("crypto");
const Animation = require("./Animation");
const { recordMatchStart } = require("../db/database");
const fighter = require("./Characters/Fighter");
const crimson = require("./Characters/Crimson");
const bruiser = require("./Characters/Bruiser");
const viper = require("./Characters/Viper");
const neonWarrior = require("./Characters/NeonWarrior");

const actions = {
  NONE: "none",
  HURT: "hurt",
  DEATH: "death",
  ATTACK: {
    PUNCH: "attack.punch",
    KICK: "attack.kick",
    SPECIAL: "attack.special",
  },
};

const PLAYER_STATUS = {
  SELECTING: "selecting",
  ALIVE: "alive",
  DEAD: "dead",
};

const NETWORK_STATE = {
  ONLINE: "online",
  RECONNECTING: "reconnecting",
  DISCONNECTED: "disconnected",
};

const RESPAWN_COOLDOWN_MS = 10000;
const SPECIAL_COOLDOWN_MS = 4000;
const EARTH_SHIELD_IMMUNE_MS = 5000;
const EARTH_SHIELD_COOLDOWN_MS = 12000;
const SURF_SPEED_MULTIPLIER = 1.45;
const SURF_HIT_COOLDOWN_MS = 450;
const IDLE_HEAL_INTERVAL_MS = 2000;
const AFK_THRESHOLD_MS = 30000;
const TICK_DELTA_SEC = 1 / 60;
const CONNECTED_BADGE_DURATION_MS = 2500;

const CHARACTER_ROSTER = {
  [fighter.id]: fighter,
  [crimson.id]: crimson,
  [bruiser.id]: bruiser,
  [viper.id]: viper,
  [neonWarrior.id]: neonWarrior,
};

const ATTACK_ANIM_CONFIG = {
  punch: { startIndex: 0, numIndices: 6, baseFramesPerIndex: 3, hitIndex: 3 },
  kick: { startIndex: 0, numIndices: 6, baseFramesPerIndex: 3, hitIndex: 3 },
  special: { startIndex: 0, numIndices: 6, baseFramesPerIndex: 3, hitIndex: 3 },
};

const DEATH_ANIM_CONFIG = {
  startIndex: 0,
  numIndices: 5,
  framesPerIndex: 4,
};

const DEFAULT_CHARACTER_ID = fighter.id;

const DEFAULT_ARENA = {
  minX: 36,
  maxX: 764,
  minY: 96,
  maxY: 584,
};

class CharacterHandler {
  constructor(game, id, arena = DEFAULT_ARENA) {
    this.game = game;
    this.id = id;
    this.arena = arena;

    this.accountId = null;
    this.username = null;
    this.resumeToken = null;
    this.isGuest = false;
    this.guestNumber = null;
    this.hasSelectedCharacter = false;
    this.unlimitedSession = false;

    this.status = PLAYER_STATUS.SELECTING;
    this.networkState = NETWORK_STATE.ONLINE;
    this.connectionBannerLabel = null;
    this.connectedBannerUntil = 0;

    this.lastActivityAt = Date.now();
    this.isAfk = false;

    this.respawnEndTime = 0;
    this.specialReadyAt = 0;
    this.earthShieldUntil = 0;
    this.wasSurfingMoving = false;
    this.surfHitCooldowns = new Map();
    this.idleRegenElapsedMs = 0;
    this.hasDeathAnimation = false;

    this.spawnPosition = { x: 400, y: 300 };
    this.position = { ...this.spawnPosition };

    this.hurtbox = {
      size: { x: 44, y: 12 },
      offset: { x: -22, y: -6 },
    };

    this.characterId = null;
    this.characterName = "Fighter";
    this.characterPreset = CHARACTER_ROSTER[DEFAULT_CHARACTER_ID];
    this.spriteSet = { ...CHARACTER_ROSTER[DEFAULT_CHARACTER_ID].spriteSet };
    this.tint = null;

    // 4 Stat utama: POWER, GUARD, SWIFT, SPIRIT
    this.power = 20;
    this.guard = 12;
    this.swift = 12;
    this.spirit = 12;

    // Turunan stat
    this.baseMaxHp = 100;
    this.maxHp = 100;
    this.hp = 0;
    this.defense = 12;
    this.dodgeChance = 12;

    this.maxEnergy = 100;
    this.energy = 0;
    this.energyRegen = 15;
    this.specialEnergyCost = 35;
    this.critChance = 14;

    this.punchDamage = 21;
    this.kickDamage = 26;
    this.specialDamage = 34;
    this.specialType = "damage"; // "damage" | "buff" | "guard"
    this.baseSpecialCooldownMs = SPECIAL_COOLDOWN_MS;
    this.specialCooldownMs = SPECIAL_COOLDOWN_MS;

    this.baseMovespeed = { x: 6, y: 4 };
    this.movespeed = { x: 6, y: 4 };

    // Bonus buff aktif dari skill tipe buff/support
    this.activeBuff = null;

    this.facingRight = false;
    this.input = {};

    this.animations = this.buildAnimations(this.spriteSet);
    this.action = actions.NONE;
    this.animation = this.animations["stand"];
  }

  isStoneBruiser() {
    return this.characterId === bruiser.id || this.specialType === "guard";
  }

  isEarthShieldActive(now = Date.now()) {
    return this.isStoneBruiser() && now < this.earthShieldUntil;
  }

  recordActivity(now = Date.now()) {
    this.lastActivityAt = now;
    if (this.isAfk) {
      this.isAfk = false;
    }
  }

  isInvulnerableFromNetwork() {
    return this.networkState !== NETWORK_STATE.ONLINE;
  }

  beginReconnectGrace() {
    this.networkState = NETWORK_STATE.RECONNECTING;
    this.connectionBannerLabel = "RECONNECTING";
    this.connectedBannerUntil = 0;
    this.input = {};
  }

  markDisconnectedPhase() {
    this.networkState = NETWORK_STATE.DISCONNECTED;
    this.connectionBannerLabel = "DISCONNECT";
    this.connectedBannerUntil = 0;
    this.input = {};
  }

  resumeFromReconnect(newSocketId) {
    this.id = newSocketId;
    this.networkState = NETWORK_STATE.ONLINE;
    this.connectionBannerLabel = "CONNECTED";
    this.connectedBannerUntil = Date.now() + CONNECTED_BADGE_DURATION_MS;
    this.input = {};
    this.recordActivity(Date.now());
  }

  getEffectivePower() {
    const buffBonus = this.activeBuff?.powerBonus || 0;
    return Math.max(0, (this.power || 0) + buffBonus);
  }

  getEffectiveGuard() {
    const buffBonus = this.activeBuff?.guardBonus || 0;
    return Math.max(0, (this.guard || 0) + buffBonus);
  }

  getEffectiveSwift() {
    const buffBonus = this.activeBuff?.swiftBonus || 0;
    return Math.max(0, (this.swift || 0) + buffBonus);
  }

  getEffectiveSpirit() {
    const buffBonus = this.activeBuff?.spiritBonus || 0;
    return Math.max(0, (this.spirit || 0) + buffBonus);
  }

  computeAttackFramesPerIndex(baseFrames, swiftValue) {
    const speedFactor = 1 + Math.max(0, swiftValue) * 0.025;
    return Math.max(1, Math.round(baseFrames / speedFactor));
  }

  computeCooldownMs(baseCooldownMs, spiritValue) {
    const reduction = Math.min(0.65, Math.max(0, spiritValue) * 0.015);
    return Math.max(800, Math.round(baseCooldownMs * (1 - reduction)));
  }

  recomputeDerivedStats(keepHpRatio = false) {
    const prevMaxHp = this.maxHp || 100;
    const hpRatio = keepHpRatio && prevMaxHp > 0 ? this.hp / prevMaxHp : 1;

    const effGuard = this.getEffectiveGuard();
    const effSwift = this.getEffectiveSwift();
    const effSpirit = this.getEffectiveSpirit();

    this.maxHp = Math.max(20, this.baseMaxHp + effGuard * 3);
    this.defense = effGuard;

    if (keepHpRatio) {
      this.hp = Math.max(
        1,
        Math.min(this.maxHp, Math.round(this.maxHp * hpRatio))
      );
    }

    const moveMult = 1 + effSwift * 0.02;
    this.movespeed = {
      x: Number((this.baseMovespeed.x * moveMult).toFixed(2)),
      y: Number((this.baseMovespeed.y * moveMult).toFixed(2)),
    };
    this.dodgeChance = Math.min(60, Math.max(0, 5 + effSwift * 0.6));

    this.specialCooldownMs = this.computeCooldownMs(
      this.baseSpecialCooldownMs,
      effSpirit
    );

    const punchFpi = this.computeAttackFramesPerIndex(
      ATTACK_ANIM_CONFIG.punch.baseFramesPerIndex,
      effSwift
    );
    const kickFpi = this.computeAttackFramesPerIndex(
      ATTACK_ANIM_CONFIG.kick.baseFramesPerIndex,
      effSwift
    );

    if (this.animations) {
      if (this.animations.punch) this.animations.punch.framesPerIndex = punchFpi;
      if (this.animations.punchR) this.animations.punchR.framesPerIndex = punchFpi;
      if (this.animations.kick) this.animations.kick.framesPerIndex = kickFpi;
      if (this.animations.kickR) this.animations.kickR.framesPerIndex = kickFpi;
    }
  }

  setAccount(account) {
    if (!account) return;
    this.accountId = account.id;
    this.username = account.username;
    this.resumeToken = crypto.randomBytes(16).toString("hex");
    this.isGuest = false;
    this.guestNumber = null;
    this.networkState = NETWORK_STATE.ONLINE;
    this.connectionBannerLabel = null;
    this.connectedBannerUntil = 0;
    this.hasSelectedCharacter = false;
    this.unlimitedSession = false;
    this.isAfk = false;
    this.lastActivityAt = Date.now();
    this.hasDeathAnimation = false;
    this.status = PLAYER_STATUS.SELECTING;
  }

  setGuestAccount(username) {
    this.accountId = null;
    this.username = username;
    this.resumeToken = null;
    this.isGuest = true;
    this.networkState = NETWORK_STATE.ONLINE;
    this.connectionBannerLabel = null;
    this.connectedBannerUntil = 0;
    this.hasSelectedCharacter = false;
    this.unlimitedSession = false;
    this.isAfk = false;
    this.lastActivityAt = Date.now();
    this.hasDeathAnimation = false;
    this.status = PLAYER_STATUS.SELECTING;
  }

  clearAccount() {
    this.accountId = null;
    this.username = null;
    this.resumeToken = null;
    this.isGuest = false;
    this.guestNumber = null;
    this.networkState = NETWORK_STATE.ONLINE;
    this.connectionBannerLabel = null;
    this.connectedBannerUntil = 0;
    this.hasSelectedCharacter = false;
    this.unlimitedSession = false;
    this.isAfk = false;
    this.hasDeathAnimation = false;
    this.characterId = null;
    this.activeBuff = null;
    this.earthShieldUntil = 0;
    this.wasSurfingMoving = false;
    this.surfHitCooldowns.clear();
    this.idleRegenElapsedMs = 0;
    this.input = {};
    this.action = actions.NONE;
    this.hp = 0;
    this.status = PLAYER_STATUS.SELECTING;
    this.respawnEndTime = 0;
  }

  buildAnimations(spriteSet) {
    const punchCfg = ATTACK_ANIM_CONFIG.punch;
    const kickCfg = ATTACK_ANIM_CONFIG.kick;
    const specialCfg = ATTACK_ANIM_CONFIG.special;

    const specialNumIndices =
      typeof spriteSet.specialNumIndices === "number"
        ? spriteSet.specialNumIndices
        : specialCfg.numIndices;
    const specialFramesPerIndex =
      typeof spriteSet.specialFramesPerIndex === "number"
        ? spriteSet.specialFramesPerIndex
        : specialCfg.baseFramesPerIndex;
    const specialHitIndex =
      typeof spriteSet.specialHitIndex === "number"
        ? spriteSet.specialHitIndex
        : specialCfg.hitIndex;

    const anims = {
      stand: new Animation(spriteSet.base, 0, 3, 4, true),
      standR: new Animation(spriteSet.baseR, 0, 3, 4, true),
      run: new Animation(spriteSet.base, 3, 4, 3, true),
      runR: new Animation(spriteSet.baseR, 3, 4, 3, true),
      hurt: new Animation(spriteSet.base, 7, 5, 3, false),
      hurtR: new Animation(spriteSet.baseR, 7, 5, 3, false),
      punch: new Animation(
        spriteSet.attack,
        punchCfg.startIndex,
        punchCfg.numIndices,
        punchCfg.baseFramesPerIndex,
        false
      ),
      punchR: new Animation(
        spriteSet.attackR,
        punchCfg.startIndex,
        punchCfg.numIndices,
        punchCfg.baseFramesPerIndex,
        false
      ),
      kick: new Animation(
        spriteSet.kick || spriteSet.attack,
        kickCfg.startIndex,
        kickCfg.numIndices,
        kickCfg.baseFramesPerIndex,
        false
      ),
      kickR: new Animation(
        spriteSet.kickR || spriteSet.attackR,
        kickCfg.startIndex,
        kickCfg.numIndices,
        kickCfg.baseFramesPerIndex,
        false
      ),
      special: new Animation(
        spriteSet.special || spriteSet.attack,
        specialCfg.startIndex,
        specialNumIndices,
        specialFramesPerIndex,
        false
      ),
      specialR: new Animation(
        spriteSet.specialR || spriteSet.attackR,
        specialCfg.startIndex,
        specialNumIndices,
        specialFramesPerIndex,
        false
      ),
    };

    // Animasi selancar saat pelindung aktif: frame 0..3 gerak, frame 4..5 rem/berhenti
    const surfSprite = spriteSet.activated || spriteSet.base;
    const surfSpriteR = spriteSet.activatedR || spriteSet.baseR;

    anims.surfMove = new Animation(surfSprite, 0, 4, 4, true);
    anims.surfMoveR = new Animation(surfSpriteR, 0, 4, 4, true);
    anims.surfBrake = new Animation(surfSprite, 4, 2, 5, false);
    anims.surfBrakeR = new Animation(surfSpriteR, 4, 2, 5, false);

    if (spriteSet.death || spriteSet.deathR) {
      const deathStartIndex =
        typeof spriteSet.deathStartIndex === "number"
          ? spriteSet.deathStartIndex
          : DEATH_ANIM_CONFIG.startIndex;
      const deathNumIndices =
        typeof spriteSet.deathNumIndices === "number"
          ? spriteSet.deathNumIndices
          : DEATH_ANIM_CONFIG.numIndices;
      const deathFramesPerIndex =
        typeof spriteSet.deathFramesPerIndex === "number"
          ? spriteSet.deathFramesPerIndex
          : DEATH_ANIM_CONFIG.framesPerIndex;

      anims.death = new Animation(
        spriteSet.death || spriteSet.deathR,
        deathStartIndex,
        deathNumIndices,
        deathFramesPerIndex,
        false
      );
      anims.deathR = new Animation(
        spriteSet.deathR || spriteSet.death,
        deathStartIndex,
        deathNumIndices,
        deathFramesPerIndex,
        false
      );
    }

    anims.punch.onIndex(punchCfg.hitIndex, () => {
      if (this.status === PLAYER_STATUS.ALIVE && !this.isInvulnerableFromNetwork()) {
        this.game.doAttack(this.getAttackData("punch", false), this);
      }
    });
    anims.punchR.onIndex(punchCfg.hitIndex, () => {
      if (this.status === PLAYER_STATUS.ALIVE && !this.isInvulnerableFromNetwork()) {
        this.game.doAttack(this.getAttackData("punch", true), this);
      }
    });

    anims.kick.onIndex(kickCfg.hitIndex, () => {
      if (this.status === PLAYER_STATUS.ALIVE && !this.isInvulnerableFromNetwork()) {
        this.game.doAttack(this.getAttackData("kick", false), this);
      }
    });
    anims.kickR.onIndex(kickCfg.hitIndex, () => {
      if (this.status === PLAYER_STATUS.ALIVE && !this.isInvulnerableFromNetwork()) {
        this.game.doAttack(this.getAttackData("kick", true), this);
      }
    });

    anims.special.onIndex(specialHitIndex, () => {
      if (this.status === PLAYER_STATUS.ALIVE && !this.isInvulnerableFromNetwork()) {
        this.triggerSpecialEffect(false);
      }
    });
    anims.specialR.onIndex(specialHitIndex, () => {
      if (this.status === PLAYER_STATUS.ALIVE && !this.isInvulnerableFromNetwork()) {
        this.triggerSpecialEffect(true);
      }
    });

    return anims;
  }

  healHp(amount) {
    if (this.status !== PLAYER_STATUS.ALIVE) return 0;
    if (typeof amount !== "number" || amount <= 0) return 0;
    if (this.hp >= this.maxHp) return 0;

    const prevHp = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + Math.round(amount));
    const healed = this.hp - prevHp;

    if (healed > 0 && this.game && typeof this.game.pushHealEvent === "function") {
      this.game.pushHealEvent(this, healed);
    }

    return healed;
  }

  activateStoneBruiserShield(now = Date.now()) {
    const shieldDuration =
      this.characterPreset?.shieldDurationMs ?? EARTH_SHIELD_IMMUNE_MS;
    this.earthShieldUntil = now + shieldDuration;
    this.wasSurfingMoving = false;
    this.surfHitCooldowns.clear();

    const totalCooldown = Math.max(
      this.specialCooldownMs || EARTH_SHIELD_COOLDOWN_MS,
      shieldDuration + 1000
    );
    this.specialReadyAt = now + totalCooldown;
  }

  triggerSpecialEffect(isRight = false) {
    // Tipe guard / tidak menyerang: kebal 5 detik sambil cooldown berjalan mundur
    if (this.isStoneBruiser()) {
      this.activateStoneBruiserShield(Date.now());
      return;
    }

    const spirit = this.getEffectiveSpirit();

    if (this.specialType === "buff") {
      const buffScale = 1 + spirit * 0.04;
      const healAmount = Math.round(
        (this.characterPreset?.baseHeal ?? 15) * buffScale
      );
      const powerBonus = Math.round(
        (this.characterPreset?.buffPower ?? 6) * buffScale
      );
      const guardBonus = Math.round(
        (this.characterPreset?.buffGuard ?? 6) * buffScale
      );
      const swiftBonus = Math.round(
        (this.characterPreset?.buffSwift ?? 5) * buffScale
      );
      const durationMs = Math.round(
        (this.characterPreset?.buffDurationMs ?? 5000) * (1 + spirit * 0.02)
      );

      this.activeBuff = {
        powerBonus,
        guardBonus,
        swiftBonus,
        expiresAt: Date.now() + durationMs,
      };

      this.recomputeDerivedStats(true);
      if (healAmount > 0) {
        this.healHp(healAmount);
      }

      if (typeof this.characterPreset?.onSpecialBuff === "function") {
        this.characterPreset.onSpecialBuff.call(this, {
          spirit,
          buffScale,
          healAmount,
          durationMs,
        });
      }
      return;
    }

    this.game.doAttack(this.getAttackData("special", isRight), this);
  }

  getSurfContactData(xInput = 0, yInput = 0) {
    const effPower = this.getEffectivePower();
    const dirX = xInput !== 0 ? Math.sign(xInput) : this.facingRight ? 1 : -1;
    const dirY = yInput !== 0 ? Math.sign(yInput) : 0;

    const surfDamage = Math.max(
      8,
      Math.round((this.punchDamage || 18) * 0.4 + effPower * 0.2)
    );

    return {
      type: "surf",
      damage: surfDamage,
      critChance: 0,
      knockback: {
        x: dirX * 14,
        y: dirY * 8,
      },
      hitbox: {
        size: { x: 56, y: 24 },
        offset: { x: -28, y: -12 },
      },
    };
  }

  processSurfCollision(now, xInput, yInput) {
    if (
      !this.game ||
      typeof this.game.checkCollision !== "function" ||
      typeof this.game.doContactHit !== "function"
    ) {
      return;
    }

    for (const [targetId, expiry] of this.surfHitCooldowns.entries()) {
      if (now >= expiry) {
        this.surfHitCooldowns.delete(targetId);
      }
    }

    const contact = this.getSurfContactData(xInput, yInput);

    for (const target of Object.values(this.game.players || {})) {
      if (
        !target ||
        target.id === this.id ||
        target.status !== PLAYER_STATUS.ALIVE ||
        target.isInvulnerableFromNetwork() ||
        this.surfHitCooldowns.has(target.id)
      ) {
        continue;
      }

      if (
        this.game.checkCollision(
          contact.hitbox,
          this.position,
          target.hurtbox,
          target.position
        )
      ) {
        this.surfHitCooldowns.set(target.id, now + SURF_HIT_COOLDOWN_MS);
        this.game.doContactHit(contact, this, target);
      }
    }
  }

  getIdleAnimation() {
    return !this.facingRight ? this.animations["stand"] : this.animations["standR"];
  }

  getRunAnimation() {
    return !this.facingRight ? this.animations["run"] : this.animations["runR"];
  }

  getSurfMoveAnimation() {
    return !this.facingRight
      ? this.animations["surfMove"]
      : this.animations["surfMoveR"];
  }

  getSurfBrakeAnimation() {
    return !this.facingRight
      ? this.animations["surfBrake"]
      : this.animations["surfBrakeR"];
  }

  getAttackAnimation(type) {
    const key = !this.facingRight ? type : `${type}R`;
    return (
      this.animations[key] ||
      this.animations[!this.facingRight ? "punch" : "punchR"]
    );
  }

  getAttackData(type, isRight = false) {
    const effPower = this.getEffectivePower();

    const powerBonus =
      type === "punch"
        ? Math.round(effPower * 0.65)
        : type === "kick"
        ? Math.round(effPower * 0.55)
        : Math.round(effPower * 0.75);

    if (type === "kick") {
      return {
        type: "kick",
        damage: this.kickDamage + powerBonus,
        critChance: this.critChance,
        knockback: { x: isRight ? 18 : -18, y: 0 },
        hitbox: isRight
          ? { size: { x: 64, y: 26 }, offset: { x: 0, y: -13 } }
          : { size: { x: 64, y: 26 }, offset: { x: -64, y: -13 } },
      };
    }

    if (type === "special") {
      if (this.isStoneBruiser()) {
        return {
          type: "guard",
          damage: 0,
          critChance: 0,
          knockback: null,
          hitbox: { size: { x: 0, y: 0 }, offset: { x: 0, y: 0 } },
        };
      }

      if (typeof this.characterPreset?.getSpecialAttackData === "function") {
        const custom = this.characterPreset.getSpecialAttackData.call(
          this,
          isRight
        );
        return {
          ...custom,
          damage: (custom.damage ?? this.specialDamage) + powerBonus,
          critChance: this.critChance,
        };
      }

      return {
        type: "special",
        damage: this.specialDamage + powerBonus,
        critChance: this.critChance,
        knockback: { x: isRight ? 26 : -26, y: 0 },
        hitbox: isRight
          ? { size: { x: 56, y: 24 }, offset: { x: 8, y: -12 } }
          : { size: { x: 56, y: 24 }, offset: { x: -64, y: -12 } },
      };
    }

    return {
      type: "punch",
      damage: this.punchDamage + powerBonus,
      critChance: this.critChance,
      knockback: { x: isRight ? 8 : -8, y: 0 },
      hitbox: isRight
        ? { size: { x: 56, y: 24 }, offset: { x: 0, y: -12 } }
        : { size: { x: 56, y: 24 }, offset: { x: -56, y: -12 } },
    };
  }

  canSelectCharacter() {
    return (
      this.status === PLAYER_STATUS.SELECTING &&
      Boolean(this.accountId || this.isGuest) &&
      this.networkState === NETWORK_STATE.ONLINE
    );
  }

  selectAndSpawn(characterId) {
    if (!this.canSelectCharacter()) {
      return false;
    }

    const preset =
      CHARACTER_ROSTER[characterId] || CHARACTER_ROSTER[DEFAULT_CHARACTER_ID];

    this.characterPreset = preset;
    this.characterId = preset.id;
    this.characterName = preset.name;
    this.spriteSet = {
      ...CHARACTER_ROSTER[DEFAULT_CHARACTER_ID].spriteSet,
      ...(preset.spriteSet || {}),
    };
    this.animations = this.buildAnimations(this.spriteSet);

    this.power = preset.power ?? 20;
    this.guard = preset.guard ?? preset.defense ?? 12;
    this.swift = preset.swift ?? 12;
    this.spirit = preset.spirit ?? 12;

    this.baseMaxHp = preset.maxHp ?? 100;
    this.maxEnergy = preset.maxEnergy ?? 100;
    this.energy = this.maxEnergy;
    this.energyRegen = preset.energyRegen ?? 15;
    this.specialEnergyCost = preset.specialEnergyCost ?? 35;
    this.critChance = preset.critChance ?? 14;

    this.baseMovespeed = { ...(preset.movespeed || { x: 6, y: 4 }) };
    this.punchDamage = preset.punchDamage ?? 21;
    this.kickDamage = preset.kickDamage ?? 26;
    this.specialDamage =
      preset.specialType === "guard" ? 0 : preset.specialDamage ?? 34;
    this.specialType = preset.specialType || "damage";
    this.baseSpecialCooldownMs = preset.specialCooldownMs ?? SPECIAL_COOLDOWN_MS;
    this.tint = preset.tint;
    this.specialReadyAt = 0;
    this.earthShieldUntil = 0;
    this.wasSurfingMoving = false;
    this.surfHitCooldowns.clear();
    this.idleRegenElapsedMs = 0;
    this.activeBuff = null;
    this.hasDeathAnimation = false;

    this.recomputeDerivedStats(false);
    this.hp = this.maxHp;

    const offsetX = Math.floor(Math.random() * 160) - 80;
    const offsetY = Math.floor(Math.random() * 100) - 50;
    this.position.x = this.spawnPosition.x + offsetX;
    this.position.y = this.spawnPosition.y + offsetY;
    this.clampPosition();

    this.input = {};
    this.action = actions.NONE;
    this.facingRight = Math.random() >= 0.5;
    this.animation = this.getIdleAnimation();
    this.animation.reset();

    this.hasSelectedCharacter = true;
    this.unlimitedSession = true;
    this.isAfk = false;
    this.lastActivityAt = Date.now();
    this.status = PLAYER_STATUS.ALIVE;
    this.respawnEndTime = 0;

    if (!this.isGuest && this.accountId) {
      recordMatchStart(this.accountId, this.characterId);
    }
    return true;
  }

  clampPosition() {
    this.position.x = Math.max(
      this.arena.minX,
      Math.min(this.arena.maxX, this.position.x)
    );
    this.position.y = Math.max(
      this.arena.minY,
      Math.min(this.arena.maxY, this.position.y)
    );
  }

  applyKnockback(kb) {
    if (!kb || this.isInvulnerableFromNetwork() || this.isEarthShieldActive()) {
      return;
    }
    this.position.x += kb.x || 0;
    this.position.y += kb.y || 0;
    this.clampPosition();
  }

  update() {
    const now = Date.now();

    if (
      this.connectionBannerLabel === "CONNECTED" &&
      now >= this.connectedBannerUntil
    ) {
      this.connectionBannerLabel = null;
      this.connectedBannerUntil = 0;
    }

    if (this.status === PLAYER_STATUS.ALIVE) {
      this.isAfk = now - this.lastActivityAt >= AFK_THRESHOLD_MS;
    } else if (this.status === PLAYER_STATUS.DEAD) {
      this.isAfk = false;
      if (this.hasDeathAnimation && this.animation) {
        this.animation.update();
      }
      if (now >= this.respawnEndTime) {
        this.status = PLAYER_STATUS.SELECTING;
        this.respawnEndTime = 0;
      }
      return;
    } else {
      this.isAfk = false;
      return;
    }

    if (this.isInvulnerableFromNetwork()) {
      this.input = {};
      if (this.action === actions.NONE) {
        this.animation = this.getIdleAnimation();
      }
      this.animation.update();
      return;
    }

    if (this.activeBuff && now >= this.activeBuff.expiresAt) {
      this.activeBuff = null;
      this.recomputeDerivedStats(true);
    }

    if (this.energy < this.maxEnergy) {
      this.energy = Math.min(
        this.maxEnergy,
        this.energy + this.energyRegen * TICK_DELTA_SEC
      );
    }

    let xInput = 0;
    if (this.input.left) xInput--;
    if (this.input.right) xInput++;
    let yInput = 0;
    if (this.input.up) yInput--;
    if (this.input.down) yInput++;

    const isMoving = xInput !== 0 || yInput !== 0;
    const isSurfing = this.isEarthShieldActive(now);

    if (!isSurfing && this.surfHitCooldowns.size > 0) {
      this.surfHitCooldowns.clear();
    }

    if (isMoving || this.hp >= this.maxHp) {
      this.idleRegenElapsedMs = 0;
    } else {
      this.idleRegenElapsedMs += TICK_DELTA_SEC * 1000;
      if (this.idleRegenElapsedMs >= IDLE_HEAL_INTERVAL_MS) {
        this.idleRegenElapsedMs -= IDLE_HEAL_INTERVAL_MS;
        const healAmount = Math.max(0, Math.round(this.energyRegen || 0));
        this.healHp(healAmount);
        if (this.hp >= this.maxHp) {
          this.idleRegenElapsedMs = 0;
        }
      }
    }

    this.animation.update();

    switch (this.action) {
      case actions.NONE: {
        const speedMult = isSurfing ? SURF_SPEED_MULTIPLIER : 1;
        this.position.x += xInput * this.movespeed.x * speedMult;
        this.position.y += yInput * this.movespeed.y * speedMult;
        this.clampPosition();

        if (xInput > 0) this.facingRight = true;
        else if (xInput < 0) this.facingRight = false;

        if (isSurfing) {
          if (isMoving) {
            const targetMoveAnim = this.getSurfMoveAnimation();
            if (this.animation !== targetMoveAnim) {
              this.animation = targetMoveAnim;
              this.animation.reset();
            }
            this.wasSurfingMoving = true;
            this.processSurfCollision(now, xInput, yInput);
          } else {
            if (this.wasSurfingMoving) {
              const targetBrakeAnim = this.getSurfBrakeAnimation();
              this.animation = targetBrakeAnim;
              this.animation.reset();
              this.wasSurfingMoving = false;
            } else {
              const isBrakeAnim =
                this.animation === this.animations.surfBrake ||
                this.animation === this.animations.surfBrakeR;
              if (!isBrakeAnim || this.animation.isDone) {
                this.animation = this.getIdleAnimation();
              }
            }
          }
        } else {
          this.wasSurfingMoving = false;
          if (xInput === 0 && yInput === 0) {
            this.animation = this.getIdleAnimation();
          } else {
            this.animation = this.getRunAnimation();
          }
        }

        if (
          this.input.special &&
          now >= this.specialReadyAt &&
          (this.specialEnergyCost <= 0 || this.energy >= this.specialEnergyCost)
        ) {
          this.energy = Math.max(0, this.energy - (this.specialEnergyCost || 0));
          this.action = actions.ATTACK.SPECIAL;
          this.wasSurfingMoving = false;

          if (this.isStoneBruiser()) {
            this.activateStoneBruiserShield(now);
          } else {
            this.specialReadyAt = now + this.specialCooldownMs;
          }

          this.animation = this.getAttackAnimation("special");
          this.animation.reset();
        } else if (this.input.kick) {
          this.action = actions.ATTACK.KICK;
          this.wasSurfingMoving = false;
          this.animation = this.getAttackAnimation("kick");
          this.animation.reset();
        } else if (this.input.attack) {
          this.action = actions.ATTACK.PUNCH;
          this.wasSurfingMoving = false;
          this.animation = this.getAttackAnimation("punch");
          this.animation.reset();
        }
        break;
      }

      case actions.HURT:
        if (this.animation.isDone) {
          this.action = actions.NONE;
          this.animation = this.getIdleAnimation();
        }
        break;

      case actions.ATTACK.PUNCH:
      case actions.ATTACK.KICK:
      case actions.ATTACK.SPECIAL:
        if (this.animation.isDone) {
          this.action = actions.NONE;
          this.animation = this.getIdleAnimation();
        }
        break;
    }
  }

  setButton(button, value) {
    if (this.status !== PLAYER_STATUS.ALIVE || this.isInvulnerableFromNetwork()) {
      return;
    }
    if (value) {
      this.recordActivity(Date.now());
    }
    this.input[button] = value;
  }

  takeDamage(amount = 20, knockback = null) {
    if (this.status !== PLAYER_STATUS.ALIVE || this.isInvulnerableFromNetwork()) {
      return 0;
    }

    if (this.isEarthShieldActive()) {
      return 0;
    }

    this.applyKnockback(knockback);
    this.hp = Math.max(0, this.hp - amount);

    if (this.hp <= 0) {
      this.hp = 0;
      this.activeBuff = null;
      this.earthShieldUntil = 0;
      this.wasSurfingMoving = false;
      this.surfHitCooldowns.clear();
      this.idleRegenElapsedMs = 0;
      this.input = {};
      this.status = PLAYER_STATUS.DEAD;
      this.respawnEndTime = Date.now() + RESPAWN_COOLDOWN_MS;

      const hasDeath = Boolean(this.animations?.death && this.animations?.deathR);
      this.hasDeathAnimation = hasDeath;

      if (hasDeath) {
        this.action = actions.DEATH;
        this.animation = !this.facingRight
          ? this.animations.death
          : this.animations.deathR;
        this.animation.reset();
      } else {
        this.action = actions.NONE;
      }
      return amount;
    }

    this.action = actions.HURT;
    this.animation = !this.facingRight
      ? this.animations.hurt
      : this.animations.hurtR;
    this.animation.reset();
    return amount;
  }

  hurt() {
    this.takeDamage(20);
  }

  isCorpseVisible() {
    return (
      this.hasDeathAnimation &&
      (this.status === PLAYER_STATUS.DEAD ||
        this.status === PLAYER_STATUS.SELECTING)
    );
  }

  getDrawInfo() {
    const now = Date.now();
    const specialRemainingMs = Math.max(0, this.specialReadyAt - now);
    const shieldRemainingMs = Math.max(0, this.earthShieldUntil - now);
    const isCorpse = this.isCorpseVisible();

    return {
      id: this.id,
      username: this.username || this.characterName || "Fighter",
      status: isCorpse ? PLAYER_STATUS.DEAD : this.status,
      isCorpse,
      isAfk: Boolean(this.isAfk && this.status === PLAYER_STATUS.ALIVE && !isCorpse),
      networkState: this.networkState,
      connectionBannerLabel: this.connectionBannerLabel,
      action: this.action,
      characterId: this.characterId,
      characterName: this.characterName,
      earthShieldActive: this.isEarthShieldActive(now),
      shieldRemainingMs,
      tint: this.tint,
      hp: this.hp,
      maxHp: this.maxHp,
      energy: Math.round(this.energy),
      maxEnergy: this.maxEnergy,
      specialEnergyCost: this.specialEnergyCost,
      stats: {
        power: this.getEffectivePower(),
        guard: this.getEffectiveGuard(),
        swift: this.getEffectiveSwift(),
        spirit: this.getEffectiveSpirit(),
        critChance: this.critChance,
        dodgeChance: this.dodgeChance,
      },
      specialRemainingMs,
      specialCooldownMs: this.specialCooldownMs,
      position: this.position,
      facingRight: this.facingRight,
      animation: {
        spriteKey: this.animation.spriteKey,
        index: this.animation.getDrawIndex(),
      },
    };
  }

  getSelfStatus() {
    const now = Date.now();
    const remainingMs =
      this.status === PLAYER_STATUS.DEAD
        ? Math.max(0, this.respawnEndTime - now)
        : 0;
    const specialRemainingMs = Math.max(0, this.specialReadyAt - now);
    const shieldRemainingMs = Math.max(0, this.earthShieldUntil - now);

    return {
      id: this.id,
      authenticated: Boolean(this.accountId || this.isGuest),
      isGuest: Boolean(this.isGuest),
      unlimitedSession: Boolean(this.unlimitedSession),
      isAfk: Boolean(this.isAfk),
      username: this.username || null,
      resumeToken: this.isGuest ? null : this.resumeToken || null,
      status: this.status,
      networkState: this.networkState,
      connectionBannerLabel: this.connectionBannerLabel,
      characterId: this.characterId,
      earthShieldActive: this.isEarthShieldActive(now),
      shieldRemainingMs,
      energy: Math.round(this.energy),
      maxEnergy: this.maxEnergy,
      specialEnergyCost: this.specialEnergyCost,
      respawnRemainingMs: remainingMs,
      specialRemainingMs,
      specialCooldownMs: this.specialCooldownMs,
    };
  }
}

CharacterHandler.CHARACTER_ROSTER = CHARACTER_ROSTER;
CharacterHandler.PLAYER_STATUS = PLAYER_STATUS;
CharacterHandler.NETWORK_STATE = NETWORK_STATE;
CharacterHandler.RESPAWN_COOLDOWN_MS = RESPAWN_COOLDOWN_MS;
CharacterHandler.AFK_THRESHOLD_MS = AFK_THRESHOLD_MS;

module.exports = CharacterHandler;