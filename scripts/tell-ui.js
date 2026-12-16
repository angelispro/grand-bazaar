/**
 * grand-bazaar | tell-ui.js
 *
 * Saying something to one particular client.
 *
 * Most of this module speaks to whoever is looking at it, and that is usually
 * right. It is wrong in one place: Item Piles routes a merchant trade through
 * the GM's client, so when the stolen-goods screen refuses a sale, the warning
 * saying why goes to the GM -- who pressed nothing -- and the player who did
 * press the button watches the dialog sit there and nothing happen. Measured
 * live twice before it was fixed: from the player's chair the Sell button was
 * simply broken, and the only explanation was a chat card behind the window.
 *
 * So: a socket message addressed to one user, carrying a key rather than a
 * sentence. The key matters. Sending finished English would hand the recipient
 * whatever language the sender happens to run in, and this module has a lang
 * file precisely so that does not happen.
 */

/** Socket message kind, on the channel everything else here already shares. */
GB_MSG.TELL = "tell";

/**
 * The notification levels a message off the wire may ask for.
 *
 * A whitelist because the level indexes `ui.notifications`, and taking that
 * straight from a socket payload is handing any client a way to call an
 * arbitrary method on it.
 */
const GB_TELL_LEVELS = Object.freeze(["info", "warn", "error"]);

/**
 * Tell one user something, wherever they are sitting.
 *
 * @param {string} userId
 * @param {"info"|"warn"|"error"} level
 * @param {string} key      without the namespace
 * @param {object} [data]   values for {placeholders}
 * @returns {void}
 */
function gbTellUser(userId, level, key, data = null) {
  if (!userId || !key) return;
  const safe = GB_TELL_LEVELS.includes(level) ? level : "info";

  // No round trip to say something to yourself.
  if (userId === game.user?.id) {
    gbNotify(safe, key, data);
    return;
  }

  game.socket.emit(GB_SOCKET, { kind: GB_MSG.TELL, toUserId: userId, level: safe, key, data });
}

/**
 * A client receiving one.
 * @param {object} data
 */
function gbOnTell(data, senderId = null) {
  if (data?.kind !== GB_MSG.TELL) return;
  if (data.toUserId !== game.user?.id) return;
  // 0.179.0: only a GM's screen tells a player something; a player's console cannot put words on another player's screen.
  if (!game.user?.isGM && !game.users?.get?.(String(senderId ?? ""))?.isGM) return;

  const level = GB_TELL_LEVELS.includes(data.level) ? data.level : "info";
  gbNotify(level, data.key, data.data ?? null);
}

/**
 * Ask the GM's client that writes to do something for this player. With no
 * GM connected nothing is sent and the player hears why (noGm); otherwise the
 * request goes, and the player hears it went (asked, when there is one).
 *
 * @param {string} kind
 * @param {object} [payload]
 * @param {{asked?: string|null, askedData?: object|null, noGm?: string}} [opts]
 * @returns {boolean} whether it was sent
 */
function gbAskGM(kind, payload = {}, { asked = null, askedData = null, noGm = "Haggle.NoGm" } = {}) {
  if (!game.users?.activeGM) {
    gbWarn(noGm);
    return false;
  }
  game.socket.emit(GB_SOCKET, { ...payload, kind, userId: game.user.id });
  if (asked) gbInfo(asked, askedData);
  return true;
}

/**
 * A player's request, as the GM's client that writes takes it: who sent it,
 * the character it names (which that user must own), and the shop when it
 * names one. The sender is the user Foundry's server names (the second
 * argument a socket listener gets), never the userId the message carries,
 * which a player could write as anyone's: the GM's, who owns every character.
 * Null when it is not this client's to act on, or the sender owns nobody named.
 *
 * @param {object} data
 * @param {string|null} [senderId]
 * @returns {Promise<{user: User, actor: Actor, merchant: Actor|null}|null>}
 */
async function gbFromRequest(data, senderId = null) {
  if (!gbResponsibleGM()) return null;
  const from = senderId;
  const user = from ? game.users?.get?.(String(from)) : null;
  const actor = data?.actorUuid ? await fromUuid(data.actorUuid) : null;
  if (!user || !actor) return null;
  if (!actor.testUserPermission?.(user, "OWNER")) {
    console.warn(`Angel's Emporium | a ${data.kind} named ${actor.name} (${actor.uuid}), which ${user.id} does not own. Nothing was done.`);
    return null;
  }
  const merchant = data.merchantUuid ? await fromUuid(data.merchantUuid) : null;
  // A shop it names must be one of ours (0.153.0): a forged request named a
  // player's own character as the shop, and sold to it, or charged a fee into it.
  if (data.merchantUuid && !(typeof gbShopData === "function" && gbShopData(merchant))) {
    console.warn(`Angel's Emporium | a ${data.kind} named ${merchant?.name ?? data.merchantUuid} as the shop, which is no shop. Nothing was done.`);
    return null;
  }
  return { user, actor, merchant };
}

/**
 * Why a shop will not trade, haggle or be stolen from now, or "" when it will
 * (0.153.0): not one of our shops at all (or a loot pile, not a merchant), or
 * shut for the night. Asked on the GM's side of every request that moves its
 * goods or its prices.
 *
 * @param {Actor|null} merchant
 * @returns {""|"notShop"|"closed"}
 */
function gbShopRefusal(merchant) {
  const shop = typeof gbShopData === "function" ? gbShopData(merchant) : null;
  if (!shop || (shop.pileKind ?? "merchant") !== "merchant") return "notShop";
  if (foundry.utils.getProperty(merchant, `flags.${GB_IP}.data.openTimes.status`) === "closed") return "closed";
  return "";
}

Object.assign(globalThis, { GB_TELL_LEVELS });

/**
 * A request the GM closed without acting on, said to whoever asked. Only to a
 * player: a GM who closed their own window knows.
 * @param {string|null} requestedBy  the asking user's id
 * @param {string} key
 * @param {object} [data]
 */
function gbTellDeclined(requestedBy, key, data = {}) {
  if (!requestedBy || requestedBy === game.user?.id) return;
  gbTellUser(requestedBy, "info", key, data);
}

(globalThis.GB_RAN ??= new Set()).add("scripts/tell-ui.js");
