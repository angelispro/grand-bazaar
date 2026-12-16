/**
 * grand-bazaar | place.js
 *
 * Putting a new shop's token where the GM actually wants it.
 *
 * It used to drop at the centre of the current view, which is only ever right
 * by accident: you make a shop while looking at the whole town and then drag it
 * to the building it belongs in. So the token now follows the cursor and lands
 * where you click, the way dragging one out of the sidebar does.
 *
 * The awkward part is that this is a modal state on the canvas with several
 * ways out -- click, right-click, Escape, changing scene, closing the window --
 * and every one of them has to remove every listener. A half-cleaned placement
 * leaves a ghost sprite stuck to the cursor and swallows the next click on the
 * canvas, which reads as Foundry being broken rather than this module being
 * careless. Hence one teardown, called from all of them.
 */

/**
 * Let the GM place a token for this actor by moving the mouse and clicking.
 *
 * @param {Actor} actor
 * @param {object} [options]
 * @param {boolean} [options.snap]  snap to the grid (Shift inverts this, as elsewhere)
 * @param {boolean} [options.hidden]  place it hidden from players (Alt inverts this,
 *   as it does on Foundry's own drag, where Alt means hidden)
 * @returns {Promise<TokenDocument|null>} the placed token, or null if cancelled
 */
async function gbPlaceTokenByHand(actor, { snap = true, hidden = false } = {}) {
  const scene = game.scenes?.current;
  if (!scene || !canvas?.ready) {
    gbWarn("Place.NoScene", { actor: actor.name });
    return null;
  }

  const proto = await actor.getTokenDocument();
  const preview = gbBuildPlacementPreview(proto);
  if (!preview) return null;

  gbInfo(hidden ? "Place.ClickToPlaceHidden" : "Place.ClickToPlace", { actor: actor.name });

  const point = await gbPickCanvasPoint(preview, { snap, hidden });
  if (!point) return null;

  // getTokenDocument again rather than reusing the preview's document: the
  // first one was made only to read width, height and texture, and a token
  // created from a document that has already been through a canvas layer
  // carries state that does not belong in the scene.
  const data = await actor.getTokenDocument({ x: point.x, y: point.y, hidden: point.hidden });
  const [placed] = await scene.createEmbeddedDocuments("Token", [data.toObject()]);
  return placed ?? null;
}

/**
 * A sprite that follows the cursor, sized like the token that will be created.
 *
 * Added to the token layer's own preview container, which Foundry already
 * clears when the layer is torn down -- so a scene change during placement
 * cannot strand it.
 *
 * @param {TokenDocument} proto
 * @returns {PIXI.Sprite|null}
 */
function gbBuildPlacementPreview(proto) {
  try {
    const size = canvas.grid?.size ?? 100;
    const texture = PIXI.Texture.from(proto.texture?.src || "icons/svg/mystery-man.svg");

    const sprite = new PIXI.Sprite(texture);
    sprite.width = (Number(proto.width) || 1) * size;
    sprite.height = (Number(proto.height) || 1) * size;
    sprite.alpha = 0.6;
    sprite.eventMode = "none";   // never eat the click we are waiting for

    canvas.tokens?.preview?.addChild(sprite);
    return sprite;
  } catch (err) {
    console.warn("Angel's Emporium | could not build a placement preview:", err);
    return null;
  }
}

/**
 * Wait for the GM to click a point on the canvas.
 *
 * Resolves with the token's top-left corner, because that is what
 * TokenDocument's x/y mean; the cursor is treated as the token's centre, which
 * is what makes dropping one feel like putting it somewhere rather than
 * offsetting it down and right.
 *
 * @param {PIXI.Sprite|null} preview
 * @param {object} options
 * @returns {Promise<{x: number, y: number}|null>}
 */
function gbPickCanvasPoint(preview, { snap = true, hidden = false } = {}) {
  return new Promise((resolve) => {
    const stage = canvas.stage;
    let done = false;

    // One teardown, called from every exit. See the header.
    const finish = (result) => {
      if (done) return;
      done = true;
      stage.off("pointermove", onMove);
      stage.off("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
      Hooks.off("canvasTearDown", onTearDown);
      preview?.destroy?.();
      resolve(result);
    };

    const at = (event) => {
      const raw = event.getLocalPosition(canvas.tokens);
      const size = canvas.grid?.size ?? 100;
      const w = (preview?.width ?? size), h = (preview?.height ?? size);
      // Cursor is the centre of the token, so the corner is half a token back.
      const corner = { x: raw.x - w / 2, y: raw.y - h / 2 };

      // Shift inverts snapping, matching how Foundry's own drag behaves, so a
      // GM who already knows that shortcut does not have to learn another.
      const wantSnap = event.shiftKey ? !snap : snap;
      if (!wantSnap) return corner;
      return canvas.tokens?.getSnappedPoint?.(corner) ?? canvas.grid?.getSnappedPoint?.(corner, {}) ?? corner;
    };

    const onMove = (event) => {
      if (!preview) return;
      const p = at(event);
      preview.position.set(p.x, p.y);
    };

    const onDown = (event) => {
      // Right-click cancels. Reading the original DOM event because PIXI's
      // normalised button is not reliable across the versions in the wild.
      const button = event.button ?? event.data?.originalEvent?.button ?? 0;
      if (button !== 0) return finish(null);
      const p = at(event);
      finish({ x: Math.round(p.x), y: Math.round(p.y), hidden: event.altKey ? !hidden : hidden });
    };

    const onKey = (event) => {
      if (event.key !== "Escape") return;
      // Swallowed, or Escape would also close whatever is behind this.
      event.preventDefault();
      event.stopPropagation();
      finish(null);
    };

    const onTearDown = () => finish(null);

    stage.on("pointermove", onMove);
    stage.on("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    Hooks.once("canvasTearDown", onTearDown);
  });
}

(globalThis.GB_RAN ??= new Set()).add("scripts/place.js");
