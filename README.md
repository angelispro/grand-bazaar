# Angel's Emporium

Shops, markets and the trade around them for Foundry VTT and dnd5e, built on
Item Piles.

Pick a trade, a party level and a settlement size, and get a stocked, priced,
named shop drawn from the compendiums you already have. Or build a whole town,
or a region of them, in one go. Then play it: haggle, sell, steal, order things
in, have gear made or improved, and, if you want them, harvest parts from what
the party kills and craft with them.

## Install

1. On Foundry's setup screen, open **Add-on Modules**, press **Install Module**, and paste this into **Manifest URL**:
   `https://github.com/angelispro/grand-bazaar/releases/latest/download/module.json`
2. Launch your world, open **Manage Modules**, turn on Angel's Emporium, Item Piles and Item Piles: D&D 5e, and save.

**Needs:** Foundry 13 or 14, the dnd5e system 5.0 or later, and
[Item Piles](https://github.com/fantasycalendar/FoundryVTT-ItemPiles) with its
free add-on
[Item Piles: D&D 5e](https://github.com/fantasycalendar/FoundryVTT-ItemPilesDnD5e).
Foundry offers to install both with the Emporium. Without the add-on, shops
have no coins to trade in until you press **Set up for dnd5e** in Diagnostics.

**Works with, if you have them:** Epic Rolls 5e (haggles and thefts become a roll
the whole table watches), midi-qol (names who landed a kill) and SW5E (see
below). None is needed, and nothing breaks without them.

**For Lorekeeper's saga:** with Lorekeeper on, the night's harvests, deals,
crafts and kills are kept for it, so its End the session writes them into the
saga and its Deeds show who felled what.

## Start here

1. Enable the module. On a new world's first load it asks how much of it you
   want: **shops only**, **shops, harvesting and crafting**, or **everything**.
   Each choice only sets switches you can change later in **Settings, What
   this world plays**.
2. Open the toolbox: the scales in the token controls.
3. Press **Read me first**. Its first page, *Your first ten minutes*, takes you
   from install to a shop opened the way a player would, with buttons that open
   each tool. **A guide for players**, beside it, writes one page your players
   can read: what to press, and where.

## What's in it

- **Shops:** one at a time, a whole settlement, or a region, each stocked from
  your own compendiums. Party level gates rarity; the settlement's wealth gates
  how broad the shelf is. Prices, hours, closed days and restocking are set on
  dials.
- **At the counter:** haggling, selling several things at once, stealing (with
  fences and stolen goods that stay hot), orders for what is not on the shelf,
  and commissions: a +1 weapon climbing to +3, or an item made into a named
  magic one from your compendiums. The counter pays from the shop's daily purse;
  Item Piles' own Sell tab pays from the till, the coin on its sheet.
- **Around the shops:** notice boards with WANTED posters and bounties, markets
  that remember what the party flooded them with, a market ledger, and the
  Appraiser, which prices anything that turns up unpriced.
- **Harvesting and crafting** (switch on if you want them): parts cut from what
  the party kills, a harvest book with a page for every SRD creature, and a
  Workbench to craft, salvage, mend and scribe scrolls.
- **Loot from your adventures:** treasure read out of your journals into piles,
  with a ledger of what each chapter hands out.
- **Make your own:** shop trades and recipe files you write, or have any LLM
  write for you, checked line by line before anything is saved.
- **Diagnostics and the Rehearsal:** checks for the problems that never raise
  an error, and a button that plays each feature through on throwaway things.

[docs/FEATURES.md](docs/FEATURES.md) is the long tour.

## Star Wars (SW5E)

With the SW5E module on, the Emporium plays Star Wars by itself: credits, stock
from the SW5E compendiums, nine Star Wars trades from outposts to
ecumenopolises, and droids and constructs salvaged with Technology. Crafting
stays off there. Item Piles is switched to credits when the world loads.

## A campaign's own harvest book

A harvest book for your own campaign's creatures is a file:
**Harvest book files** in the toolbox imports one, or exports one of your
world's to copy. The guide's *Harvest book files* page shows the format.

## For developers

```js
const gb = game.modules.get("grand-bazaar").api;

await gb.generate({
  themeId: "blacksmith",
  dials: { level: 5, wealth: "town", count: null, buyMod: 1, sellMod: 0.5, seed: "market-day" },
  hours: { enabled: true, open: { hour: 9, minute: 0 }, close: { hour: 18, minute: 0 }, closedWeekdays: [] },
  restock: { mode: "interval", intervalDays: 7, lastRestockWorldTime: null },
  placeToken: true
});

await gb.restock(actor);

// The ink ledger's three beats, on demand (GM only). Nothing is bought, haggled or restocked.
await gb.motion.demo("buy");                                       // a sample receipt writes itself, in a small window
await gb.motion.demo("haggle", { outcome: "success", margin: 6 }); // sample scales; outcome "success", "fail" or "botch"
await gb.motion.demo("restock");                                   // the pen down every Emporium shop window open on your screen
await gb.motion.demo("restock", { shop: actor });                  // or one shop's
```

A module with a crafting window of its own can put it on a character's menu and
as a button at their Workbench. It is asked each time they are drawn:

```js
Hooks.on("grand-bazaar.benches", ({ actor, add }) => add({
  id: "my-module.forge", label: "The Forge", hint: "What it is for.", icon: "fas fa-fire",
  status: "3 doses on hand",            // optional: what waits there
  open: () => openMyForge(actor)        // awaited, then the Workbench reads the status again
}));
```

[docs/SETTING-PACKS.md](docs/SETTING-PACKS.md) explains how to write a setting
pack (names, flavour and stock weighting for your campaign) from another module.

Every string a GM or player reads is a key in `lang/en.json`, and the tests
check that every key is used and every key used exists. The core (generation,
scheduling, parsing, pricing) touches no Foundry API and is tested outside
the VTT.

## Credits

The SRD harvest book's creatures come from the free System Reference Documents,
with their parts, lore and recipes written for Angel's Emporium.

This work includes material from the System Reference Document 5.1 ("SRD 5.1")
by Wizards of the Coast LLC, available at
https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is
licensed under the Creative Commons Attribution 4.0 International License,
available at https://creativecommons.org/licenses/by/4.0/legalcode.

This work includes material from the System Reference Document 5.2 ("SRD 5.2")
by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The
SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International
License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

## Beta, help and license

This is a public beta: back up your world before you install it. Angel's Emporium was built with a lot of help from an AI assistant, code and words both. Report a problem on the repository's Issues page with your Foundry, dnd5e and Item Piles versions and any red lines from the console (F12).

Code under the MIT license (see LICENSE); the bundled fonts are under the SIL Open Font License (assets/fonts/OFL.txt). Angel's Emporium is unofficial Fan Content permitted under the Wizards of the Coast Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
