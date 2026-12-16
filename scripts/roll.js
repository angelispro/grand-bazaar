/**
 * grand-bazaar | roll.js
 *
 * Deciding whose dice these are.
 *
 * Epic Rolls 5e is a lovely way to run a haggle, and it is not installed
 * everywhere. When it is absent the module used to fall back to
 * `actor.rollSkill()` on the GM's client, which is to say the GM rolled the
 * player's character -- the exact complaint that was reported against the Epic
 * Rolls path, reintroduced as a "graceful" degradation of it.
 *
 * So the fallback routes the check to whoever owns the character, and only
 * rolls GM-side when there is genuinely nobody to ask.
 *
 * Note for anyone reading the history: an earlier `gbPickRoller` was deleted
 * because it was solving a problem that did not exist -- choosing which client
 * HOSTS an Epic Roll, which is not ours to choose. This is a different
 * question. Without Epic Rolls there is no ceremony and no host, only a client
 * that must be asked to roll, and picking it is the whole job.
 *
 * Pure. No Foundry globals, at load time or call time.
 */

/** How long to wait for a player to answer before giving up, in ms. */
const GB_ROLL_TIMEOUT_MS = 120000;

/**
 * Who should roll this check.
 *
 * Takes plain records rather than User documents so the choice is testable:
 * `{ id, name, active, isGM, owns }`.
 *
 * @param {Array<{id: string, name: string, active: boolean, isGM: boolean, owns: boolean}>} users
 * @param {string} [requestedBy]  the user who asked, if a player asked
 * @returns {{userId: string|null, reason: "requester"|"owner"|"gm"|"nobody", name: string}}
 */
function gbChooseRoller(users, requestedBy = null) {
  const list = (users ?? []).filter(u => u?.id);
  const connectedOwners = list.filter(u => u.active && u.owns && !u.isGM);

  // The player who asked, if they own the character. Almost always the answer,
  // and worth checking first: with two owners connected, the one who clicked
  // the button is unambiguously the one expecting to roll.
  const asked = connectedOwners.find(u => u.id === requestedBy);
  if (asked) return { userId: asked.id, reason: "requester", name: asked.name };

  if (connectedOwners.length) {
    return { userId: connectedOwners[0].id, reason: "owner", name: connectedOwners[0].name };
  }

  // Nobody who owns this character is connected. The GM rolls, and is told why
  // rather than left to wonder whether the request went astray.
  const gm = list.find(u => u.active && u.isGM);
  if (gm) return { userId: gm.id, reason: "gm", name: gm.name };

  return { userId: null, reason: "nobody", name: "" };
}

/**
 * Read a total out of a dnd5e skill roll, whatever shape it came back in.
 *
 * `rollSkill` has returned a Roll, an array of Rolls, and (when cancelled) null
 * across the 3.x-5.x line, so this reads defensively rather than assuming.
 *
 * @param {*} roll
 * @returns {number|null}
 */
function gbReadSkillRoll(roll) {
  const first = Array.isArray(roll) ? roll[0] : roll;
  const total = first?.total ?? first?.roll?.total;
  return Number.isFinite(Number(total)) ? Number(total) : null;
}

/**
 * Whether a roll came up a natural 1: dnd5e's own flag on its D20Roll, else
 * the kept d20 of a roll's data (an Epic Roll's result carries its roll as
 * data). With advantage or disadvantage only the kept die counts.
 *
 * @param {object|object[]} roll  a Roll, its data, an Epic Roll result, or dnd5e's array of them
 * @returns {boolean}
 */
function gbRollFumbled(roll) {
  const first = Array.isArray(roll) ? roll[0] : roll;
  if (typeof first?.isFumble === "boolean") return first.isFumble;
  // Epic Rolls 7 hands back the system's verdict beside the roll: { check: { criticalFailure } }.
  if (typeof first?.check?.criticalFailure === "boolean") return first.check.criticalFailure;
  if (typeof first?.roll?.isFumble === "boolean") return first.roll.isFumble;
  const terms = first?.terms ?? first?.roll?.terms ?? [];
  const d20 = terms.find(t => Number(t?.faces) === 20);
  if (d20) {
    const kept = (d20.results ?? []).filter(r => r?.active !== false && !r?.discarded);
    return Number(kept[0]?.result) === 1;
  }
  // An Epic Roll's result carries only its total and formula ("1d20 + 5"):
  // the natural is the total less the formula's fixed numbers, when the d20 is
  // its only die. Another die in it (a guidance d4) and the natural is unknown.
  const formula = String(first?.roll?.formula ?? first?.formula ?? "");
  const total = Number(first?.roll?.total ?? first?.total ?? first?.value);
  if (!formula || !Number.isFinite(total)) return false;
  const rest = formula.replace(/\s+/g, "").replace(/^1d20/i, "");
  if (/d/i.test(rest) || !/^([+-]\d+)*$/.test(rest)) return false;
  const fixed = (rest.match(/[+-]\d+/g) ?? []).reduce((sum, n) => sum + Number(n), 0);
  return total - fixed === 1;
}

Object.assign(globalThis, { GB_ROLL_TIMEOUT_MS });

(globalThis.GB_RAN ??= new Set()).add("scripts/roll.js");
