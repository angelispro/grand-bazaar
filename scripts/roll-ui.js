/**
 * grand-bazaar | roll-ui.js
 *
 * Asking a player's own client to roll their own character.
 *
 * The module already has a socket, used one way: player asks, GM decides. This
 * adds the return leg, so a check can be handed out and its total handed back.
 *
 * The GM's side awaits a reply and gives up after a timeout, because a player
 * who wanders off must not leave a haggle hanging forever with the prompt
 * already dismissed and nothing to show for it.
 */

GB_MSG.ROLL_REQUEST = "rollRequest";
GB_MSG.ROLL_RESULT = "rollResult";

/** Requests this client is waiting on: id -> resolve. GM side only. */
const GB_PENDING_ROLLS = new Map();

/**
 * Ask whoever owns this character to roll, and wait for the total.
 *
 * @param {object} args
 * @param {Actor} args.actor
 * @param {string} args.skill
 * @param {number} args.dc
 * @param {string} args.label
 * @param {string|null} [args.requestedBy]
 * @returns {Promise<number|null>} the total, or null if cancelled, refused or unanswered
 */
async function gbRequestPlayerRoll({ actor, skill, tool = null, advantage = false, disadvantage = false, dc, label, requestedBy = null, wantNatural = false }) {
  const users = game.users.map(u => ({
    id: u.id, name: u.name, active: u.active, isGM: u.isGM,
    owns: actor.testUserPermission(u, "OWNER")
  }));

  const choice = gbChooseRoller(users, requestedBy);

  if (choice.reason === "nobody") return null;

  // Nobody who owns the character is here, so the GM rolls it. Said out loud:
  // silently rolling someone else's character is the behaviour this whole file
  // exists to avoid, and doing it without a word is worse than doing it.
  if (choice.reason === "gm" || choice.userId === game.user.id) {
    if (choice.reason === "gm") {
      gbInfo("Roll.NoOwnerConnected", { actor: actor.name });
    }
    return gbRollLocally({ actor, skill, tool, advantage, disadvantage, dc, label, wantNatural });
  }

  const requestId = foundry.utils.randomID();
  const waiting = new Promise((resolve) => {
    // What the answer is handed back as: a total, or with the die (wantNatural).
    GB_PENDING_ROLLS.set(requestId, { from: choice.userId, resolve: (total, fumble) =>
      resolve(wantNatural && total !== null ? { total, fumble: !!fumble } : total) });
    setTimeout(() => {
      if (!GB_PENDING_ROLLS.has(requestId)) return;
      GB_PENDING_ROLLS.delete(requestId);
      gbWarn("Roll.TimedOut", { choice: choice.name });
      resolve(null);
    }, GB_ROLL_TIMEOUT_MS);
  });

  game.socket.emit(GB_SOCKET, {
    kind: GB_MSG.ROLL_REQUEST,
    requestId, toUserId: choice.userId,
    actorUuid: actor.uuid, skill, tool, advantage, disadvantage, dc, label
  });

  gbInfo("Roll.Waiting", { choice: choice.name });
  return waiting;
}

/**
 * Roll on this client. Used by the player who was asked, and by a GM who has
 * nobody to ask.
 *
 * @param {object} args
 * @returns {Promise<number|null>}
 */
async function gbRollLocally({ actor, skill, tool = null, advantage = false, disadvantage = false, dc, label, wantNatural = false }) {
  try {
    // The dialog is deliberately left on: advantage, guidance and a bardic
    // inspiration die are exactly the things a player wants to declare when
    // haggling, and suppressing the dialog would take that away to save a click.
    // A tool check (salvage by hand) goes the same way as a skill check.
    const message = { data: { flavor: `${label}${Number.isFinite(dc) ? ` (DC ${dc})` : ""}` } };
    // Advantage (someone helping) is asked of dnd5e, which opens its roll
    // window with Advantage already chosen.
    // Only what is asked: an explicit false would override the sheet's own
    // advantage or disadvantage (a Poisoned character's), which dnd5e lays
    // under what is passed here.
    const asked = { ...(advantage ? { advantage: true } : {}), ...(disadvantage ? { disadvantage: true } : {}) };
    const roll = tool ? await actor.rollToolCheck?.({ tool, ...asked }, {}, message)
      : await actor.rollSkill?.({ skill, ...asked }, {}, message);
    const total = gbReadSkillRoll(roll);
    // A natural 1 too, for a check that asks (a rare craft by hand).
    return wantNatural && total !== null ? { total, fumble: gbRollFumbled(roll) } : total;
  } catch (err) {
    console.error("Angel's Emporium | the skill roll failed:", err);
    return null;
  }
}

/**
 * A player's client receiving a request to roll.
 * @param {object} data
 */
async function gbOnRollRequest(data, senderId = null) {
  if (data?.kind !== GB_MSG.ROLL_REQUEST) return;
  if (data.toUserId !== game.user.id) return;
  // 0.179.0: only a GM's screen asks for a roll, and only of a character this player owns.
  if (!game.users?.get?.(String(senderId ?? ""))?.isGM) return;

  const found = await fromUuid(data.actorUuid);
  const actor = found?.isOwner ? found : null;
  // Always with the die: the asker decides whether it wants it.
  const rolled = actor
    ? await gbRollLocally({ actor, skill: data.skill, tool: data.tool, advantage: !!data.advantage, disadvantage: !!data.disadvantage, dc: data.dc, label: data.label, wantNatural: true })
    : null;

  game.socket.emit(GB_SOCKET, { kind: GB_MSG.ROLL_RESULT, requestId: data.requestId, total: rolled?.total ?? null, fumble: !!rolled?.fumble });
}

/**
 * The GM's client receiving the answer.
 * @param {object} data
 */
function gbOnRollResult(data, senderId = null) {
  if (data?.kind !== GB_MSG.ROLL_RESULT) return;
  const pending = GB_PENDING_ROLLS.get(data.requestId);
  if (!pending) return;   // ours to ignore: another GM asked, or it already timed out
  // Every client saw the request; only the player it was asked of answers it.
  if (senderId !== pending.from) return;
  const { resolve } = pending;
  GB_PENDING_ROLLS.delete(data.requestId);
  const total = data.total === null || data.total === undefined || !Number.isFinite(Number(data.total)) ? null : Number(data.total);
  resolve(total, !!data.fumble);
}

Object.assign(globalThis, { GB_PENDING_ROLLS });

(globalThis.GB_RAN ??= new Set()).add("scripts/roll-ui.js");
