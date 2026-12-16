# Angel's Emporium: everything it does

The long tour. The README has the short start.

**A whole settlement at once.** One dialog builds a place rather than a shop:
choose a size and a party level and it produces the shops that size supports,
core trades first so a village always has somewhere to buy rope before it gets a
necromancer. One seed makes the entire town, every shop is filed in a folder
named after it, no two shops or shopkeepers share a name, and it leaves a
journal entry listing each shop, its keeper and what it is looking for.

Budget about a second and a half per shop: a village of five takes six or seven
seconds, a town of twelve around fifteen. Almost all of that is Item Piles
writing the documents, not the module deciding what to write, which is measured
at 17ms a shop. The figure is from a world with 1,600 actors already in it; a
smaller world is quicker.

**Work done to order.** A player hands a smith their sword and it comes back
better a fortnight later. Two kinds of work: climbing the +1, +2, +3 ladder, or
becoming a named magic item out of your own compendiums. A commission costs gold
(the difference between what the item is worth and what it will be worth, not
the full price again), components the shop asks the player to bring, days on the
world clock, and a roll the player makes. A bad roll ruins the materials, not
the item. Days can be bought down at a surcharge and never below half. Only
trades that do this work offer it, so a tavern will not forge a Holy Avenger,
and a shop cannot exceed the standing of the place it is in: a hamlet smith
manages a +1 and no further. Every number is a suggestion you can overtype
before you agree to it, and nothing is written until you commit.

The item stays on the player's sheet, marked, and transforms in place when the
clock reaches the day, **and it says what it became**: a Longsword brought to
+2 is renamed "Longsword +2" and carries one line recording the work and the
shop that did it. One line, replaced on each commission rather than stacked, and
removed again by the undo. **Automation travels with it.** In a world running MIDI
QOL, DAE or Chris's Premades the behaviour of an item lives in its flags, not
its stats, so a graft replaces those wholesale: the item takes on the source's
automation and sheds the automation it had. Both matter. Without the first a
grafted Dancing Greatsword is a convincing prop that does nothing when used;
without the second it keeps firing the macro of whatever it used to be. The **workshop ledger** lists every job in flight, worst
first, and lets you finish one early, move its date, or call it off and refund
whatever you think is fair. Players see their own jobs and nothing else. Any
item the module has upgraded carries an **Undo upgrade** control on its sheet.

**The money is real.** A commission fee goes into that shop's till, refunds come
back out of it, and a shop keeps what it has earned through a restock rather
than being reset to a tier default. Shop purses are finite on purpose, so what
the party spends is what the shop can afford to buy back from them.

**Who wants this?** Every shop keeps a want list, and you can ask the whole
world about one: which shops are after a thing, what they would pay over the
odds, and why. From an item's sheet, or from a name typed into a box when the
loot is still in the fiction.

**A region, not a town.** Above the settlement builder: pick a scale and get
several settlements arranged around one seat. A valley is four or five places
around a town, a barony six to eight around a city, a realm ten to fourteen
around a metropolis. One seed makes the whole region, every place is filed in
its own folder under one region folder, and it leaves an index journal naming
each settlement, its size, its shops and what they are asking after. Names and
shopkeepers are unique across the entire region rather than only within one
town, which matters at this scale: a twenty-five shop region drawing
independently handed one man five of the shops.

The Hollow Vale ships with the module as a worked example, built from a
fixed seed so it comes out the same for everyone.

**Shops can be kept.** Save any shop, or a whole settlement, to a world
compendium: stock, purse, keeper, want list and every flag. Drag it back out in
this world or the next one and you have the shop you had, not a shop like it.
Saving the same shop again replaces it rather than making a twin.

**It makes loot, not only shops.** The same generator pointed at a pile nobody
owns: choose **A shop**, **Loose pile** or **Container** when you create one. A
pile has no keeper, no purse to haggle over and no opening hours, so those
controls go away rather than sitting there meaning nothing, and the tier dial
stops saying "Metropolis" and starts saying "A hoard". Eight loot themes ship:
Bandit camp, Dragon hoard, Tomb, Abandoned study, Armoury cache, Smuggler's
cache, Adventurer's remains, Cult shrine. Describing "a bandit camp in the
hills" in the text importer builds one, because the theme decides what gets
made. Containers can start locked. Restocking never changes what a thing is.

**Sixteen shop themes**, each a set of stocking rules rather than a fixed list:
Blacksmith, Armorer, General Store, Alchemist, Herbalist, Temple, Magic Shop,
Scribe, Tavern, Stable, Jeweler, Traveling Peddler, Exotic Bazaar, Black Market,
Fence, and Necromancer's Curio.

**Party level gates rarity.** A level 1-4 party sees common and uncommon stock
only, whatever kind of shop it is. This is a hard gate: an arcane-flavoured shop
in a metropolis still cannot sell a rare item to a third-level party.

**Settlement wealth gates breadth**, independently. A Metropolis stocks widely
for a low-level party without handing them anything above their tier.

**Each trade has its own face.** A blacksmith, a temple and a stable no longer
share one market-stall icon on the canvas and in the sidebar. The art is
Foundry's own, so it ships with every installation, and it is a plain theme
field: point a theme at your own art in the theme editor like any other setting.

**Seeds.** The same seed and settings always produce the same shop, so you can
regenerate it during prep and re-roll deliberately rather than by accident.

**Place the token where you want it.** A new shop's token follows your cursor and
lands where you click. Hold Shift to ignore the grid; right-click or Escape to
leave it unplaced.

**Your own names.** Settings has a Shop names screen, and it starts from a theme
rather than from a list of abstract fields. Pick Tavern and it shows you the four
patterns a tavern is named from, written as `The [Sign] Tankard` rather than in
the raw syntax, then offers exactly the three kinds of word those patterns read.
Paste yours in, one per line or comma separated; they replace the setting pack's
for that one kind of word, and emptying the box puts the pack's back. It tells
you which other themes share a word before you change it, "Try it" rolls six
shops of that theme so you can see the effect, and a pencil opens the theme
editor on the patterns you were just reading. A die beside the Name field on any
create screen rolls another suggestion.

**Themes are data.** Edit any of them in the settings, export and share them.
Campaign flavour is a separate swappable layer: setting packs re-dress every
theme at once, and three ship (neutral, gothic, Norse), with Galactic for Star Wars.

**Import from an LLM.** Paste whatever your LLM gave you: bullets, numbered lists,
markdown tables, JSON, prices in cp through pp. Every line resolves against your
compendiums, near misses become a visible choice, misses become a visible skip,
and nothing is written until you commit. A Cloak of Elvenkind never silently
becomes a Cloak.

**Money is money, not a failed item lookup.** Write "250 gp", "a pouch with 40
gold pieces", or "12 pp, 40 gp, 300 cp" and it goes into the till in the
denominations you wrote, rather than to the item matcher as a request for a
compendium entry called "gp". A price attached to an item stays that item's
price: `Longsword, 15 gp` is a longsword costing fifteen gold, while `12 pp,
40 gp, 300 cp` is a purse being counted out, and `the chest holds 1,000 gp` is
money because the chest is said to hold it.

Numbers are read in whichever convention you write them: `1,000`, `1.000` and
`1 000` are all a thousand, `1.5` and `1,5` are both one and a half, and
`1,234.56` and `1.234,56` agree. The one genuinely ambiguous case, a full stop
before exactly three digits, is decided as a thousands separator and the
reading is shown, so you can see that `1.000` became 1,000 rather than 1.
Fractional coins are carried down instead of being left on the token: 1.5 gp
becomes 1 gp and 5 sp, because a token holding one and a half gold pieces is not
a thing. What was read is shown as five
editable fields before anything is written, and importing into something that
already has money adds to it rather than replacing it.

It fills anything, not only a shop this module made: a loot pile, a container, a
vault, a merchant from another module, or a plain NPC's pockets. One of our shops
is updated in full; anything else receives items and keeps its own configuration.

**Describe a shop instead of listing one.** In the Angel's Emporium window, the
**Rather describe it in a sentence?** link opens a describe box. Write the brief
the way you would say it out loud:

> A dusty alchemist in a river village, a few healing potions, some antitoxin,
> and something cursed under the counter.

It reads the trade, the settlement, the party level, roughly how many items, a
name in quotes, whether the place deals in stolen goods, and any loose coins; generates the rest
of the shelf from the trade it inferred; and adds the items you actually named on
top, at the quantities you wrote. Every guess is shown as an editable panel
before anything is created. Leftover words become weight rather than noise, so
"dwarven" and "cursed" tilt the stock even when they match no compendium entry.
No API key: the reading is local.

**Shops want things.** Every merchant is looking for one to three specific
items, drawn from its own trade and never from its own shelf, each with a price
over list and a reason the GM can say out loud. It is on the sheet, so players
can read it. When somebody sells the shop the thing it asked for, the GM gets a
card saying what was promised and a button that pays the difference out of the
till, making change rather than reorganising the purse, and refusing rather than
going overdrawn. The premium is deliberate on purpose: Item Piles resolves a
sale price from the merchant's flags, the item's own flags and the item's type,
so there is no supported way to make it silent, and a shopkeeper naming their
price out loud is the better scene anyway.

**Pay to have your gear improved.** A Commission button on any merchant lets a
player ask a shop to raise a weapon's magical bonus, +1 through +3, or to turn
it into a named magic item from your own compendiums. The fee is the difference
between what they brought in and what they are taking out, so stepping a sword
up one rung at a time costs exactly what buying the finished rung costs, and the
shop's own markup and the character's reputation both apply.

The work takes days of world time, needs components the smith asks for (drawn
from that shop's want list first, so the two lists become one), and turns on a
roll the player makes. They can buy the time down to half, or work alongside the
smith and earn some of it, at the risk of adding to the bill.

Nothing moves until the GM approves the panel, every number and every component
on it is editable, and every upgrade can be undone with one button.

**A person behind the counter.** Every shop has a proprietor with a name, a
manner, something in their past, and one item they will not sell. Manner is not
set dressing: it shifts both the haggle and the steal DC, so a Suspicious keeper
is genuinely harder work than a Kindly one. A restock does not change who runs
the place.

**Stolen goods.** A successful theft marks what it took: where it came from, who
took it, and what it was really worth. Three rules follow. The shop you robbed
always recognises its own stock, which is not a setting. An honest merchant
refuses hot goods and says so. A fence takes them at what a fence pays. Fences
and black markets are crooked by theme, and any shop can be made crooked with one
checkbox.

**Haggling.** **Haggle**, behind the **Angel's Emporium** button in a shop window's
title bar, lets a player pick an item and ask. The GM gets a prompt with a DC and skill already suggested from the
shop's markup, its settlement and the item's price, and can change either. The
check runs through [Epic Rolls 5e](https://foundryvtt.com/packages/epic-rolls-5e)
when installed, and Epic Rolls is a recommendation rather than a requirement.
Without it, or with **Use Epic Rolls** switched off, the check is sent to the
client of whoever owns the character and rolled with their own dice. It only
reaches the GM's dice when nobody who owns the character is connected, and it
says so when that happens.

A haggle is a ladder. Meeting the DC takes 10% off, and the player may **Push**
for 20%, then 35%, each push 5 harder; a push that misses loses the lot.
Missing the first roll changes nothing. Missing by 5 or more raises the price
10% and shuts haggling at that shop until the next in-world day (a GM can open
it sooner with **Let them haggle again**); buying and selling go on. Original
prices are remembered, so a haggle can always be undone. The prompts say what
each roll is worth before it is made, and where the character stands with the
shop ("Warm, +2: prices 4% better").

**Shops want different things.** Each theme declares what it is actually in the
market for, so a blacksmith pays well over its base rate for weapons and armour
and a pittance for lutes, while an alchemist wants the potions and not the sword.
Written into Item Piles' per-type price modifiers, which multiply the shop's own
rates rather than replacing them.

**Shops remember you.** Haggle well and the shopkeeper warms to you and quotes
better; get caught stealing and you pay a surcharge for a long time. Reputation
runs from -5 to +5, worth two per cent a point in either direction, and survives
a restock: being restocked is not amnesia.

**Shops do things, not just sell them.** A temple that will cast Lesser
Restoration or Raise Dead, an inn with a bed and a hot meal, a scribe who will
copy a spell into your book, a smith who will reforge a broken blade. None of it
exists in any compendium, so the module supplies it, flagged so Item Piles keeps
it infinite and on the shelf after purchase.

**Themes are yours.** Create a new one in the editor from whichever theme is
closest, rather than only editing the sixteen that ship.

**Items are read, not just queried.** When a pack leaves an item's rarity blank
but its description opens *"Wondrous item, very rare"*, that is taken as the
rarity, and *"a gem worth 500 gp"* as the price. Only the opening of a
description is read and only in statblock shape, so prose like *"a common sight
on the roads"* is not mistaken for a rating.

**Or take it.** A Steal button sits beside Haggle. The DC comes from the item's
**weight** and **price** (how easily it hides and how closely it is watched), plus
the settlement, whose sign is the *opposite* of haggling's: a hamlet knows your
face, a metropolis is full of strangers. Sleight of Hand by default, Stealth where
misdirection fits.

A success moves the item onto the character for real. **Any** failure is noticed,
which shuts the shop to both haggling and stealing until it restocks. The result is
whispered to the GM rather than announced, because a theft the whole table reads in
chat is not a theft.

Every number both rule sets turn on is editable in **Settings &rarr; Haggle and
steal rules**: the base DC, each modifier, and the whole outcome curve. The screen
shows worked examples so a retune is legible before it reaches play. Only the
values you change are stored.

Party level is deliberately not a term. A DC describes the task, not the
challenger, and scaling with level would cancel the investment that makes a face
character good at this. What level actually changes is what the party is buying,
which the price bands already read: against a flat DC 15 a face goes from 55% at
level 3 to 85% at level 17, while the price-driven model holds 45% to 70%.

**Hours and restock on the world clock.** No calendar module required.

**Stock from more than the SRD.** *Settings &rarr; Extra sources* lists every
Item compendium in your world with a readiness readout: how many items it holds,
how many carry a rarity, and how many carry a price. Ticked packs are **added**
to whatever your ruleset already uses, never swapped for it.

Tier comes from an item's rarity, so a pack that rates its items works the moment
you tick it. For one that does not, an optional per-pack floor says what its
unrated items should count as, so a homebrew magic-item pack tiers deliberately
instead of landing in every level-1 shop. A floor only touches items the pack
never rated; anything it did rate keeps its own rarity, and anything priced keeps
its own price.

A ticked compendium can also be **narrowed to particular folders inside it** (only
the Wand folder of the SRD, say), and subfolders come with the parent. Separately,
**folders of items in this world** can be stocked from directly, which is the right
home for homebrew you are still writing. Bear in mind world items load into every
player's memory at login, which a compendium avoids: build in a folder, and promote
to a compendium once it settles.

**Real prices, not rarity bands.** The SRD prices magic by band, so every
uncommon item costs exactly 400 gp and every rare 4,000. A curated per-item table
(2014 and 2024 kept separate) overrides that, matched through name rules that
reconcile how the compendiums and the price lists disagree -- `Ioun Stone of
Agility` against `Ioun Stone Agility`, `Glaive +1` against `+1 Weapon`,
`Potion of Healing (Greater)` against `Potion of Greater Healing`. Anything the
table does not cover keeps its compendium price, and a magic item with no price
at all falls back to its rarity band rather than reaching a shelf at 0 gp.

**Vehicles the SRD forgot.** Carts, wagons, sleds, carriages and chariots are not
SRD content and appear in no compendium, so the module supplies them as proper
dnd5e vehicle equipment. A Stable stocks a cart and a wagon in any world.

**Your campaign's own materials.** Settings, Campaign materials. Describe one in
plain words -- "Ironwood. Costs four times the base. Applies to longswords and
shields. Counts as magical. Uncommon. Grants resistance to fire." -- and see
what was understood before anything is saved. Merchants then stock things made
of it, because no compendium ships an Ironwood Longsword and the module builds
one from the real Longsword: same damage, same weight, same attack, plus what
the material adds.

Mechanics are deliberately narrow. A material may only produce effects verified
against a live dnd5e, and anything else it reads is reported as **not built**
rather than guessed at. An item that looks automated and does nothing is worse
than one that says what it cannot do.

**Made of something, priced like it.** The SRD prices every material armour at
the flat uncommon band, so a Mithral Plate Armor cost 400 gp while the plain
Plate Armor it is made of costs 1,500: the magic version undercut the mundane
one by a thousand gold, and mithral plate cost the same as a mithral chain
shirt. A material item is now priced as a multiple of its base, **mithral at
twice and adamantine at three times**, so mithral plate is 3,000 gp and
adamantine plate 4,500. The multiplier may only ever RAISE a price: the dearest
of the multiple, the curated price table's own row, and the bottom of the
item's rarity band wins. So mithral plate takes the multiple at 3,000, because
the table's flat 800 ignores that plate costs thirty times a chain shirt, while
a mithral chain shirt keeps the table's 800, because doubling a 50 gp shirt and
calling it a magic item was never the point. The rule reads the material off the front of the name
and never looks at the item's type, so a material weapon prices the same way
the moment a pack or a world folder supplies one.

**Decided, not left open.** Armor of Resistance never says what it resists. That
is the book handing the choice to the GM, and the book ships the table to roll
on, so the module rolls it: the armour arrives named "Padded Armor of Fire
Resistance", carrying an ActiveEffect that puts fire into the wearer's
resistances, with the decision recorded in a flag. Seeded, so a rebuild makes
the same armour and a restock never re-rolls it.

**And it says what does nothing.** 79 of the 691 magic items in a measured
catalogue have no activity, no effect and no bonus, and nothing installed
automates them. A shop's summary names the ones on its shelf, and
**Check your merchants** lists them across every shop you already have, so you
find out at the counter rather than when a player equips a Cloak of
Displacement mid-fight. Mundane gear is excluded: a torch has no activities because it is a
torch.

**Gemstones too.** `dnd5e.tradegoods` carries metals, cloth, spices and
livestock and not one gemstone, so a Jeweler had nothing raw to sell and filled
its counter with rings and amulets instead. Eighteen stones are supplied across
every price band, including the reagents spells name by name: a pearl for
identify, black onyx for animate dead, diamonds for revivify and raise dead.
Gems are opt-in raw stock like an ox: the Jeweler, the Exotic Bazaar and the
Fence deal in them, and a tavern does not.

**Your own art.** Every shop of a trade wore the same icon, so a region of
twenty-three shops showed ten pictures and six taverns were the same inn. Three
ways to change that, and they can be mixed:

- a **strip of pictures** when you generate a shop: the trade's own sign, a few
  alternates that ship with Foundry, and everything in your art folder for that
  trade, all one click away. It follows the trade you pick, so switching to
  Tavern shows taverns. Towns and regions get a Picture field with Foundry's own
  file picker, which uploads as well as browses;
- a **Change picture** control in the header of any shop that already exists;
- a folder per trade under `grand-bazaar-art/<your world>/`, which the generator
  draws from on its own. There is a shared library at `grand-bazaar-art/<trade>/`
  above it: each campaign's own pictures win where it has them, the library
  answers where it does not, so a gothic campaign's shops do not end up wearing art you
  drew for a viking game.

A picture you chose always beats the folder, which beats the theme's icon, and
a restock never paints over a file you picked. The image goes on the portrait
and the prototype token both. Towns and regions put theirs at the head of their
index journal.

**Settings &rarr; Check your merchants** is where this is managed: it creates the folders
for you, lists every trade with how many pictures and how many shops it has, and
gives shops you built earlier a face. That last part matters, because the folder
alone only ever reaches shops made after the files went in.

Shops built together do not repeat a picture while unused ones sit in the
folder. Six independent draws from six files give about four distinct pictures
rather than six, so art is claimed as it is taken, the same way keeper names
already are.

**A setting can refuse a source.** A setting pack renames everything, but it
could not stop an installed module putting a Blunderbuss (Exandria) on a viking
shelf. A pack may now list source prefixes it will not stock from. It can only
ever narrow, never add, and a narrowing that would empty the catalogue is
ignored. See `docs/SETTING-PACKS.md`.

---
