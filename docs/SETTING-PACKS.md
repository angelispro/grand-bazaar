# Writing a setting pack

A setting pack teaches Angel's Emporium to stock and name shops in your world's
voice. Packs are plain JSON, need no code, and can be pasted into the module
settings, shared as a file, or registered by another module.

Three ship: a neutral default, Barovia, and a Norse/seafaring pack. This document
is the contract.

---

## The two layers

**Vocabulary** fills `{slot}` markers in the naming patterns every theme already
has. Cheap, and it re-dresses all sixteen themes at once.

**Overlays** add per-theme changes: keyword nudges, price modifiers, extra
signature stock. More work, and where a setting gets real depth, because
vocabulary can only change the nouns in sentences somebody else wrote.

A pack may use either or both. Vocabulary alone is a reasonable first pack.

---

## Minimal pack

```json
{
  "id": "saltmarsh",
  "label": "Saltmarsh (nautical)",
  "vocab": {
    "proprietor": ["Gellan", "Anders", "Old Keledek"],
    "locale":     ["Saltmarsh", "the harbour", "the coast road"],
    "trade":      ["ship's stores", "chandlery", "sundries"],
    "signage":    ["Salt", "Drowned", "Green", "Lantern"],
    "oath":       ["Procan", "the tides", "salt and iron"],
    "power":      ["the thing beneath the reef", "the Deep Mother"],
    "foe":        ["the sahuagin", "the smugglers"]
  }
}
```

`id` must be letters, digits and hyphens. `label` is what the GM sees in the
dropdown.

---

## Slots

| Slot | Meaning | Example |
|---|---|---|
| `proprietor` | The owner's name | `Bildrath` |
| `locale` | The settlement or district | `the valley` |
| `trade` | What the sign calls the business | `sundries` |
| `signage` | The image or adjective on the sign | `Broken` |
| `oath` | What people swear by | `the Light` |
| `power` | The thing behind the curtain | `the Whispering Dark` |
| `foe` | The enemy this campaign is about | `the Wolves` |

**Writing guidance:**

- Slots are substituted mid-phrase, so supply fragments that read in place.
  `the harbour` works; `The harbour is busy.` does not.
- A slot you omit falls back to the default pack, so a partial pack still
  produces complete names. You do not have to fill all seven.
- An unknown slot name is dropped rather than printed, but it will not do what
  you meant, so check the spelling against the table above.

---

## Overlays

An overlay is a partial theme, merged onto the built-in. Only name what changes.

```json
{
  "id": "barovia",
  "label": "Gothic",
  "vocab": { "proprietor": ["Bildrath", "Arik", "Urwin"] },
  "overlays": {
    "general-store": {
      "buyMod": 1.75,
      "keywords": { "boost": { "candle": 3, "garlic": 4 } }
    },
    "temple": {
      "keywords": { "boost": { "silver": 3 } }
    }
  }
}
```

Merging rules:

- Objects merge key by key, so `keywords.boost` above **adds** `candle` and
  `garlic` without discarding the theme's own boosts.
- Arrays replace wholesale. An overlay `signature` means "these items", not
  "these as well as the built-in ones".
- An overlay for a theme id that does not exist is reported by validation rather
  than silently ignored.

Anything in the theme schema can be overlaid: `buyMod`, `sellMod`, `itemTypes`,
`priceBand`, `rarityCurve`, `signature`, `naming`, `scrolls`.

---

## Registering a pack from another module

```js
Hooks.once("ready", () => {
  globalThis.GrandBazaar.packs ??= [];
  globalThis.GrandBazaar.packs.push(myPack);
});
```

Registered packs appear in the dropdown alongside the built-ins and the GM's own
imported packs.

---

## A note on signature items

Signature items are matched **by name**, against whichever compendiums the active
ruleset selects. Never pin one to a uuid. A uuid ties the theme to one pack, so a
theme authored in a 2024 world stocks nothing at all in a 2014 world. Name
matching folds case, punctuation, parentheticals and plurals, so `Thieves' Tools`
and `thieves tools` are the same item.

An item that cannot be found is reported in the chat summary, not treated as an
error. A pack that names something exotic degrades to a thinner shop rather than
a failed one.

## Refusing a source

A pack may name compendium prefixes it will not stock from. This is how the
Norse pack keeps Exandria firearms out of a viking market: Chris's Premades is
indexed by default under the legacy ruleset and carries them among its items.

```js
{
  id: "norse",
  label: "Norse / seafaring",
  sources: { exclude: ["chris-premades."] },
  vocab: { /* ... */ }
}
```

Each entry is a **prefix**, matched against the full pack id, and should end in
a dot so it covers every pack a module ships without naming them one by one.
A list that names each pack goes stale on that module's next release.

Three rules, and the reasons for them:

- **It can only remove.** An `include` key is ignored on purpose. A setting pack
  is data a GM may paste from anywhere, and one that could switch a compendium
  *on* would be a way to pull content into a world that never opted in.
- **A narrowing that would empty the catalogue is not applied.** Otherwise every
  shop in the world fails to generate, with the cause several layers from the
  symptom.
- **A restock reads the shop's own pack**, not the world's current one, so a
  Norse shop keeps refusing Exandria after you switch settings.

Measured on a Raiders world: the catalogue goes from 1,038 entries to 900, and
the six Exandria items to none.

## Translating the guide

The in-world guide is prose, kept in `scripts/guide.js` so a GM can reword a
paragraph for their own table. It is translatable without touching it: supply
`GRAND-BAZAAR.Guide.Page.<id>.Name` and `GRAND-BAZAAR.Guide.Page.<id>.Html` and
those win, while the English stands wherever no translation is given.

The ids are the page names in kebab case: `start-here`, `making-a-shop`,
`at-the-counter`, `commissions`, `giving-shops-a-face`, `what-a-shop-is-made-of`,
`your-own-materials`, `settings-worth-knowing`, `when-something-looks-wrong`.
