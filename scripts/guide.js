/**
 * grand-bazaar | guide.js
 *
 * The way in.
 *
 * Everything this module does is behind a toolbar button, a settings submenu or
 * a button on a merchant's window, and none of it announces itself. A GM who
 * installs this finds a scales icon and is left to click.
 *
 * So: a journal, written on demand rather than created at install, because a
 * world that never asks for it should not grow a document it has to look at
 * forever. The same reasoning as the archive compendium in archive.js.
 *
 * The page content is pure. It is the one part of this module a GM is most
 * likely to want to edit for their own table, and it is easier to reason about
 * as data than as markup buried in a class.
 */

/** The flag that identifies the guide, so it is found again rather than doubled. */
const GB_GUIDE_FLAG = "guide";

/** The guide's pages on what an SW5E world leaves off (0.137.0), not written there. */
// The harvesting page stays off in SW5E (0.151.0): it is about the Workbench and recipes, which are.
const GB_SW5E_OFF_GUIDE_PAGES = Object.freeze(["commissions", "your-own-materials", "harvesting-and-salvage", "recipes-from-your-world", "make-your-own-recipes"]);

/**
 * The whole guide, as pages.
 *
 * @returns {Array<{name: string, html: string}>}
 */
function gbGuidePages() {
  const sw5e = gbIsSw5e();
  return gbGuideTranslated([
    {
      // The page Read me first opens on (owner's pick 2A, 0.135.0): from an
      // install to a shop opened as a player would, then where things are and
      // what to decide. Its @Bazaar buttons open the module's own windows.
      id: "first-ten-minutes",
      name: "Your first ten minutes",
      html: `
        ${sw5e ? `<p><strong>This world plays SW5E.</strong> Shops trade in
        credits and stock from the SW5E compendiums, under Star Wars names;
        crafting and commissions stay off. Bodies can be taken apart, droids
        and constructs salvaged with Technology, and parts sell for credits.
        The Game setting changes it.</p>` : ""}
        <p><strong>Item Piles is required</strong>, with its dnd5e setup applied.
        <strong>Good with</strong> Epic Rolls 5e (rolls the whole table
        watches), midi-qol (names who landed a kill)${sw5e ? "" : ` and Lorekeeper
        (sizing up a body teaches recipes)`}.</p>

        <ol>
          <li><strong>Open Diagnostics and fix anything red.</strong> Item Piles
            should be green. ${sw5e ? "Credits sets itself: Item Piles is switched to credits when the world loads. If it is still red, press Pay in credits."
            : "If Electrum is listed, press Take electrum out."}
            @Bazaar[diagnose]{Open Diagnostics}</li>
          <li><strong>Give each player their character:</strong> right-click
            their name in the Players list, User Configuration, Character. Or
            put the characters in an Actor folder named <em>Party</em>.</li>
          <li><strong>Build a settlement</strong>, then drag one of its shops
            from the Actors tab onto the map.
            @Bazaar[settlement]{Build a settlement}</li>
          <li><strong>Open the shop as a player would.</strong> Select a
            character's token, double-click the shop, press
            <strong>Angel's Emporium</strong> in its title bar and try Haggle,
            or press the scales beside Buy on any row.</li>
          <li><strong>Give your players their guide.</strong> One page of what
            to press, where. @Bazaar[players]{A guide for players}</li>
        </ol>

        <h2>Where things are</h2>
        <ul>
          <li><strong>Angel's Emporium</strong> (the scales) in the token
            controls: every tool, in two tabs. <em>At the table</em> holds what
            you reach for in play; <em>Setting up</em> the rest, under Start here,
            Shops, ${sw5e ? "" : "Crafting and harvest, "}and Upkeep.</li>
          <li><strong>What this world plays</strong>, in Settings: ${sw5e ? "stealing and loot" : "stealing, harvesting, crafting and loot"},
            each a switch, and every other rule of this module under its part.
            @Bazaar[plays]{What this world plays}</li>
          <li><strong>Angel's Emporium</strong> in a shop window's title bar
            (players see <strong>Haggle and more</strong>), and the
            <strong>Emporium</strong> button on any sheet's title bar: a player's
            own character opens their own card, with ${sw5e ? "" : "the Workbench, the workshop ledger "}and What to press, where.</li>
          ${sw5e ? "" : `<li><strong>Harvest and loot</strong> on a dead creature's token
            controls. Players get Harvest in their token controls, and
            Shift+H.</li>`}
        </ul>

        <h2>Decide these now</h2>
        <p>Settings, Angel's Emporium. As shipped:</p>
        <ul>
          ${sw5e ? "" : `<li><strong>Harvest calls</strong>: on.</li>
          <li><strong>Leave a pile when a creature falls</strong>: off.</li>`}
          <li><strong>Loot arrives unidentified</strong>: off.</li>
          <li><strong>Record kills for Lorekeeper</strong>: on.</li>
          ${sw5e ? "" : `<li><strong>Some recipes must be discovered</strong>: on.</li>
          <li><strong>Rare crafts: price scale</strong>: 1. Set it before
            anyone crafts.</li>`}
        </ul>
        <p>@Bazaar[settings]{Open Settings}</p>

        <h2>Each session</h2>
        <p>At the start, <strong>Notice boards</strong>, then Show or Post
        every board. Answer any <strong>DRAFT</strong> bounty cards and word
        waiting on a shop's card (see A world that moves).${sw5e ? "" : ` At the end, with Lorekeeper, its <strong>End the
        session</strong> tells the night's harvests, deals and crafts in The
        Saga; this module has had no End the session of its own since 0.140.0.`}</p>

        <h2>After every update</h2>
        <p><strong>Diagnostics</strong>: Installed correctly should name the
        new version and say every script file loaded. Then
        <strong>Rehearsal</strong>, Run them all.</p>
        <p>@Bazaar[diagnose]{Open Diagnostics} @Bazaar[rehearse]{Open Rehearsal}</p>`
    },
    {
      id: "start-here",
      name: "Start here",
      html: `
        <p>Angel's Emporium builds shops: their stock, their prices, their
        keeper, their opening hours and the things they are hoping someone
        walks in with. Everything it makes is an ordinary
        <strong>Item Piles</strong> merchant, so your players buy and sell
        through the interface they already know.</p>

        <p><strong>Item Piles is required, not optional.</strong> Without it
        active, this module disables itself and says so once.</p>
        ${sw5e ? `<p><strong>In an SW5E world</strong> (the Game setting; Automatic
        when the SW5E module is on) the shops are Star Wars ones (arms dealer,
        blade smith, armorer, droid shop, medcenter, tech shop, outfitter,
        cantina, black market), trading in credits from the SW5E compendiums,
        in outposts up to ecumenopolises. The tools for crafting are not in
        the toolbox there; Bodies, Harvest book files and the Dawn of
        Defiance harvest book are.</p>` : ""}

        <p>Everything starts from one button in the token controls, on the
        left of the screen: <strong>Angel's Emporium</strong>, a list of every
        tool that says what each one does. Inside it:</p>
        <ul>
          <li><strong>Read me first.</strong> This guide, at the top under
            Start here. A new version brings it up to date the next time you
            open it; a page you edited is kept as you left it.</li>
          <li><strong>A guide for players.</strong> One page every player can
            read, Angel's Emporium: for players: what to press, where. It asks
            whether to show it to the table.${sw5e ? "" : ` The first harvest call and the
            first study card link to it.`}</li>
          <li><strong>Generate a shop.</strong> Dial one in: what kind, how
            wealthy the place is, how tough the party is. This is the one you
            will press most, which is why it is first.</li>
          <li><strong>Build a settlement.</strong> A whole town at once, with a
            journal describing what is in it.</li>
          <li><strong>Build a region.</strong> Several settlements around one
            seat, filed together, with an index to read at the table. There is
            a worked example built into it.</li>
          <li><strong>Back in town.</strong> The party is back after time
            away: pick a town, top up or restock every shop in it, see what
            arrives first, then one button.</li>
          <li><strong>Who wants this?</strong> Hold an item and find every shop
            in the world that is looking for one.</li>
          <li><strong>Notice boards.</strong> A journal per town, for players to
            read: a WANTED poster for everything its shops are asking for,
            ${sw5e ? "" : "monster parts included, "}the best paying first. Write your own
            posters on any board (a notice, or a bounty paid on proof), make a
            board of any shops with <strong>New board</strong>, and pin a board
            to the map. Once posted, a board keeps itself up to date, with a
            line of news when one of its shops restocks, and prints the town's
            going prices. Each town's <strong>Price news</strong> there makes
            goods dearer or cheaper by hand, or ends news early.</li>
          ${sw5e ? "" : `<li><strong>The workshop ledger.</strong> Every commission and craft in
            flight. Empty until someone starts one.</li>
          <li><strong>Find recipes.</strong> Reads the items in your world and
            your modules for things made from creature parts, and offers each as
            a recipe for you to check before anything is added.</li>
          <li><strong>Import recipes.</strong> Reads a file you write (or
            have an LLM write) of parts, the items recipes make and the
            recipes themselves, and imports them all at once: the items into
            a folder called Bazaar Recipe Items, the lines onto a page named
            for the file in Bazaar Recipes and Bazaar Harvest. A file with
            any mistake imports nothing and lists each with its line. See
            "Recipes files".</li>`}
          ${sw5e ? "" : `<li><strong>Build all journals.</strong> Every journal below in one
            press: Starter journals, the SRD harvest book, and the Bestiary
            harvest book. Each says what it did, as from its own row.</li>
          <li><strong>Starter journals.</strong> Makes Bazaar Recipes and Bazaar
            Harvest, each opening with a page on how to write its lines, gives
            Bazaar Recipes a Built-in recipes page listing every recipe the
            module comes with, and makes Bazaar Creature Parts, a table of what
            each kind of creature yields (GM only until you share it). They and
            the two harvest books live in a journal folder called Angel's
            Emporium; a journal you file in a folder of your own stays there.</li>
          <li><strong>SRD harvest book.</strong> Places SRD Harvest, a page
            for each creature of the free SRD saying what it is made of, the
            parts it yields, what it carries and what its parts make, each page
            linked to its statblock. Edit any page and the next harvest uses
            it; press again after an update and the pages you edited are
            kept. Its creatures come from the System Reference Documents 5.1
            and 5.2 by Wizards of the Coast LLC, under the Creative Commons
            Attribution 4.0 International License.</li>
          <li><strong>Harvest book files.</strong> Import a harvest book from
            a file, or export one of this world's to a file. Each book is its
            own journal; a creature in two books is read from your campaign's
            own, never the SRD's. An exported book is the format to copy when
            you write a book for your own campaign's creatures, and importing
            the same file again updates its book, keeping the pages you
            edited.</li>
          <li><strong>Bestiary harvest book.</strong> Places Bestiary Harvest,
            a page for every creature in this world that yields parts, with
            what its parts make: a copy of its page in a hand-written book if
            it has one, else worked out by the module's own rules from its statblock.
            A page only describes its creature until you edit it; pages you
            delete stay out. <strong>Bestiary compendiums</strong>, in the
            settings, adds the creatures of the Actor compendiums you tick,
            read after this world's own: a creature in both gets one page,
            the world's, and a compendium's page links to its compendium
            actor.</li>`}
          <li><strong>The Appraiser.</strong> Gives an item with no price a
            price from its source the moment it turns up in a player's
            character, a pile or shop, or the Items sidebar, and lists the
            rest for you. See "The Appraiser".</li>
          <li><strong>Bodies.</strong> The bodies on the scene you are
            looking at: how many wait for your word (Decide opens the window
            that asks you), how many are done, picked clean or closed (Clear
            takes them off the map, once you say so), and the kinds you
            closed with Never this kind (Open again).</li>
          <li><strong>Find a pile.</strong> Every pile made from your
            journals, searchable by name, chapter, journal or map, with a
            button to take your view to it. A treasure heading that already has
            a pile carries a Find pile button of its own.</li>
          <li><strong>Treasure ledger.</strong> Every chapter's treasure as your
            journals write it: coin, valuables and magic items by rarity, with a
            running total, and how much of it you have built and placed.</li>
          <li><strong>The market ledger.</strong> What the party bought, sold,
            haggled over${sw5e ? " and stole" : ", stole and commissioned"}, added up. It runs until you
            clear it. With Lorekeeper, its End the session reads it for
            the saga's market, so clear it after the saga, never before. A buy
            or a sale has an Undo on its line: it asks first, then puts the goods
            and the coin back, with the day's purse, the word it made in town and
            any standing it bought. It works once, and only while the goods are
            still where the trade put them.</li>
          <li><strong>Hours and restocking.</strong> Which of your shops keep
            opening hours and which restock on a schedule, and a way to set
            either across a whole town at once. The generate dialog can set them
            too, but only by rebuilding the shelf, which is why most worlds have
            neither. Shop signs follow the clock: by night a lantern burns while
            a shop is open, and a shut shop stays on the map with its shutters
            down and a notice saying why. <strong>Holidays</strong>, under Shops
            in What this world plays, is the world's one list of days every shop
            that keeps hours shuts for.</li>
          <li><strong>Diagnostics.</strong> Whether anything in this module is
            quietly not doing what you asked it for: a compendium you chose and
            never installed, a shop with no seed, a remembered item source that
            points at nothing, an Epic Rolls version the Emporium was not
            checked against. Most of what can go wrong here goes wrong without
            an error, so this is the window that says so. Its first line,
            <em>Installed correctly</em>, is the one to read after an upload:
            it names any script file the page did not load, which is what a
            world reloaded rather than restarted looks like.</li>
          <li><strong>Rehearsal.</strong> Plays one part of the module through
            on its own and says which steps worked. ${sw5e ? "" : `<em>Harvest</em>: a fight
            ends, the call goes out, a butcher cuts a wolf with a friend helping,
            a second press takes nothing, armour is broken down, and a shop that
            wanted a hide hears of it. `}<em>Shopping</em>: a dagger bought, a
            taken poster holding, a hide sold for its premium, a haggle, a stolen
            ring refused. ${sw5e ? "" : `<em>Forge</em>: a job quoted, started and collected,
            finished early by back-dating it, never by moving your clock.
            <em>Rare parts</em>: a throwaway dragon's heart cut, another spoiled
            and a third warned of, one preserved at a magic shop, the amulet
            made and finished early, and its resistance read off the sheet; it
            sweeps only its own character, so none of your parts spoil.`}
            <em>Boards</em>: a board posted, a poster taken and put back, posters
            written by hand, a bounty turned in and paid, market news, and a pin
            on the map; it never shows a board to your players.
            <em>Rolls</em>: a steal and a sale through the real Steal and Sell
            buttons and, with Epic Rolls, a real Epic Roll that it rolls once
            and then clicks again, to prove a check takes exactly one roll and
            its card says the number the Epic Roll showed. Selling also plays
            the counter's rule through: a haggle set at DC 1 has to raise the
            offer, one set at DC 40 has to leave it where it was, and the sale
            has to pay the price that stands. An Epic Roll shows on
            every screen, so Rolls asks first when players are connected.
            ${sw5e ? "" : `<em>Study</em>: a throwaway player who never logs in studies a
            dragon's parts with no dice and no window: the first tier learned
            and the question to go on kept on the character, Stop, a miss
            resting the parts and a fresh press refused, a long rest lifting
            the wait, and a natural 1 ruining one part and teaching nothing.
            <em>Unidentified loot</em>: a throwaway pile's magic hidden as its
            sheet's button does: only the uncommon cloak, never the potion of
            healing, the +1 sword, the harvested hide or the dagger; a cloak
            added later hidden while one the party identified stays known; and
            a shop's stock never. <em>By hand</em>: a
            dragon's amulet made by a character's own hand, its work check met,
            missed and a natural 1, on whichever clock your world keeps.
            <em>The Appraiser</em>: unpriced items priced as they arrive and
            undone again. <em>Scribing</em>: a scroll scribed at the Workbench
            with a rare part's ink.`}
            <em>Run them all</em> plays every one in turn and ends with a line
            for each. It
            makes throwaway characters and shops to do it, whispers every card
            to you, keeps it all off your market ledger, and deletes all of it
            at the end. Run it after an update, or when a player says something
            did nothing.</li>
        </ul>
        <p>The session's saga, and Rolls of the Night, are Lorekeeper's
        since 0.140.0: its <strong>End the session</strong> writes the
        page in The Saga from what this module keeps (${sw5e ? "the market's bargains and thefts" : `what was harvested, the
        market's bargains and thefts, crafts begun and finished, recipes
        learned`}) and the kills it records: who felled what, where, the
        attacker midi-qol names or, without it, whoever's turn it was. The
        kills are Lorekeeper's to show (its Deeds) since 0.142.0; Angel's
        Emporium only records them (setting: <em>Record kills for
        Lorekeeper</em>). Without Lorekeeper there is no saga and no
        Deeds; everything here is kept all the same.</p>

        ${sw5e ? "" : `<p>Players get one of their own, <strong>The workshop ledger</strong>,
        which shows them their own work and nobody else's, and their Workbench
        lists it at the top.</p>`}

        <p>On a sheet, and on a shop's own window, everything this module
        offers sits behind one <strong>Emporium</strong> button in the title bar,
        just left of the three dots (on a shop's own Item Piles window, a
        Angel's Emporium button in its title bar). It opens a small card, grouped, each row
        saying what it does. Where there is only one thing to offer, such as
        <strong>Who wants this?</strong> on a player's item, the button says
        that thing's name and opens it, no card. A player's own character
        sheet opens their own card: ${sw5e ? "" : `the Workbench (saying what is being made
        and what could be studied), the workshop ledger `}and What to
        press, where. On a shop's window a player's button reads
        <strong>Haggle and more</strong>.</p>

        <p>Nothing here needs a calendar module. If you have one, hours and
        restocking follow it; if you do not, the module keeps its own time from
        the world clock.</p>`
    },
    {
      id: "making-a-shop",
      name: "Making a shop",
      html: `
        <p>Three ways in, and they end in the same place.</p>

        <p><strong>Dial one in.</strong> Pick a trade, a settlement size and a
        party level. Settlement size governs how much a shop can hold and how
        grand its best item may be: a hamlet stocks nothing above uncommon, a
        metropolis can shelve a legendary. Party level governs the shape of what
        appears within that.</p>

        <p><strong>Describe one.</strong> In the Generate a shop window, press
        <em>Rather describe it in a sentence?</em> and write "${sw5e
    ? "a cramped tech shop in a spaceport, 400 gp on hand, wants power cells"
    : "a cramped alchemist in a port town, 400 gp on hand, wants dragon scales"}". The
        module reads the trade, the wealth, the purse and the want list out of
        the sentence, and shows you what it understood before it writes
        anything.</p>

        <p><strong>Build a settlement.</strong> Names the town, picks a plausible
        set of trades for its size, and writes a journal you can read at the
        table. No two shops in one town share a proprietor.</p>

        <h3>After it exists</h3>
        <ul>
          <li><strong>Hours.</strong> A shop can open and close on the world
            clock. The sheet says Open or Closed.</li>
          <li><strong>Restocking.</strong> Every so many days, or when you press
            <strong>Restock now</strong> in the shop's Emporium menu. A restocked
            shop is the same shop: it keeps its name, its keeper, its
            reputation, and the money it has earned. <strong>Rebuild from
            scratch</strong>, beside it, is the other thing: a new shelf, a new
            keeper and a fresh till, and the shop forgets who it knows.</li>
          <li><strong>The party is back.</strong> For a party that has
            levelled up while away: raise the level and the shop takes on
            better goods to match, keeping everything already on the shelf.
            Nothing is written until you press to take them on. For a whole
            town at once, the toolbox's <strong>Back in town</strong> tops up or
            restocks every shop in one folder, with a preview first.</li>
          <li><strong>Restock by the book.</strong> A shop made from a book's
            table restocks the way the book says instead: each thing that sold
            out rolls against its replenish DC to come back.</li>
          <li><strong>Done haggling.</strong> A badly missed haggle or a
            caught thief shuts haggling at that shop until the next in-world
            day; buying and selling go on. <strong>Let them haggle again</strong>
            in the shop's Emporium menu opens it sooner, and bargains already
            struck stay. A table that never moves the world clock never
            reaches the next day: use that button.</li>
          <li><strong>Archiving.</strong> Save a shop to a compendium and it
            survives the world it was made in. The whole actor goes: stock,
            purse, keeper, wants and flags.</li>
        </ul>`
    },
    {
      id: "at-the-counter",
      name: "At the counter",
      html: `
        <p>Three things happen at a shop beyond buying and selling, and each has
        a button on the merchant's window.</p>

        <p><strong>Haggle.</strong> A player picks something and argues: the
        scales beside Buy on its row of the shop window, or Haggle in the title
        bar and then the thing. The scales are greyed where the shop won't
        haggle (closed, done haggling for the day, sold out, not for sale, or
        haggled over already). The
        keeper's manner sets the difficulty, and a win takes exactly 10% off,
        then 20% and 35% for each <strong>Push</strong> from its chat card,
        always off the original price and ${sw5e ? "to the credit" : `to the copper, whatever coin the
        item is priced in`}. A missed push puts the full price back. Each item is
        haggled over once until the shop restocks, and a shop that has been
        haggled with today remembers. Insult one badly enough and it will not
        deal again until it has calmed down.</p>

        <p><strong>Who you are to them matters, and so does how you ask.</strong>
        Every shop keeps a standing for each character, from -5 to +5, which
        moves on every haggle, every theft and every want you satisfy. It has
        always changed their prices. It changes the difficulty too: a point of
        standing is a point of DC, so the full range is worth ten, and a
        merchant who has known and liked the party for a year is genuinely
        easier to talk down than a stranger.</p>

        <p>The skill in the prompt is a real choice rather than a label.
        Persuasion is the honest baseline and earns a point of standing when it
        works. Intimidation is two easier and earns nothing: the point you would
        have gained is the price of the two, because they remember being leaned
        on, and a botch costs two instead of one. Deception is two easier and free when it lands, but a botch
        costs double, because being caught lying is worse than being caught
        pushing. Standing helps a thief as well: a trusted regular is watched
        less closely than a stranger, which is exactly as double-edged as it
        sounds, since being caught costs three points.</p>

        ${sw5e ? "" : `<p><strong>Harvest and loot.</strong> Open a dead creature's sheet and
        the module will tell you what a party could carry off. Two different
        things: what it was carrying, which its statblock already lists, and
        what it was made of, which is read from what it is. A bandit gives you a
        scimitar, a crossbow and leather armour. A dragon gives you hide, scale,
        teeth and claws, more of them because it is huge and dearer because it
        was dangerous. What comes away goes straight into the harvester's pack.</p>

        <p>There is a setting to do the first half automatically. Turn on
        <strong>Leave a pile when a creature falls</strong> and anything that
        drops to nothing leaves what it was carrying beside it, so a defeated
        patrol simply has their gear on the floor. Only gear: what a creature is
        made of still has to be cut out, and both end up in the same pile.</p>

        <p>A wolf's bite and a dragon's wing attack are items on the statblock
        too, and neither is loot, so they are counted and excluded rather than
        offered. Humanoids yield no materials at all: their gear is their loot.
        The materials are of type loot, which is what a workshop accepts as
        components, so a dragon hide can be handed to a smith as part of a
        commission.</p>`}

        <p><strong>Order something in.</strong> The want list runs one way: the
        shop wants a thing and the party carries it there. This is the other
        direction, and it is what a party actually asks for at a counter. Pick
        something the shop does not stock, and they will send for it: a price
        with a markup on it, a number of days, a quarter down now and the rest
        when it lands.</p>

        <p>What a shop can get is not everything. The settlement's own rarity
        ceiling applies, so a hamlet can send downriver for a breastplate and
        cannot find a Holy Avenger at any price, and anything beyond reach is
        simply not on the list. Standing shortens the wait, because a shop that
        likes you puts your order at the top of the pile. Turn up short on the
        balance and the order is not lost: it waits on the shelf with your name
        on it, and says so once a day rather than every time the clock moves.</p>

        <p><strong>A tavern can pour you a drink now.</strong> dnd5e ships no
        ale, wine, beer, mead or cider anywhere, which is why a taproom built by
        this module used to sell rope and candles. Ten drinks are supplied, from
        watered small beer to rotgut distilled behind the stable, and each one
        can be drunk rather than merely owned.</p>

        <p>Drinking one asks for a <strong>Constitution save</strong>. The
        difficulty is read out of the description first, because that is where a
        drink's character lives and it works on anything you write yourself; if
        the prose says nothing useful the price answers instead, since a
        ${sw5e ? "cheap ale is not an aged spirit" : "four-copper small beer is not a two-gold fire-wine"}; and a
        <code>flags.grand-bazaar.drink</code> of your own overrides both. Miss
        by a little and you sway and grin about it, with disadvantage on the
        next save. Miss by five and you are poisoned for the hour. Miss by ten
        and you take a level of exhaustion as well, which is the only part that
        outlasts the evening. Small beer is safe by design and never asks.</p>

        <p><strong>Sell.</strong> The other half of the counter, and the half a
        party actually spends its time at. <strong>Sell something</strong> opens
        the counter: everything in your pack, each with what the shop offers,
        its own rate of the list price (half at most shops, more at a fence,
        less at a pawnbroker). <strong>Sell for</strong> takes the one in front
        of you there and then: the item goes onto the shop's shelf and the gold
        into your coins. To sell several things at once, tick them (and say how
        many of a stack) and press <strong>Sell 3 for</strong>: one card says
        what went.</p>

        <p><strong>Haggle for</strong> asks the GM, who sets the DC, for more. A
        win climbs the offer to 55, then 65, then 70 per cent of the list (five,
        fifteen and twenty points above the shop's rate, never more than the list
        price). A miss at any rung leaves the offer where it stood and the shop is
        done haggling for the day, but you can still sell at the price you
        reached. The offer is remembered for that item at that shop until the day
        ends. The rungs and the purse are dials under <strong>Haggle, steal and upgrade rules</strong>.</p>

        <p>A shop pays sellers from its purse: at least 10,000 gp a day, half as
        much again in a town, two and a half times in a city, four in a
        metropolis, and twice that for a magic shop, a jeweller or a fence. It
        refills every day, it is not coin on the shop, so a thief cannot take
        it, and a shop that has spent it for the day says so. That is the sell
        counter. Item Piles' own <strong>Sell</strong> tab in the shop window
        pays from the shop's till, the coin on its sheet, and does not touch
        the purse. The shop's page in its window says the same beside the till.</p>

        <p><strong>Steal.</strong> The same shape, with worse consequences. A
        successful theft marks the goods as stolen. The shop you took them from
        always recognises them, an honest merchant refuses them out loud in
        front of the table, and a fence or a black market is the only place
        they can be sold on: it pays half, and whispers to you that it did.</p>

        <p>Getting caught costs more than the one shop. That keeper stops
        dealing for the day, and word goes out about that character in that
        settlement: every other shop there watches them, so the suggested
        difficulty rises and the prompt tells you why. It is per character
        rather than per party, it does not travel between settlements, and it
        lapses after a week. All three of those are yours to tune, and setting
        the days to zero means word never gets round at all. <em>Check your
        merchants</em> lists who is being watched and lets a place forget.</p>

        ${sw5e ? "" : `<p><strong>Commission.</strong> Work done to order. That has a page of
        its own below.</p>`}

        <h3>Wants, keepers and reputation</h3>
        <p>Every shop wants a handful of things it will pay over the odds for,
        which is a quest hook you did not have to write. Every shop has a keeper
        with a manner and one item they will not sell at any price. And every
        shop remembers how the party has treated it: haggling, theft and honest
        trade all feed the same reputation, which follows the shop through
        restocks.</p>`
    },
    {
      // The world that moves (0.171.0) and its follow-ups: word, shops' own bounties, price news, the clock, time away.
      id: "a-world-that-moves",
      name: "A world that moves",
      html: `
        <p>Shops know what goes on around them: what the party did, what is
        hunting near town, what the market is saying, and what hour it is.
        Each part is a switch under What this world plays, Shops.</p>

        <p><strong>Towns.</strong> All of it goes town by town. A shop's town
        is the settlement it was built for, else its folder, but a chapter,
        act, handouts, Loot or Shops folder is never a town. Notice boards,
        <strong>Towns</strong> lists every town with its shops and puts the
        shops in no town at the top, each with <em>Put in</em>: a town, a new
        one, or none. Press a shop to move it; <strong>Rename</strong> renames
        a town for every shop in it, with its prices, news, word and board.
        Folders stay as they are.</p>

        <p><strong>Word travels.</strong> A caught thief, a bounty collected,
        a famous kill, or one sale or buy worth the shop's whole till is kept
        as a deed. Its own town hears it at once; with <em>ask me first</em>
        on, nothing goes further until you say. A shop's Emporium card lists
        <em>What its town has heard</em>: each deed with its chip (+1 Leif),
        where it came from, and when it fades. <strong>Let it be known</strong>
        sends it on its way, <strong>Keep it quiet</strong> keeps it in its
        own town, <strong>Forget it</strong> takes it back from every town.
        Once it is known, three chips set its reach: Quiet (its town), Talked
        of (its region, the folder above the town's) or Sung of (everywhere),
        and every town works it out again at once. Word reaches the next town
        in its region in two days (a setting), anywhere else in four, halves
        every fortnight, and moves a character's standing two points at most.
        <strong>Add word</strong> writes your own. A keeper whose town has
        heard greets the character by name, with the deed.</p>

        <p><strong>Shops post their own bounties.</strong> With Bestiary, a
        creature met near a town has a shop there draft a bounty, priced by
        how dangerous it was. You are whispered a card marked
        <strong>DRAFT</strong>, with the reasons: <strong>Post it</strong>,
        <strong>Change</strong> or <strong>Not this one</strong>. Post it pins
        the WANTED poster, with the shop's seal and a danger stamp, to the
        town's notice board, and puts the board up first if the town has none;
        the card says so before you press. It is paid on the kill at the
        shop, and comes down after two weeks with no kill. The town is the
        scene's: set <em>Near which town</em> in a scene's settings when its
        shop tokens don't make it plain. <em>Shops post bounties</em>: Off,
        Ask me first, or Post by themselves (a nuisance still waits for
        you).</p>

        <p><strong>Price news.</strong> Each town's board prints its going
        prices. A figure changed since the morning is struck through and
        written again in red ink, with the day, and Around the market says
        why. The party's own gluts do this by themselves. With Lorekeeper, tie
        factions to towns once (Notice boards, <strong>Factions and
        towns</strong>); a feud between them then whispers you a card, and
        weapons and armour get dearer there only when you press <strong>Let
        it move</strong>. A feud the players don't know of reads "word of
        trouble". In the Notice boards window each town has <strong>Price
        news</strong>: what is moving its prices now, each with
        <strong>End it</strong>, and <strong>Add news</strong> for your own
        (one kind of goods, dearer or cheaper by up to 20%, for so many days,
        with the reason players read). The board and the shelves follow at
        once.</p>

        <p><strong>Shops keep the clock.</strong> By night a lantern burns at
        an open shop's sign. A shut shop has its shutters down over the shelf,
        with why and when it opens again; you can lift them on your own screen
        to see the shelf. Holidays (Shops, <strong>Holidays</strong>) shut every
        shop that keeps holidays for the day. <em>When a shop is shut</em>
        leaves it on the map with its shutters down, or hides its token as
        before. <em>Shops keep the clock</em>: Off, Signs only, or Signs and
        greetings.</p>

        <p><strong>While the party is away</strong> is off until you turn on
        <em>Shops change while the party is away</em>. Then Lorekeeper's Begin
        tonight offers each shop's changes from the time away: prices up or
        down where a shop answers to a faction that moved, and a chance
        closure for a shop you allow. Nothing changes until you let it stand.
        What a shop answers to is in its hours.</p>`
    },
    {
      id: "the-appraiser",
      name: "The Appraiser",
      html: `
        <p>A Sell counter buys only what has a price, so loot with none (a
        book's loot, a D&amp;D Beyond import, your own homebrew) could never be
        sold. The Appraiser gives such an item a price from its source, writes
        it onto the item, and lists what it cannot price for you. A price that
        is set is never changed, however it was set.</p>

        <h3>Where it looks</h3>
        <p>Your players' characters, every Item Piles pile (bodies, vaults,
        shops) and the Items sidebar. Never a compendium, and never a living
        creature's gear: that is appraised the moment its body becomes a pile,
        on the body itself. Weapons, armour and gear, consumables, tools, loot
        and containers; never a natural weapon or armour, nor a service.</p>

        <h3>Where a price comes from</h3>
        <ol>
          <li><strong>Your price list</strong>, for a magic item, as the shops
            use it (an item with no rarity only by its exact name).</li>
          <li><strong>Its description</strong>, when it says "worth 500 gp".</li>
          <li><strong>The same item in the compendiums</strong>, by name.</li>
          <li><strong>Its plain base item</strong>, for a mundane weapon or
            armour: a homebrew longsword is a longsword's price.</li>
          <li><strong>Its rarity</strong>, for a magic item: the middle of its
            band (uncommon 300 gp, rare 2,750, very rare 27,500, legendary
            100,000).</li>
        </ol>
        <p>An unidentified item waits until it is identified, so its price
        never gives it away. Anything else with no price anywhere waits for
        you.</p>

        <h3>The window</h3>
        <p><strong>The Appraiser</strong> in the toolbox, counting what is
        unpriced. Three sections: <em>Ready to price</em> (untick any, then
        Price these), <em>Needs you</em> (type a price, or Leave unpriced for a
        quest's idol) and <em>Waiting to be identified</em>. <em>Recent
        appraisals</em> lists the last 200 written, each with Undo, and Undo
        the last press. An undo takes a price back only while it is still the
        one written; an undone item is never priced again on its own.</p>

        <p>New items are priced as they appear while <em>Appraise new items as
        they appear</em> is on (it is by default), loot dropped on the map
        included; with no GM connected they wait in the window. Prices read
        with their coin (1 sp, not 0.1). The Rehearsal row in the toolbox has
        an Appraiser run.</p>`
    },
    {
      id: "commissions",
      name: "Commissions",
      html: `
        <p>A player hands over a sword and gold, and gets the sword back better
        some days or months later, by its rarity. Two kinds of work: climbing the <strong>+1, +2,
        +3</strong> ladder, or <strong>becoming a named magic item</strong> the
        shop knows how to make.</p>

        <h3>Who can do the work</h3>
        <p>Smiths, armorers, jewellers and magic shops, by default. A tavern
        will not forge you a Holy Avenger, and the button does not appear there.
        You can change which trades take the work in the theme editor.</p>

        <p>A shop also cannot exceed its standing. A hamlet smith manages a +1
        and no more, which is the same ceiling its own shelves obey. Tick
        <em>beyond this shop</em> when you have a reason.</p>

        <h3>What it costs</h3>
        <ul>
          <li><strong>Gold.</strong> The difference between what the item is
            worth now and what it will be worth, not the full price again, and
            never less than 1,000 gp for a rare result, 10,000 very rare or
            50,000 legendary. Armour's +1 is rare, as the DMG has it.</li>
          <li><strong>Components.</strong> Raw stock the shop asks the player to
            bring. Metal work asks for metal. It never asks for a magical part
            (a dragon's heart, an elemental hide). If the shop sells the
            component itself, the panel says so and gives the shelf price.</li>
          <li><strong>Time.</strong> Days on the world clock. It can be bought
            down, at a surcharge in proportion, and never below half.</li>
          <li><strong>A roll.</strong> The player rolls. A bad roll ruins the
            materials, never a magic one and never the item, and returns part
            of the fee. A job called off hands back any magic it took.</li>
        </ul>

        <p>Every number on that panel is a suggestion you can overtype before
        you agree to it. Nothing is written until you commit.</p>

        <h3>While it is at the forge</h3>
        <p>The item stays on the player's sheet, unequipped and marked. When the
        clock reaches the day, it transforms in place and a card announces it.
        Players can see their own jobs in their <strong>workshop ledger</strong>;
        you see all of them in yours, where you can
        finish a job early, move its date, or call it off and refund whatever
        you think is fair.</p>

        <p>Applied to the wrong sword? Every upgraded item carries an
        <strong>Undo the upgrade</strong> row behind the <strong>Emporium</strong>
        button in its title bar.</p>`
    },
    {
      id: "giving-shops-a-face",
      name: "Giving shops a face",
      html: `
        <p>Left alone, every shop of a trade wears the same icon: all your
        taverns look like the same inn. Three ways to change that, and they mix
        freely.</p>

        <ul>
          <li><strong>A folder of your own art.</strong> Settings,
            <em>Check your merchants</em>, <em>Create the folders</em>. Drop
            pictures into <code>grand-bazaar-art/&lt;this world&gt;/tavern/</code>
            and every tavern draws one. Six pictures, six different inns. The
            panel prints the exact path, so there is nothing to guess at.</li>
          <li><strong>One shop at a time.</strong> There is a <strong>Picture</strong>
            field when you generate a shop, a town or a region, and a
            <strong>Change picture</strong> row under <strong>Angel's Emporium</strong>
            on any shop that already exists.</li>
          <li><strong>Shops you built earlier.</strong> The folder only reaches
            shops made after the files went in. For the rest, Settings,
            Check your merchants, <em>Apply to</em>.</li>
        </ul>

        <p>A picture you chose always wins over the folder, which wins over the
        theme's icon, and a restock never paints over a file you picked. The
        image goes on the portrait and the token both. Towns and regions put
        theirs at the head of their index journal.</p>

        <p><strong>Two places, on purpose.</strong> Each campaign has its own
        art folders, so a gothic campaign's shops do not end up wearing
        pictures you drew for a viking game. There is also a shared library above them, and
        anything you put there is offered in every world on the server. A
        campaign's own pictures win where it has them; the library answers
        where it does not.</p>

        <p><strong>Check your merchants</strong> is also where to find out why
        nothing happened: it lists every trade with how many pictures and how
        many shops it has, and says what pressing the button would change. The
        same window lists any magic items on your shelves that do nothing when
        used, across every shop rather than only the one you just made.</p>`
    },
    {
      id: "what-a-shop-is-made-of",
      name: "What a shop is made of",
      html: `
        <p>Three things decide what ends up on a shelf and what it costs, and
        all three are worth knowing about because each one fixes something the
        source data gets wrong.</p>

        <p><strong>Gemstones.</strong> The system's trade goods carry metals,
        cloth, spices and livestock and not one gem, so a jeweler had nothing
        raw to sell and filled its counter with rings instead. Eighteen stones
        are supplied across every price band, including the ones spells ask for
        by name: a pearl for <em>identify</em>, black onyx for
        <em>animate dead</em>, diamonds for <em>revivify</em> and
        <em>raise dead</em>.</p>

        <p><strong>Things made of something.</strong> A mithral plate used to
        cost 400 gold while the plain plate it is made of cost 1,500, because
        the source prices every material item at one flat band. A material item
        is now priced as a multiple of its base: mithral twice, adamantine three
        times. The multiplier can only ever raise a price, never undercut the
        price the item already had or the bottom of its rarity band.${sw5e ? "" : ` Your own
        materials work the same way; see Campaign materials in the settings.`}</p>

        <p><strong>Armour of Resistance.</strong> The book does not say what it
        resists, because that is the GM's choice, and it ships a table to roll
        on. So the module rolls it: the armour arrives already called
        "Padded Armor of Fire Resistance", carrying the effect that makes the
        resistance real. It is decided once and never re-rolled, so a restock
        cannot turn your party's fire resistance into cold.</p>

        <p><strong>And what does nothing.</strong> Some magic items carry no
        activity, no effect and no bonus: they do nothing when equipped or used,
        and nothing you have installed automates them. When a shop is made, its
        summary names any of those on its shelf, so you find out at the counter
        rather than when a player equips a Cloak of Displacement mid-fight.</p>`
    },
    {
      id: "your-own-materials",
      name: "Your own materials",
      html: `
        <p>Every campaign has its own stuff. Yours may have ironwood, and a
        smith who will make a weapon of it if you bring her the leaves. No compendium
        ships an "Ironwood Longsword", so for one to reach a shelf the module
        has to be told what ironwood is and then make the item itself.</p>

        <p>Settings, <strong>Campaign materials</strong>. Describe it in your own
        words:</p>

        <blockquote>Ironwood. Heartwood cut from the grove, harder than steel
        and lighter than oak. Costs four times the base item. Applies to
        longswords, greatswords, spears and shields. Counts as magical.
        Uncommon. Grants resistance to fire.</blockquote>

        <p>Press <strong>Read it</strong> and you will see exactly what was
        understood, in fields you can correct. Nothing is saved until you press
        Add. After that, merchants stock ironwood weapons like any other stock:
        the module builds each one from the real longsword, so it keeps its
        damage, its weight and its attack, and gains what the material adds.</p>

        <p><strong>A smith can work it too.</strong> Once a material is known,
        an item made of it is offered as a commission like any other: a player
        can hand a smith their longsword and have it remade in ironwood, at the
        price and the wait the material implies.</p>

        <p><strong>What it will not do.</strong> A material may only be given
        mechanics this module has verified against your system: item properties,
        rarity, and resistance or immunity to a damage type. If you write
        something it cannot build, it says so in the window rather than guessing.
        An item that looks automated and quietly does nothing is worse than one
        that tells you what it could not manage, so you can add that part by
        hand.</p>`
    },
    {
      id: "harvesting-and-salvage",
      name: "Harvesting and salvage",
      html: `
        <p>Anything the party kills can be worth more than the coin in its
        purse. There are four ways to a body.</p>

        <ul>
          <li><strong>After a fight.</strong> When an encounter ends, one card in
            chat names each dead creature that still has something to take, and
            who felled it, with a <strong>Harvest</strong> button for each that
            anyone can press. Setting: <em>Harvest calls</em>.</li>
          <li><strong>You say which, first.</strong> With <em>Ask me before the
            party harvests</em> on (What this world plays, Harvesting), a small
            window asks you before the card goes out: tick the bodies the party
            may harvest. <strong>Never this kind</strong> closes every creature
            of that kind, now and later. A player who presses Harvest on a body
            you have not decided about asks you the same way, and their window
            opens when you say yes. The ban button on a token's HUD closes or
            opens one body at any time.</li>
          <li><strong>A body picked clean is drawn grey</strong> on every screen,
            so nobody clicks it for nothing; with Monk's Bloodsplats, whose
            splat is all the players see of the dead, its splat becomes bones.
            It looks itself again if it is healed.</li>
          <li><strong>Outside a fight.</strong> A creature that dies with no
            fight on its scene gets the same card at once (deaths a moment apart
            share one). Not a hidden creature, and not on a scene no player is
            on. Nothing is said during a fight: its end calls everyone.</li>
          <li><strong>Everyone is asked.</strong> With each card, every player
            who has a character gets a window: "Do you want to harvest 3
            creatures?" The first to press <strong>Harvest them</strong> takes
            the job; everyone else is told who did. That player gets one window
            with a row per body: <strong>Roll</strong> rolls once for it with
            everything ticked, and <strong>Pick parts</strong> opens the body's
            own window to choose. Leaving it costs nothing: the card's buttons
            still open any body.</li>
          <li><strong>The Party folder.</strong> A character in an Actor folder
            named <em>Party</em> (or a folder inside it) is one of the table's
            whether or not a player owns it: the GM can pick it to cut, help or
            craft, and rolls for it when nobody who plays it is on. An NPC
            sidekick kept there counts too.</li>
          <li><strong>By key.</strong> <kbd>Shift</kbd>+<kbd>H</kbd> (change it in
            Configure Controls) opens the Harvest window for the body under the
            mouse, else the one targeted, else the nearest within two squares
            of the player's character, the same as the button. With none, it
            says how to reach one. It works for the GM too.</li>
          <li><strong>Standing beside it.</strong> While a body lies within two
            squares of a player's character, their token controls carry a
            <strong>Harvest</strong> button for it, no target needed (never for
            a hidden one). With several near it shows how many, and each press
            opens the next, the nearest first. A body targeted comes first.</li>
          <li><strong>On the map.</strong> With <em>Leave a pile when a creature
            falls</em> on, a body becomes a loot pile where it dropped, holding
            its gear, battered and worth half until someone mends it (never a
            magic item: anything magical, with a bonus, or rarer than common
            comes away as it was). It stays
            locked until the fight is over, and its loot window carries a Harvest
            button of its own.</li>
          <li><strong>By targeting it.</strong> A player who targets a dead
            creature (hover it and press T) gets a <strong>Harvest</strong>
            button in their token controls for that one, however far off, for
            any kill, in a fight or out of one, with or without a pile. It is there only while the body is
            dead, its fight is over, it is unlocked and something is still on
            it. A creature a player owns that makes death saves (one with
            class levels, or marked Important on its sheet, as a sidekick is)
            is not dead at 0 hit points: it is a body once it carries the Dead
            status or has failed three death saves, and its loot and its pile
            come then. Any other creature is dead at 0.</li>
          <li><strong>From you.</strong> Harvest is on a dead creature's
            right-click token controls and behind the <strong>Emporium</strong> button
            in its sheet's title bar.</li>
        </ul>

        <p><strong>The harvest window</strong> lists what the body is made of in
        two groups. One roll (Survival, Nature or Medicine) covers everything you
        tick. The common parts (hide, scales, teeth, a gland) share one DC, the
        average of the ones ticked, shown above them, so they come away together;
        the rare parts (a heart, an eye) are each judged on their own DC, so
        ticking a cheap hide never makes a heart easier. <strong>Reach up
        to</strong>, a row of steps above the common parts, ticks them easiest
        first in one press, each step showing the DC it would share: a cautious
        butcher stops at the scales, a bold one reaches for the claws. Each step
        and each rare part also shows the butcher's chance of meeting its DC
        (green likely, amber a coin flip, red a long shot), with a helper's
        advantage counted once one is chosen. Beat the DC by 5 and the
        cut is clean enough for one more of each; meet it and the parts come away
        whole; miss by 4 or less and they come away damaged, at half their value;
        miss by 5 or more and they are ruined. Magical parts are never damaged:
        a rare part, or one that carries an element or a power (a blue dragon's
        hide or storm gland), comes away whole on a miss by 4 or less. A part
        left unticked is never touched. Each part gets one try, taken or ruined, so nobody cuts the same
        owlbear twice.</p>

        <p><strong>Tools help.</strong> A butcher proficient with a part's tool
        finds it 2 easier: leatherworker's tools for hide and scale, a
        poisoner's kit for venom, alchemist's supplies for organs and glands,
        woodcarver's tools for bone, horn and teeth. The window says so before
        anyone rolls.</p>

        <p><strong>Helping hands.</strong> Another player character can help:
        choose them under <strong>Helped by</strong> and the roll is made with
        advantage, the 5e Help action, and the chat card names them. The roll
        window still opens, so Guidance or Bardic Inspiration can be added. If
        your roll window highlights Normal (Automated Conditions 5e does),
        press <strong>Advantage</strong>: the help counts only if the roll is
        made with it. Salvage by hand takes a helper too, if they are
        proficient with that job's tool.</p>

        <p><strong>Players cut their own.</strong> A player's harvest comes to
        your client, which rolls it for them: an Epic Roll when the table uses
        them, with the player rolling their own dice in it (without Epic Rolls,
        they are asked to roll on their own screen). An Epic Roll nobody
        finishes is set aside after five minutes and changes nothing, and
        their window for the fallen lets them roll that body again. Your client checks that
        the body is dead, the fight is over and nothing is locked, then puts
        the parts in their pack. The card in chat is posted only once they are there. Parts are
        named for the creature they came from (a White Dragon Scale, a Dire
        Wolf Pelt), so looting never stacks two creatures' parts together.
        Parts cut before that was so keep their old names until
        <strong>Diagnostics</strong> renames them: it lists each one with its
        new name, and <strong>Rename them</strong> puts them right.</p>

        <p><strong>Rare parts.</strong> A creature can offer up to seven kinds
        of part. Besides its hide, scales and teeth, one of challenge 2 or more
        has a rare part (a dragon's heart, a giant's blood, an aberration's
        eye), and one of challenge 5 or more often a second. A rare part is one
        per creature and much harder to cut out: its DC is 6 to 10 above the
        creature's, so an adult red dragon's heart is around DC 26 and its eye
        DC 28. It is named for the exact creature, age and all ("Adult Red
        Dragon Heart"), and it remembers what that creature was: its
        resistances, senses and strength. <em>Harvesting: rare parts</em> in
        the settings turns them off. The harvest card gives rare parts a line
        of their own, saying what each could make.</p>

        <p><strong>Spoiling.</strong> If you set <em>Harvesting: rare parts
        spoil after (days)</em> (0, the default, means never; 7 is a good
        value), a fresh heart, eye, blood, brain or nucleus goes bad after that
        many in-world days: renamed "(spoiled)", worth a tenth, and good for
        nothing at the Workbench or to a buyer. Essences, cores and heartwood
        keep. A shop that works the part (an alchemist for blood, a magic shop
        for any) can preserve it for a tenth of its value: its Workbench lists
        each fresh organ with the days it has left and a Preserve button. A
        fresh organ's description says when it spoils, and the day before, its
        owners and you are whispered with what preserving it would cost.</p>

        <p><strong>Rare parts on the shelf.</strong> About one magic shop or
        alchemist in three has a preserved rare part for sale, cut from a real
        monster of the system's pack and no tougher than its settlement would
        see: a village's up to challenge 4, a town's 8, a city's 15. It is
        priced at its harvest value with the shop's markup, keeps its record
        of the creature, and crafts like one the party cut.</p>

        <p><strong>A great cut.</strong> Beat the common parts' shared DC by
        5 and each gives one more, up to three more at 15. Beat it by 10 and
        they come away Flawless, worth half as much again, and each counts as
        two in a recipe; plain parts are used first, and a Flawless one is
        never split.</p>

        <p><strong>Parts from features.</strong> A creature also yields a part
        from what it can do: a giant spider's Clinging Pads from Spider Climb,
        a troll's Regenerating Flesh from Regeneration, a ghost's Ectoplasm
        from Incorporeal Movement. Nineteen features give one each, at most two
        a creature besides its usual parts, and each makes real items from the
        system's packs (Slippers of Spider Climbing, Ring of Regeneration, Oil
        of Etherealness and more), asking parts by the item's rarity. A type
        your campaign wrote its own way ("Monstrosity (Yoten)", "Swarm of Tiny
        Constructs") is read as the type it names.</p>

        <p><strong>Stomachs.</strong> The first time a creature's common parts are cut, its
        stomach is tried, once. If that roll beat their DC by 5 or more, a
        creature that bites has a 1 in 4 chance of coins in its stomach, by its
        challenge, and sometimes a small thing it swallowed: a signet ring, a
        dagger, a lock; one that swallows whole always has something. A poor
        first cut finds nothing.</p>

        <p><strong>Swarms and trophies.</strong> Swarms yield their members'
        small parts (Raven Feathers, Rat Pelts, Beetle Carapace), which count as
        the parts recipes already use. A legendary creature, or one you renamed
        from its compendium name, yields one trophy: its head, skull or core,
        judged on its own DC and worth 25 gp times its challenge squared.
        Bazaar Creature Parts lists all of it. <em>Harvesting: extra parts</em>
        turns off features, stomachs, swarms and trophies together.</p>

        <p><strong>How it died.</strong> The damage of the blow that dropped a
        creature is remembered, and changes what it yields: fire scorches and
        acid corrodes its hide, pelt and scales (half as many), a bludgeoning,
        force or thunder blow splinters its bones, teeth and claws (half as
        many), cold freezes its organs (they keep twice as long), necrotic
        blights its heart, blood, eyes and organs and psychic addles its brain
        (they come away damaged on any roll that would take them). None of
        that harms a magical part (a rare one, or one that carries an element
        or a power); cold still freezes one. Slashing and piercing are a
        clean kill. The harvest window says what happened, as "Killed by
        fire: its pelt and hide come away scorched, half as many.", and so does
        the card.</p>

        <p><strong>Harvest books, and what it is made of.</strong> A harvest
        book is a journal with a page for each creature: what it is made of,
        the parts it yields (each with a line of lore that goes into the
        item), what it may carry, and what its parts make.
        <strong>SRD harvest book</strong> in the toolbox places SRD Harvest,
        a page for each creature of the free SRD, linked to its statblock and
        read like a page of a bestiary; <strong>Harvest book files</strong>
        imports a book of your own, or exports one as the format to copy. A creature
        with a page yields that page's parts in place of its usual ones,
        keeps its rare part (named by the page) and any trophy; what the page
        says it carries is rolled once, and on a token's own body it lies there
        from the moment it dies, so it is there however the body is looted,
        through Item Piles or the harvest window, like any gear it had (a
        linked actor offers it through the harvest window). What a body
        carries is settled when it dies; a later edit to the page reaches the
        next one. The page's recipes are offered only for its own parts.
        A creature with a page yields exactly the parts its page lists: no
        Heart, Eye or other rare part the page leaves out (a legendary or
        renamed creature still leaves its trophy).
        <strong>Bestiary harvest book</strong> places Bestiary Harvest, a
        page for every creature in this world that yields parts (never a
        humanoid, a swarm, a creature a player owns, a Cauldron of Plentiful
        Resources summon, a familiar, or a god): its parts, and what they make.
        A creature with a page in a hand-written book gets a copy of
        that page, rewritten from it each time you press; edit the original,
        which is the one the harvest follows. Any other is worked out by the
        module's own rules from its statblock.
        Such a page only describes it until you edit it: the harvest keeps
        working the creature out itself, so your settings still apply, and
        once you edit the page it rules that creature's harvest like a
        hand-written page. A page you delete stays out; press again after
        adding creatures or changing a harvesting setting (you are reminded
        when you do). An edit to a hand-written page reaches its copy at once.
        Players read each page written out rather than as tables: what its
        body gives with its DCs and prices, what it may carry, and everything
        its parts can be made into at the Workbench, its own recipes first.
        You read and edit the tables, and under them a table of everything its
        parts make, worked out from them (Makes, From, Tool, Rarity, Worth);
        either way, an item the Workbench also makes resistant says so on its
        own row. <strong>Show the page as players see it</strong> at the top
        of a page shows you theirs. The book is yours
        alone until you share it: give players Observer on the journal to let
        them read it. Edit any cell and the next harvest
        uses it; a row that cannot be read is named in Diagnostics. What a
        creature is made of changes what its killing blow does: fire leaves
        wicker, wood and cloth burned to ash and melts ice, nothing left; a
        hammer shatters stone, ice, crystal and coral and crumbles clay; cold
        snuffs embers; radiant light disperses ether; lightning boils off
        living brine; acid corrodes scrap. With spoiling on, grave flesh rots
        in three days, living brine dries in three, and ether, ice and
        embers last one; a cold killing blow makes them keep twice as long,
        except embers, which it puts out.</p>

        <p><strong>Taking your time.</strong> Above the parts, choose how long
        the cut takes: "An hour, carefully" rolls with advantage, "Ten
        minutes" as usual, "A minute, rushed" with disadvantage, each showing
        its odds. A helper's advantage is the same one an hour gives; a helper
        and a rush cancel out. The card says how long it took; the clock is
        yours to move.</p>

        <p><strong>Renamed creatures.</strong> A creature you renamed earns a
        trophy only as a named individual: a linked token, or the actor itself,
        never an unlinked copy. Its parts are named for the creature it was made
        from ("Red Dragon Hide"), so recipes and shops know them; its trophy
        keeps its own name ("Infernax's Head").</p>

        <p><strong>Your own parts.</strong> A journal called <strong>Bazaar
        Harvest</strong> (the name is a setting) adds parts to a named creature,
        one per line, or replaces one it already has:</p>
        <blockquote><code>Owlbear: Owlbear Feathers, 50 gp, DC 14</code></blockquote>
        <p>Add <code>, counts as Feather</code> so recipes can use it, or
        <code>, x2</code> for more than one. A creature the module never
        harvests, such as a named humanoid, can be once it has a line.
        Diagnostics names any line it could not read.</p>

        <p><strong>What parts are for.</strong> Crafting (the Workbench on a
        character's sheet, or a commission at a smith), a venom sac used as a poison,
        a breath gland for one last breath, or a buyer. Armorers, alchemists,
        herbalists, blacksmiths, temples and others are sometimes after a part,
        by kind and toughness ("Hide from anything of challenge 3 or more"), and
        pay over list for it. Now and then a magic shop, alchemist, jeweller or
        black market asks after a rare part instead ("Heart from anything of
        challenge 10 or more"). <strong>Who wants this?</strong> on a part's sheet
        finds them, and a town's <strong>notice board</strong> puts each up as a
        WANTED poster for the players (<strong>Show</strong> in the Notice boards
        window opens it on every player's screen). A player can press
        <strong>Take it</strong> on a poster: for three in-world days (a
        setting) that want is held for their character, so only they are paid
        its premium, and the poster is stamped with whose it is. You can put it
        back from the Notice boards window.</p>

        <p><strong>Bounties.</strong> In the Notice boards window, write a
        poster of the kind <em>Bounty</em>: the creature ("Wolf"), the part
        that proves it ("Pelt"), a reward for each, and who pays (a shop, from
        its till, or the town, from nowhere). A player presses
        <strong>Turn in</strong> on it; the module finds the matching parts in
        their character's pack, and you get a whispered card with
        <strong>Pay</strong>. The party keeps its parts and can still sell them;
        each one is marked as paid for, so the same pelt never pays twice.</p>

        <p><strong>A trader's bounty.</strong> A shop can post a bounty of its
        own: open the shop (or its sheet), <strong>Emporium</strong>, then
        <strong>Post a bounty</strong>. Name one creature (every token made
        from its sheet counts, whatever the token is called) or a whole kind
        (every undead), a price for each, how many (blank for no limit), and
        what proves one: the kill itself, or a part cut from the body. A gold
        coin with the price and the trader's wax seal sits over every creature
        it names, and a gold-ringed button on the token's HUD opens the bounty.
        A kill is counted as it happens, once a creature, for the whole party,
        and said in chat. In the shop's window,
        <strong>Bounties this shop pays</strong> lists each one above the wares
        with what is waiting; any character presses <strong>Turn in</strong>,
        you get a whispered card with <strong>Pay</strong>, and the reward comes
        out of that shop's till. A kill is never paid twice. From the token's
        bounty button you can say <strong>Not this one</strong> of a creature
        that should not count, and correct a count by hand.</p>

        <p>When the party is back at a shop, what it found drops off its
        list and it draws new wants. A player asking hears of the shops on the map they are on,
        and of any that already know one of their characters.</p>

        <p><strong>Salvage.</strong> Ordinary gear breaks down at the workbench:
        leather into Hide, metal into Scrap, padding into Fibre, for making
        something else rather than for profit. By hand it is a check with the
        material's tool (DC 8 padding, 10 leather, 12 metal), with the same
        degrees as harvesting. At a shop the workshop does it for a tenth of the
        item's price and never fumbles. Battered gear is mended there too, by
        hand with the right tool or at a shop for a fifth of its worth.</p>

        <p><strong>Scribe a scroll.</strong> A character with a spell of their
        own (not one a scroll or a magic item lends them; preparation does not
        matter) finds <strong>Scribe a scroll…</strong> on the Workbench by
        hand. Pick the spell and the ink, and press <strong>Scribe it</strong>.
        The days and gold are the world's rules: the 2024 PHB's table in a 2024
        world (a 3rd-level scroll, 5 days and 150 gp), Xanathar's in a 2014 one
        (5 days and 500 gp). A scroll of 6th level or higher needs a rare
        part's ink, from a creature whose challenge is at least the spell's
        level; below that, ink is optional and halves the days and the gold.
        dnd5e makes the scroll as the work begins, so in a 2024 world it
        carries the caster's own save DC; it lands in their bag when the days
        are done, "Scribed by" them. The job sits in the workshop ledger like
        any craft: finish it early, or call it off and the ink comes back. The
        setting <em>Scribing at the Workbench</em> turns it off.</p>`
    },
    {
      id: "recipes-from-your-world",
      name: "Recipes from your world",
      html: `
        <p>Crafting comes with its own recipes: armour, weapons, potions and
        wondrous items from the parts harvesting yields, every one of them
        written out on the Built-in recipes page of Bazaar Recipes. Your world
        can add any number more, and any real item can be what a recipe
        makes.</p>

        <p><strong>Bazaar Recipes</strong> is a journal of recipe lines, one per
        line, read by the Workbench.
        <strong>Bazaar Harvest</strong> is a journal of harvest lines, adding
        parts a creature yields. <strong>Starter journals</strong> in the
        toolbox makes whichever of the two is missing, each opening with a page
        that explains its lines with two examples. That page is never read as
        lines itself. It also makes <strong>Bazaar Creature Parts</strong>, a
        reference page of every creature type's common and rare parts, their
        DC steps and prices, what each rare part and each kind of part makes,
        read from the module's own tables. A journal you already have is never
        touched, except that pressing it again brings Bazaar Creature Parts'
        own page up to this version, unless you have changed that page.</p>

        <p>Bazaar Recipes also has a <strong>Built-in recipes</strong> page:
        every recipe the module comes with, under a heading for what it makes.
        You read it as tables, as you read a harvest book page's own recipes
        (Makes, From, Tool, Rarity, Worth), each recipe's id under its name,
        which a line of yours uses to replace that recipe, and a recipe your
        line replaces is marked; players read it written out, as a book page's
        "What you can make from it" is, a replaced one left out. It follows
        your settings: parts per recipe changes its counts, the rare price
        scale its rare items' worth, and rare or feature parts turned off are
        never harvested, so what they make is left out. Like
        the guide page it is never read as lines. Starter journals gives a
        Bazaar Recipes made before this version the page, and brings it up to
        date as it does Bazaar Creature Parts'. A page whose words you change
        is kept as you left it; delete it and press Starter journals to get the
        module's page back. To keep it from players, set the page's own
        ownership.</p>

        <p>All three read like the harvest books. You still type recipe and
        harvest lines as before, in the page's editor. Read, Bazaar Recipes and
        Bazaar Creature Parts are tables for you, as a harvest book page's are:
        your recipes as Makes, From, Tool, Rarity and Worth, the line you typed
        under each name, and a rare part's recipe saying the common parts it
        also takes. Bazaar Harvest is a table for each creature, its parts as
        a harvest book page's own parts table (Part, Counts as, Qty, DC,
        Price), each line under its part. In either, any line the module cannot read is flagged in place,
        with why. Players see the entries alone, written out, once you give
        them Observer on the journal. A line
        starting with # is your note, shown to you and never to players; a
        line in a Secret block still works at the Workbench but is shown only
        to you, marked secret; and a line whose id a later line repeats is
        replaced by it, as the Workbench does, and marked replaced. Every page
        but the guide page is read as lines, so keep other notes in # lines.</p>

        <p>A player's character has to discover the special recipes before the
        Workbench offers them: a creature's own (Eyes of the Eagle from a Corpse
        Swallower's eye), what a rare part makes, and found recipes. Everyday
        recipes are known to everyone. What a rare part makes is learned for
        that creature's parts: a wyrmling's heart teaches nothing about an
        ancient dragon's. A found recipe asks the DC of its item's rarity.
        Until then a player's harvest book page leaves those recipes out, and
        its last line says how many, which parts to study and with what skill.
        When parts reach a player's character
        (a harvest, a pile, a trade), their player is told they could study
        them, and studies them from the Workbench's Study your parts, one
        creature's parts at a time (asked which, when there are several),
        straight to an Epic Roll when the table uses them:
        an Intelligence check by the creature the parts came from, Arcana for
        aberrations, constructs, dragons, elementals, fey and monstrosities,
        Nature for beasts, giants, oozes and plants, and Religion for
        celestials, fiends and undead. A study climbs from the easiest recipe
        to the hardest (DC 10 for common, 12 uncommon, 15 rare, 18 very rare,
        20 legendary): each roll aims at the easiest the parts still hold, and
        meeting it teaches every recipe at that DC. Then the player may roll
        for the next or stop. A miss ends the climb and costs nothing, though
        that creature's parts wait for a long rest before they can be studied
        again. Only a
        natural 1 costs a part: one of the parts it was reading is ruined,
        that roll learns nothing, and Lorekeeper's saga tells of it. One result card at
        the end names everything learned on the way, never what was missed.
        Under the Workbench's Study your parts, a line a creature says what is
        left: the next DC and how many tiers, or that it waits for a long
        rest. NPCs know every
        recipe, and the setting Some recipes must be discovered turns it all
        off.</p>

        <p>A study speaks in the skald's verse: Arcana of galdr, the
        rune-songs; Nature of the hunters' verses; Religion of the völva's
        chants; any other skill of the skalds' own.
        <strong>Discovery wording</strong>, in the module's settings, lists each skill beside the
        creatures that roll it. Pick one to rewrite its six lines (the line on
        a player's page, and the chat card's title, text, button, and what it
        says when the roll learns something or nothing), with a preview as
        players will read it, or to tick which kinds of creature roll it. Add
        any skill of the system's and give it creatures. A blank page line
        says nothing; Reset puts a skill's wording back.</p>

        <h3>Sizing up a body</h3>
        <p>With Lorekeeper, a character who sizes up a dead creature (its
        Size up, on a body at no hit points, even one already read in the
        fight) learns what it could be cut for. The card and the slip the
        player sees say what its body gives: its common parts on a Common
        read, and its rare parts too on a Learned one. A Learned read also
        teaches the creature's own recipes and the found recipes its parts
        make; a Secret read teaches what its rare parts make, for that
        creature, and every recipe locked behind its lore. Only the roller's
        character learns, and only what it did not know, in the skald's voice
        for the skill rolled; Lorekeeper's saga keeps it as a study's lesson. A
        character's first size up of a kind of creature is its one try,
        whatever it earns; Let them study and size up again, at the Workbench, gives it back and lifts a missed study's wait. The setting Sizing up a body teaches recipes turns it off. A living
        creature teaches nothing this way, and a study of the parts a
        character carries works as before.</p>

        <p>A recipe line may end <code>lore Werewolf</code>: it is locked behind
        that creature's lore. No study of parts ever teaches it, and the
        Workbench never offers it until it is known; only a Secret size up of
        a werewolf's body teaches it, to that character alone.</p>

        <p>On a creature's page in Lorekeeper's journal,
        <strong>What can be made from it</strong> lists the recipes its parts
        make that some player's character knows, and who knows each. It is
        drawn again whenever a character learns one.</p>

        <h3>Recipes files</h3>
        <p><strong>Import recipes</strong> in the toolbox reads a plain-text
        file (.txt or .md) of three kinds of entry, so you, or an LLM for you,
        can write a creature's parts, the items they make and the recipes in
        one place. Blank lines and lines starting with # are ignored.</p>
<pre>part: Werewolf: Entrails, 40 gp, DC 14

item: Potion of Werewolf Rage
kind: potion
rarity: uncommon
description: Thick and red; it smells of wet fur.
when used: 1 minute; advantage str checks; +2 melee damage; temp hp 2d6

recipe: werewolf-rage: Entrails x1 -&gt; item Potion of Werewolf Rage, alchemist, lore Werewolf</pre>
        <p>A <code>part:</code> line is a Bazaar Harvest line. An
        <code>item:</code> line opens an item, made of the lines under it up to
        a blank line: kind (weapon, armour, wondrous, ring, potion or
        consumable); base (a weapon's or armour's dnd5e base item, such as
        greataxe or breastplate); rarity; attunement (yes or no); description;
        worn (gear: what it gives while equipped, and attuned if it needs
        attunement); when used (a potion or consumable: a duration such as 1
        minute, 10 minutes, 1 hour or 8 hours, then what it gives for that
        long, as dnd5e's own use of the item applies it); and charges (back at
        dawn). Effects are separated by semicolons: resist or immune and damage
        types; advantage, an ability, then checks or saves; +N attack, +N
        damage, +N melee damage and +N ac; extra 1d6 fire damage (on a
        weapon's hits); temp hp or heal and dice or a number (when used);
        speed +N; darkvision N. On a weapon, +N attack and +N damage are the
        weapon's own magic bonus. Anything else belongs in the description. A
        <code>recipe:</code> line is a Bazaar Recipes line, whose
        <code>item</code> may name an item of the same file; worth N gives that
        item its price.</p>

        <p>The whole file is checked first: with any mistake nothing is
        imported, and the window lists each with its line. Items are made in a
        folder called Bazaar Recipe Items, the recipe lines go on a page named
        Imported: and the file's name in Bazaar Recipes, and the part lines on
        one in Bazaar Harvest. Import the same file again and its items and
        pages are replaced, never doubled; an item of the same name anywhere
        else is never touched. <strong>Import the starter signatures</strong>,
        in the same window, imports the file the module ships: an item and a
        recipe locked behind its lore for each Saga boss with a harvest page
        (the Witchking, Fenrir and Ormur), for you to keep, edit or
        delete.</p>

        <p><strong>Find recipes</strong> in the toolbox reads every item in your
        Items tab and every item compendium, and proposes a recipe for each one
        described as made from a creature's parts: "forged of crushed white
        dragon scales" becomes a recipe for Scale, and only a white dragon's.
        Each proposal shows the sentence it was read from, so you can judge it,
        and the parts, tool, DC and days it would take, from the item's price
        and rarity. Tick the ones you want, change any count, and press Add:
        they go on the <em>Found recipes</em> page of Bazaar Recipes. Pressing
        Add twice adds a recipe once. A proposal whose creature cannot yield the part says why ("An aboleth never
        yields ichor", "An imp (challenge 1) is too weak to have a heart") and
        the fix: a Bazaar Harvest line for it.</p>

        <p>How many parts a found recipe asks for follows the item's rarity:
        four for uncommon, six for rare, nine for very rare and twelve for
        legendary. An item with no rarity asks by its price, from two to six.
        On the Workbench a found recipe stays out of sight until the character
        carries at least half its parts, so one dragon scale does not list
        every dragon item you own (a setting, on by default; the built-in
        recipes always show).</p>

        <p><strong>By hand or at a shop.</strong> A shop does the work for half
        what the item is worth. By their own hand a character takes twice the
        days and buys the materials the parts do not cover, half the item's
        worth by default (<em>Crafting by hand: materials cost</em> in the
        settings; 0 makes it free). Either way, <strong>Help with the
        work</strong> on the Workbench rolls the recipe's own tool against its
        DC: a good roll takes days off, up to a fifth of them, and a miss saves
        none (at a shop it also adds a fifth to the fee, for getting in the
        way). When the job is done, <strong>The item</strong> in the workshop
        ledger opens what was made.</p>

        <p><strong>Rare and above are hard.</strong> A craft's DC and days
        follow its item's rarity: common and uncommon DC 13 in 5 days, rare DC
        17 in 25, very rare DC 20 in 63, legendary DC 23 in 125 (at a shop;
        twice the days by hand). A potion (an oil, elixir or philter too)
        never takes a week: at a shop 1 day common or uncommon, 2 rare, 3 very
        rare or legendary, twice that by hand. It costs half the
        price its source gives: what the shop's price list charges for that
        exact item, else the item's own price, so a Potion of Invisibility
        the list sells at 200 is 100 to make. Only an item with no price
        anywhere is set by its rarity (1,000 gp rare, 10,000 very rare, 50,000
        legendary). <em>Rare crafts: price scale</em> raises or lowers what a
        rare part's item is worth. Rare and above also need
        <strong>components</strong>, one, two or three by rarity, picked from the bag when you press Start (gems,
        materials, trade goods, art, treasure and harvested parts, counted one
        by one, so a stack of three rubies is three; never junk or gear; magic
        only if you pick it), and a magic version of a plain weapon or armour
        (Armor of Resistance, a Vicious weapon, a Spear +3, Dragon Scale Mail)
        needs that plain one, used up: a spare before the one you wear, never
        one at the Forge. By hand
        the work is a check as it starts, the recipe's tool against its DC: a
        miss takes half again as long, and a natural 1 ruins the key part (the
        heart, for a heart amulet) and nothing is made; everything else is
        kept. The Workbench says this once, above its list, and each row
        gives its DC beside what it costs. At a shop the shop bears that risk. A shop crafts only up to its
        wealth's rarity, as it commissions.</p>

        <p><strong>Rare crafts.</strong> A rare part and some of the same
        creature's common parts make an item built from that creature: a
        Heart Amulet resisting its element, an Eye Lens with its darkvision or
        truesight, a Blood Draught with a giant's strength for an hour, a Mind
        Circlet, an Essence Oil for a blade, a Core Ring, a Heartwood Charm, a
        Nucleus Draught. Its rarity follows the creature's challenge (an adult
        red dragon's heart makes a legendary amulet), and so do how many common
        parts go with it (two to six) and how hard it is: the crafting ladder's
        rung for that rarity. A giant's blood can also make that
        giant's own Potion of Giant Strength, when your compendiums hold it.
        The Workbench row says what the item will be before anyone spends a
        heart ("Legendary, needs attunement: resistance to fire"), and a purse
        too short for the materials or the fee says so where the button would
        be. Very rare and legendary items have a second power: a heart amulet
        can breathe its creature's own breath once per long rest (or resists a
        second element), a lens grants a second sense, a ring a second element
        or +1 AC, a charm resistance to poison, a draught lasts 8 hours, an oil
        deals 2d6.</p>

        <p>A found recipe makes a copy of the exact item it came from, with
        everything it does, so a module's armour crafted at the forge is that
        module's armour. A recipe that names a creature (<em>from white
        dragon</em>) counts only that creature's parts, by the creature each
        harvested part remembers. An item whose resistance depends on its
        dragon, as Dragon Scale Mail's does, takes that dragon's: made from a
        red dragon's scales it is Red Dragon Scale Mail, resisting fire.</p>

        <p>If a module is turned off, its items are gone and so are the
        recipes that make them. <strong>Diagnostics</strong> names any such
        recipe, and a craft never takes the parts for an item that is not
        there.</p>`
    },
    {
      // Make your own (0.138.0, the owner's look B beside the workshop, C).
      id: "make-your-own-themes",
      name: "Make your own themes",
      html: `
        <p>A shop theme is the rules behind one kind of shop: what it sells,
        what it never sells, how magical its stock runs, what it always has,
        what it pays and what it is called. Every shop the Emporium makes is drawn
        from one, and you can make your own two ways.</p>

        <h2>With an LLM, in the workshop</h2>
        <p>Choose A shop theme, say what you want in your own words, copy the
        prompt into your LLM, paste its answer back and press Check. The check
        reads the answer as Shop themes does, draws a test shelf from your
        compendiums, and names any item it asks for that your compendiums do
        not have. Nothing is saved until you press Save. See "Using an LLM".
        @Bazaar[workshop]{Open the workshop}</p>

        <h2>By hand, in Shop themes</h2>
        <p>Pick the nearest kind of shop, press New from this, name it, and edit
        the text: it is JSON, one field to a line.
        @Bazaar[themes]{Open Shop themes}</p>
        <ul>
          <li><strong>itemTypes</strong>: what it sells, of weapon, equipment,
            consumable, tool, loot and container.</li>
          <li><strong>keywords</strong>: words read from item names. Boosted
            words make an item likelier (1 to 5); blocked words keep it off the
            shelf.</li>
          ${sw5e ? `<li><strong>subtypes</strong>: the kinds it sells within
            each item type, each with how much it favours them, such as
            martialbl for martial blasters. An item type it does not list
            sells every kind.</li>` : ""}
          <li><strong>rarityCurve</strong>: how magical its stock runs: mundane,
            martial, arcane or treasure.</li>
          <li><strong>priceBand</strong>: the cheapest and the dearest thing it
            bothers with.</li>
          <li><strong>signature</strong>: items it always has, by their exact
            compendium name, with how many.</li>
          <li><strong>buyMod</strong> and <strong>sellMod</strong>: its prices
            against the list price, and what it pays for what players sell.</li>
          <li><strong>naming</strong>: name patterns, which may use {proprietor},
            {signage}, {locale} and {trade}, and the descriptions a player reads
            on arrival.</li>
        </ul>
        <p>Press Save; a mistake is named and nothing is saved. Export writes the
        theme on screen as a .json file to keep or share, and Import reads one
        back, or JSON an LLM wrote, as your own shop type. A theme the module
        ships is never written over: one brought back under its name is saved as
        a copy ending in -own. Your own types are in Generate a shop's list of
        shops.</p>`
    },
    {
      id: "make-your-own-recipes",
      name: "Make your own recipes",
      html: `
        <p>Recipes turn harvested parts into items. They are written as a
        recipes file: a creature's parts, the items they make, and the recipes
        joining them. The whole format is under "Recipes from your world",
        Recipes files.</p>

        <h2>With an LLM, in the workshop</h2>
        <p>Choose Recipes, say what you want ("two things made from a wyvern"),
        copy the prompt into your LLM, paste its answer back and press Check.
        Every line it cannot read is listed with its number: paste those lines
        back to your LLM and ask it to fix them. Import the recipes makes the
        items in the Bazaar Recipe Items folder, and the lines in Bazaar
        Recipes and Bazaar Harvest. @Bazaar[workshop]{Open the workshop}</p>

        <h2>From a file, or pasted</h2>
        <p>Import recipes takes a .txt or .md file, or text pasted into its box.
        With any mistake nothing is imported and each is listed with its line;
        importing the same file again replaces what it made.
        @Bazaar[recipeimport]{Open Import recipes}</p>
<pre>part: Wyvern: Stinger, 50 gp, DC 14

item: Wyvern-Sting Tonic
kind: potion
rarity: uncommon
description: A bitter amber draught pressed from a wyvern's stinger.
when used: 1 hour; resist poison; advantage con saves

recipe: wyvern-sting-tonic: Stinger x1 -&gt; item Wyvern-Sting Tonic, alchemist, worth 300, from Wyvern</pre>`
    },
    {
      id: "using-an-llm",
      name: "Using an LLM",
      html: `
        <p>Any LLM you use can write ${sw5e ? "a shop theme" : "a shop theme or a recipes file"} for you. The workshop
        gives it the exact format Angel's Emporium reads, so its answer goes
        straight in. Nothing is sent from Foundry: you copy the prompt into your
        LLM and paste its answer back.</p>
        <ol>
          <li><strong>Open the workshop</strong> and choose what to make.
            @Bazaar[workshop]{Open the workshop}</li>
          <li><strong>Say what you want</strong> in your own words: "a fletcher
            in a northern port". The more you say about the place and the people,
            the better the names and descriptions.</li>
          <li><strong>Press Copy prompt</strong> and paste it into your LLM. It
            already says what this world plays${sw5e ? " (SW5E)" : " and which rules"}, and ends with your
            words.</li>
          <li><strong>Copy your LLM's whole answer</strong> and paste it into
            step 3. Words around it, or code marks, do no harm.</li>
          <li><strong>Press Check.</strong> A green line is fine; a warning is
            worth a look; a red line must be fixed: paste the red lines back to
            your LLM, ask it to fix them, and paste its new answer.</li>
          <li><strong>Press Save</strong>${sw5e ? "" : " (a theme) or Import the recipes"}.</li>
        </ol>
        <h2>Good to know</h2>
        <ul>
          <li>Ask for changes in plain words: "fewer magic items", "a few cheap
            things too", "names that sound Norse". Then paste the new answer and
            check again.</li>
          <li>Item names must be your compendiums' own. The check names any it
            cannot find, and Mark them optional keeps the theme working without
            them.</li>
          <li>Your LLM does not see your world. It knows only what the prompt
            tells it, and what you add.</li>
        </ul>`
    },
    {
      id: "tutorial-a-shop-and-a-recipe",
      // Matched by its id, so the name may say what an SW5E world has (review, 0.139.1).
      name: sw5e ? "Tutorial: a shop" : "Tutorial: a shop and a recipe",
      html: `
        <p>Ten minutes, no LLM needed, in your own words. Press Tutorial in the
        workshop: a bubble points at the one thing to press, and Angel's Emporium
        writes the answer your LLM would, from what you typed. The same five
        steps as the window. @Bazaar[workshop]{Open the workshop}</p>
        <h2>A shop</h2>
        <ol>
          <li><strong>Your idea.</strong> With A shop theme chosen, press
            Tutorial. Say what shop you want, in your own words: what it sells,
            where it is, how dear ("${sw5e
    ? "a blaster smith in the spaceport's lower levels: pistols, rifles and power cells"
    : "a bone carver in Skarholm: whalebone knives, carved amulets and cheap trinkets"}"). Left
            empty, a suggestion that
            fits your world is there. Press Next.</li>
          <li><strong>The prompt.</strong> This is what you would copy into your
            LLM, with your words at the end. In the tutorial nothing is copied:
            press Next.</li>
          <li><strong>The answer.</strong> Angel's Emporium writes the answer from
            your words, as your LLM would: named for your shop, looking for the
            things you named, built on the shop type it is most like. Press
            Check.</li>
          <li><strong>The check.</strong> The theme reads, and a test shelf is
            drawn from your compendiums with your words. Press Next.</li>
          <li><strong>Save and try it.</strong> Press Save as a new shop theme,
            then Generate a shop with it: your shop is chosen. Make the shop,
            then Finish.</li>
        </ol>
        ${sw5e ? "" : `<h2>A recipe</h2>
        <ol>
          <li><strong>Your idea.</strong> Choose Recipes and press Tutorial. Say
            what you want made and from which creature's part ("a cloak made
            from a displacer beast's hide"). Press Next.</li>
          <li><strong>The prompt.</strong> The recipes prompt, with the parts
            and tools your world knows. Press Next.</li>
          <li><strong>The answer.</strong> A recipes file from your words: the
            creature's part, one item of the kind you named, and its recipe.
            Press Check.</li>
          <li><strong>The check.</strong> Every line is read: the part, the item
            and the recipe. Press Next.</li>
          <li><strong>Save and try it.</strong> Press Import the recipes. The
            item is in the Items tab's Bazaar Recipe Items folder, the recipe in
            Bazaar Recipes and, when a creature was named, its part in Bazaar
            Harvest. Each set is filed under its first item, so a second never
            replaces the first.</li>
        </ol>`}
        <h2>Then with your LLM</h2>
        <p>Without the tutorial the window has four steps: say what you want,
        copy the prompt into your LLM, paste its whole answer and press Check,
        then save. Your LLM writes the answer the tutorial wrote for you.</p>
        <h2>Clearing up</h2>
        <p>Delete a practice shop type in Shop themes (choose it, then
        Delete)${sw5e ? "" : ", and the practice items and pages as any others"}.</p>`
    },
    {
      id: "from-your-journals",
      name: "From your journals",
      html: `
        <p>A published adventure already says what is in each room and what each
        shop sells. The module reads that rather than asking you to type it
        again. Everything here is a small button inside a journal page, shown
        to you and never to a player, and nothing is written until you press
        Build.</p>

        <p><strong>Make pile</strong> sits beside every Treasure, Loot or Reward
        heading, and at the end of any paragraph that opens with one of those
        words as a label ("Treasure. Three jeweled necklaces..."). Pages that
        wrap their sections in boxes, as imported adventures often do, are read
        the same way. It reads the block under it: coins in the denominations written,
        gems as real gems of the book's value, dice amounts rolled when you
        build, and items matched to your compendiums, then to the items in your
        own Items tab by exact name. What matches nothing is made from the
        book's own words, at the book's price. The pile is filed in an Actors
        folder named for the chapter, and your next click on the map places it,
        hidden until you reveal it. Right-click a journal, or a whole chapter
        folder, to read every block at once.</p>

        <p><strong>Find pile</strong> appears beside a heading once its pile
        exists, and takes your view to it. <strong>Find a pile</strong> in the
        toolbox searches every pile made from your journals, and can delete one
        built by mistake.</p>

        <p><strong>Make shop</strong> sits above any table with an item column and
        a cost column. It makes a merchant selling every row at the book's
        price, with the table's other columns (a Replenish DC, a Dislike Cost)
        written into its description. It is an ordinary shop from then on:
        haggling, selling to it and the rest all work.</p>

        <p><strong>Treasure ledger</strong> in the toolbox adds it all up: each
        chapter's coin, valuables and magic items by rarity, with a running
        total, for keeping an eye on how rich the party is getting.</p>`
    },
    {
      id: "settings-worth-knowing",
      name: "Settings worth knowing",
      html: `
        <p>Most of the settings can be left alone. These earn a look.</p>
        <ul>
          <li><strong>Ruleset.</strong> 2014 or 2024. This decides which
            compendiums are read, so a 2024 world is not offered two of every
            longsword.</li>
          <li><strong>Extra sources.</strong> Tick any other module's packs you
            want shops to stock from, and narrow them to particular folders if
            you only want part.</li>
          <li><strong>Make your own.</strong> The workshop: make a shop theme${sw5e ? "" : " or recipes"}
            with an LLM (any you like) in four steps, the answer checked
            before anything is saved. See "Using an LLM".</li>
          <li><strong>Shop themes.</strong> The stocking rules behind each trade,
            as editable JSON: what it sells, what it never sells, what it is
            called${sw5e ? "" : ", and whether it takes commissions"}.</li>
          <li><strong>Haggle, steal and upgrade rules.</strong> Every difficulty, price
            and span of days the module uses, in one place.</li>
          <li><strong>Shop names.</strong> The vocabulary shops are named from.
            Paste your own lists and every trade is renamed at once.</li>
          ${sw5e ? "" : `<li><strong>Campaign materials.</strong> Ironwood, star iron, whatever
            your world is made of. See "Your own materials".</li>`}
          <li><strong>Loot arrives unidentified.</strong> Off by default. On,
            the magic items (uncommon and up; never a plain +1 weapon,
            armour, shield or ammunition, though a Flame Tongue or Dragon Scale
            Mail is hidden) in a loot pile, vault or container the Emporium
            makes or fills, in treasure it reads from a journal, and on a body
            as it becomes a pile arrive unidentified: players see a name and a
            description from the item's look ("Grey-green cloak", faintly warm
            to the touch) and how strong it feels, never what it does. Shops
            never. Words you have written yourself are kept. On a pile you made
            by hand, <em>Make its magic unidentified</em> behind its Emporium button
            does the same. Identifying is as it always was: the Identify
            spell, you, or dnd5e's own Identify; the Appraiser prices it
            then.</li>
          ${sw5e ? "" : `<li><strong>Rare crafts: price scale.</strong> What a rare craft is
            worth, from 0.1 to 4 times dnd5e's prices. A legendary heart amulet
            at 200,000 gp is out of most parties' reach; at 0.25 it is 50,000,
            and the shop's fee and the materials follow.</li>
          <li><strong>Crafting by hand: materials cost.</strong> What a
            character pays to make something themselves, as a share of its
            worth. Half by default, the Player's Handbook's rule.</li>
          <li><strong>Harvesting: rare parts.</strong> On by default: a heart,
            an eye, a giant's blood, harder to cut out, for the rare crafts.</li>
          <li><strong>Harvesting: parts per body</strong> and <strong>Crafting:
            parts per recipe.</strong> Two sliders, 0.25x to 4x. The first
            multiplies how many of each part a body gives (at 2x an adult red
            dragon gives six scales, not three); the second, how many parts
            every recipe asks for (at 0.5x Hide Armor asks two hides, not
            four). Neither goes below one, a gland or venom sac stays one per
            creature, and your own journal lines keep the counts they say.</li>`}
          <li><strong>Check your merchants.</strong> Your own pictures for
            shops, and a list of any magic items on your shelves that do
            nothing when used. <strong>Look for working versions</strong>
            finds the same item in another pack you have that does something;
            <strong>Bring them in</strong> swaps them onto the shelves.</li>
          <li><strong>Markets remember.</strong> On by default. A settlement
            remembers what the party bought and sold there: flood a village
            with swords and its keepers pay less for the next one, for a few
            weeks. Off, every shop is a fresh slate.</li>
          <li><strong>Use Epic Rolls.</strong> With Epic Rolls 5e installed,
            haggle and steal checks go through it. Off, the check goes
            straight to the player who owns the character. If a roll ever
            hangs or fails twice, turn this off and run the Rolls rehearsal.</li>
          <li><strong>Stolen goods</strong>, <strong>What a fence pays</strong>
            and <strong>Heat cools after</strong>. What an honest shop does when
            offered something stolen (refuse it, buy it and whisper you, or
            not notice); what a fence or a crooked shop pays for it while it
            is hot; and how many days until only the shop it came from still
            knows it. The robbed shop always knows its own stock.</li>
          ${sw5e ? "" : `<li><strong>Crafting takes days.</strong> On by default: a craft or a
            scribed scroll goes on the world clock and arrives when its days
            are done. Off, it is made the moment it starts (by hand, on a
            check), and its days are a suggestion for your downtime. Shop
            upgrades and orders keep their days either way.</li>`}
        </ul>

        <p>A <strong>setting pack</strong> does more than rename things: it can
        also refuse to stock from a compendium that does not belong in its
        world, which is how a Norse market avoids selling Exandria firearms. It
        can only ever narrow the sources, never add one.</p>`
    },
    {
      id: "whats-new",
      name: "What's new",
      html: gbWhatsNewPageHtml()
    },
    {
      id: "when-something-looks-wrong",
      name: "When something looks wrong",
      html: `
        <p><strong>Start with Diagnostics</strong>, under Upkeep in the
        toolbox. It reads the failures that never raise an error and says
        which, with a button to fix most of them: Item Piles not set up for
        dnd5e, ${sw5e ? "credits not yet Item Piles' coin" : `electrum still in Item Piles' coins (a half-price sale reading
        53GP 1EP 4SP)`}, a compendium you chose and never installed. If it is
        all green and something still did nothing, the Rehearsal row plays
        that feature through on throwaway things and says which step failed.</p>

        <p><strong>A player says "nothing happened".</strong> Most player
        presses go to a GM's game to be carried out, so a GM has to be in the
        game; the player is told so if not. Next, the player needs a
        character: assigned to them, or one they own selected on the map.
        Then Diagnostics, then the Rehearsal for that feature.</p>

        ${sw5e ? "" : `<p><strong>A harvest offers nothing, or never asks.</strong> The
        creature has to be dead and the fight over; a body still dying, or
        one locked by you, is refused with the reason. The call after a fight
        needs <em>Harvest calls</em> on. A creature that is not in the Bazaar
        Harvest lines, a harvest book or the module's own rules yields only
        what it carried.</p>`}

        <p><strong>An Epic Roll never finishes.</strong> Epic Rolls needs the
        game's browser tab in front, and a stalled one blocks the next. Close
        it, then try again; if it happens twice, turn off <em>Use Epic
        Rolls</em> and the check goes to the player's own sheet.</p>

        <p><strong>A merchant's window will not open.</strong> Almost always an
        Item Piles data problem rather than this module. Re-generating the shop
        repairs it; so does reloading, since the module repairs known bad price
        modifiers at startup.</p>

        <p><strong>A shop stocks nothing, or almost nothing.</strong> Its trade,
        the settlement size and the party level together may leave very little
        to choose from. The generation report in chat says how many candidates
        it had, which is the fastest way to see which dial is too tight.</p>

        ${sw5e ? "" : `<p><strong>No Commission button.</strong> That trade does not do this
        work. Smiths, armorers, jewellers and magic shops do.</p>

        <p><strong>Nothing is offered to commission.</strong> Either the item is
        already at the top of the ladder and your compendiums hold no magic
        version of it, or the shop is too small for what you are asking. The
        panel says which.</p>

        <p><strong>A job never came back.</strong> If the item is gone from the
        character's sheet when its day arrives, the work cannot be applied. You
        are whispered when that happens, and the job sits in the ledger where
        you can call it off and refund it.</p>`}`
    }
  ].filter(page => !(sw5e && GB_SW5E_OFF_GUIDE_PAGES.includes(page.id)) && gbPlaysPageShown(page.id, gbPlaysOn)));
}

/**
 * What each version changed, as lang keys: a few lines the GM is whispered
 * once (owner's pick 3A, 0.135.0), and the rest kept for the guide's page.
 */
const GB_WHATS_NEW = Object.freeze({
  "0.174.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0174.Trim"]),
    more: Object.freeze(["WhatsNew.V0174.Once"])
  }),
  "0.173.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0173.Towns"]),
    more: Object.freeze(["WhatsNew.V0173.Folders", "WhatsNew.V0173.Looks"])
  }),
  // 0.171.0 shipped without its entry; keyed to 0.172.0 so every world on 0.171.0 or older hears it once.
  "0.172.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0171.World"]),
    more: Object.freeze(["WhatsNew.V0171.Word", "WhatsNew.V0171.Bounties", "WhatsNew.V0171.Prices", "WhatsNew.V0171.Clock", "WhatsNew.V0171.Away", "WhatsNew.V0172.Polish"])
  }),
  "0.169.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0169.Themes"]),
    more: Object.freeze(["WhatsNew.V0169.Shop", "WhatsNew.V0169.Rest", "WhatsNew.V0169.Sound", "WhatsNew.V0169.Moments"])
  }),
  "0.168.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0168.Page", "WhatsNew.V0168.Counter"]),
    more: Object.freeze(["WhatsNew.V0168.Book", "WhatsNew.V0168.Poster", "WhatsNew.V0168.Sample", "WhatsNew.V0168.Job", "WhatsNew.V0168.Themes"])
  }),
  "0.167.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0167.Bounties"]),
    more: Object.freeze(["WhatsNew.V0167.Coin", "WhatsNew.V0167.Door"])
  }),
  "0.163.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0163.Ledger"]),
    more: Object.freeze(["WhatsNew.V0163.Off"])
  }),
  "0.162.4": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01624.Load"]),
    more: Object.freeze([])
  }),
  "0.162.3": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01623.Chip"]),
    more: Object.freeze([])
  }),
  "0.162.2": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01622.Ink"]),
    more: Object.freeze(["WhatsNew.V01622.Undo", "WhatsNew.V01622.Order"])
  }),
  "0.162.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0162.Scales"]),
    more: Object.freeze(["WhatsNew.V0162.Greyed"])
  }),
  "0.158.1": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01581.Guide"]),
    more: Object.freeze([])
  }),
  "0.158.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0158.Name"]),
    more: Object.freeze(["WhatsNew.V0158.Kept"])
  }),
  "0.156.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0156.Dials"]),
    more: Object.freeze(["WhatsNew.V0156.Days"])
  }),
  "0.155.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0155.Signs"]),
    more: Object.freeze(["WhatsNew.V0155.Look"])
  }),
  "0.154.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0154.Settings"]),
    more: Object.freeze(["WhatsNew.V0154.Coins"])
  }),
  "0.153.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0153.Fixes"]),
    more: Object.freeze(["WhatsNew.V0153.Shops"])
  }),
  "0.152.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0152.Cards"]),
    more: Object.freeze(["WhatsNew.V0152.Off"])
  }),
  "0.151.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0151.Sw5e", "WhatsNew.V0151.Dod"]),
    more: Object.freeze([])
  }),
  "0.150.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0150.Commission", "WhatsNew.V0150.Rarity"]),
    more: Object.freeze(["WhatsNew.V0150.Windows"])
  }),
  "0.149.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0149.Sell", "WhatsNew.V0149.Coins"]),
    more: Object.freeze(["WhatsNew.V0149.Lists"])
  }),
  "0.148.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0148.Diag", "WhatsNew.V0148.Harvest"]),
    more: Object.freeze(["WhatsNew.V0148.Windows"])
  }),
  "0.147.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0147.Bodies"]),
    more: Object.freeze(["WhatsNew.V0147.Kinds"])
  }),
  "0.146.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0146.Grey"]),
    more: Object.freeze([])
  }),
  "0.145.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0145.Gate", "WhatsNew.V0145.Asks"]),
    more: Object.freeze(["WhatsNew.V0145.Hud"])
  }),
  "0.144.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0144.Credits", "WhatsNew.V0144.Dnd53"]),
    more: Object.freeze(["WhatsNew.V0144.Senses"])
  }),
  "0.143.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0143.Tabs", "WhatsNew.V0143.Guide"]),
    more: Object.freeze(["WhatsNew.V0143.Told", "WhatsNew.V0143.Rehearsal"])
  }),
  "0.142.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0142.Tally"]),
    more: Object.freeze(["WhatsNew.V0142.Journal"])
  }),
  "0.141.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0141.Srd", "WhatsNew.V0141.Files"]),
    more: Object.freeze(["WhatsNew.V0141.Kept", "WhatsNew.V0141.Gothic"])
  }),
  "0.140.1": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01401.Close"]),
    more: Object.freeze([])
  }),
  "0.140.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0140.Plays", "WhatsNew.V0140.Off"]),
    more: Object.freeze(["WhatsNew.V0140.Saga", "WhatsNew.V0140.Relaunch"])
  }),
  "0.139.2": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01392.Appraiser", "WhatsNew.V01392.Rolls"]),
    more: Object.freeze(["WhatsNew.V01392.TwoGMs"])
  }),
  "0.139.1": Object.freeze({
    lines: Object.freeze(["WhatsNew.V01391.Sw5e", "WhatsNew.V01391.Tutorial"]),
    more: Object.freeze(["WhatsNew.V01391.Workshop"])
  }),
  "0.139.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0139.Tutorial", "WhatsNew.V0139.Steps"]),
    more: Object.freeze(["WhatsNew.V0139.Guide", "WhatsNew.V0139.Shelf"])
  }),
  "0.138.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0138.Workshop", "WhatsNew.V0138.Tools"]),
    more: Object.freeze(["WhatsNew.V0138.Guide", "WhatsNew.V0138.Custom"])
  }),
  "0.137.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0137.Sw5e", "WhatsNew.V0137.Credits"]),
    more: Object.freeze(["WhatsNew.V0137.Game", "WhatsNew.V0137.Off"])
  }),
  "0.136.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0136.Sheet", "WhatsNew.V0136.Shop", "WhatsNew.V0136.Exit"]),
    more: Object.freeze(["WhatsNew.V0136.Chip"])
  }),
  "0.135.0": Object.freeze({
    lines: Object.freeze(["WhatsNew.V0135.Players", "WhatsNew.V0135.Restock", "WhatsNew.V0135.Stock"]),
    more: Object.freeze(["WhatsNew.V0135.Haggle", "WhatsNew.V0135.TurnedDown", "WhatsNew.V0135.Saga",
      "WhatsNew.V0135.Standing", "WhatsNew.V0135.Guide", "WhatsNew.V0135.Words"])
  })
});

/**
 * The version whose scripts are running. A world reloaded rather than
 * restarted keeps the server's old manifest, so game.modules reports the old
 * number (found live, 0.135.0); the build stamps its own (GB_BUILD_VERSION).
 */
function gbLoadedVersion() {
  return typeof GB_BUILD_VERSION === "string" && GB_BUILD_VERSION
    ? GB_BUILD_VERSION : String(game.modules?.get?.(GB_ID)?.version ?? "");
}

/** A What's new line, said where the strings are loaded. */
function gbWhatsNewLine(key) {
  return typeof gbT === "function" ? gbT(key) : key;
}

/** The versions with something to say, newest first. */
function gbWhatsNewVersions() {
  return Object.keys(GB_WHATS_NEW).sort((a, b) => (gbVersionBelow(a, b) ? 1 : gbVersionBelow(b, a) ? -1 : 0));
}

/** The guide's What's new page: every version, newest first. */
function gbWhatsNewPageHtml() {
  return gbWhatsNewVersions().map(version => [version, GB_WHATS_NEW[version]]).map(([version, said]) =>
    `<h2>${gbEscapeHtml(version)}</h2><ul>${[...said.lines, ...said.more].map(k => `<li>${gbEscapeHtml(gbWhatsNewLine(k))}</li>`).join("")}</ul>`
  ).join("\n");
}

/**
 * The card: what every version since the one this world last saw brought,
 * newest first, three lines of it and the rest counted, with a way into the
 * guide; "" when nothing is unseen. A world that skipped a version hears both
 * (the owner installs 0.136.0 straight over 0.134.2).
 * @param {string} version  the version loaded
 * @param {string} [seen]   the version this world last saw; "" before 0.135.0 kept one
 */
function gbWhatsNewHtml(version, seen = "") {
  const unseen = gbWhatsNewVersions()
    .filter(v => !gbVersionBelow(version, v) && (!seen || gbVersionBelow(seen, v)));
  if (!unseen.length) return "";
  const all = unseen.flatMap(v => [...GB_WHATS_NEW[v].lines]).concat(unseen.flatMap(v => [...GB_WHATS_NEW[v].more]));
  const shown = all.slice(0, 3);
  const rest = all.length - shown.length;
  const more = rest ? `<div class="gb-report-meta">${gbEscapeHtml(gbCount("WhatsNew.More", rest))}</div>` : "";
  const title = unseen.length === 1 ? gbT("WhatsNew.Title", { version: unseen[0] })
    : seen ? gbT("WhatsNew.Since", { version: seen }) : gbT("WhatsNew.TitleAll");
  return `<div class="grand-bazaar-report"><strong>${gbEscapeHtml(title)}</strong>`
    + `<ul class="gb-report-list">${shown.map(k => `<li>${gbEscapeHtml(gbWhatsNewLine(k))}</li>`).join("")}</ul>`
    + `<div><button type="button" class="gb-open-guide" data-page="whats-new"><i class="fas fa-book-open"></i> `
    + `${gbEscapeHtml(gbT("WhatsNew.Open"))}</button></div>${more}</div>`;
}

/** Whisper it to the GMs, once per version (see gbWelcome). */
async function gbWhatsNewCard(version, seen = "") {
  const content = gbWhatsNewHtml(version, seen);
  if (!content) return null;
  return ChatMessage.create({ speaker: { alias: GB_TITLE }, whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), content });
}

/**
 * What a GM's load says: the first-run question for a world new to the
 * Bazaar, What's new for one that has seen an earlier version, or nothing.
 * A world that has a shop, or was offered the guide, had the Bazaar before
 * 0.135.0 even with nothing chosen.
 *
 * @param {{choice: string, seen: string, version: string, offered: boolean, hasShops: boolean}} state
 * @returns {"first-run"|"whats-new"|"nothing"}
 */
function gbWelcomePlan({ choice = "", seen = "", version = "", offered = false, hasShops = false } = {}) {
  if (!choice && !seen && !offered && !hasShops) return "first-run";
  return seen === version ? "nothing" : "whats-new";
}

/**
 * Each first-run choice, as the switches it sets (owner's pick 5A, 0.135.0).
 * Anything not named is left as it is; every one can be changed in Settings.
 */
const GB_FIRST_RUN_PRESETS = Object.freeze({
  // Since 0.140.0 a choice sets What this world plays first; a part off keeps its
  // own rules as they are, so switching it on later finds them unchanged.
  shops: Object.freeze({ playsStealing: true, playsHarvest: false, playsCraft: false, playsLoot: false, killTally: false }),
  crafting: Object.freeze({ playsStealing: true, playsHarvest: true, playsCraft: true, playsLoot: false,
    harvestCall: true, craftSelfEnabled: true, scribeScrolls: true,
    discoverRecipes: false, sizeUpTeaches: false, rareSpoilDays: 0, killTally: false }),
  everything: Object.freeze({ playsStealing: true, playsHarvest: true, playsCraft: true, playsLoot: true,
    harvestCall: true, craftSelfEnabled: true, scribeScrolls: true,
    discoverRecipes: true, sizeUpTeaches: true, rareSpoilDays: 7, lootUnidentified: true, dropOnDefeat: true, killTally: true })
});

/** What each card says, its keys spelled out so the lang file's checks can find them. */
const GB_FIRST_RUN_CARDS = Object.freeze([
  { id: "shops", name: "FirstRun.Shops.Name", lines: ["FirstRun.Shops.Line1", "FirstRun.Shops.Line2", "FirstRun.Shops.Line3"] },
  { id: "crafting", name: "FirstRun.Crafting.Name", lines: ["FirstRun.Crafting.Line1", "FirstRun.Crafting.Line2", "FirstRun.Crafting.Line3"] },
  { id: "everything", name: "FirstRun.Everything.Name", lines: ["FirstRun.Everything.Line1", "FirstRun.Everything.Line2", "FirstRun.Everything.Line3", "FirstRun.Everything.Line4"] }
].map(card => Object.freeze(card)));

/** Set a first-run choice's switches and remember it. */
async function gbApplyFirstRun(choice) {
  const preset = GB_FIRST_RUN_PRESETS[choice];
  if (!preset) return false;
  for (const [key, value] of Object.entries(preset)) await game.settings.set(GB_ID, key, value);
  await game.settings.set(GB_ID, "firstRunChoice", choice);
  return true;
}

/** A GM's load: the first-run question, or What's new, said once by one GM. */
async function gbWelcome() {
  if (!game.user?.isGM || !gbResponsibleGM()) return;
  const version = gbLoadedVersion();
  const choice = String(gbSetting("firstRunChoice", "") ?? "");
  const seenBefore = String(gbSetting("lastSeenVersion", "") ?? "");
  const plan = gbWelcomePlan({
    choice, version, seen: seenBefore,
    offered: !!gbSetting("guideOffered", false),
    hasShops: !!game.actors?.some?.(a => !!gbShopData(a))
  });
  if (plan === "first-run") {
    await game.settings.set(GB_ID, "guideOffered", true);
    new GBFirstRun().render(true);
  } else if (!choice) {
    await game.settings.set(GB_ID, "firstRunChoice", "existing");
  }
  // Marked seen first, so a second GM loading meanwhile finds it said (review).
  if (gbSetting("lastSeenVersion", "") !== version) await game.settings.set(GB_ID, "lastSeenVersion", version);
  if (plan === "whats-new") await gbWhatsNewCard(version, seenBefore);
}

/** The first-run question: three cards, each a set of switches. */
class GBFirstRun extends foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "grand-bazaar-first-run",
    tag: "div",
    window: { title: "GRAND-BAZAAR.FirstRun.Title", icon: "fas fa-scale-balanced", resizable: true },
    position: { width: 680, height: 460 },
    classes: ["grand-bazaar", "gb-dialog", "gb-first-run"],
    actions: { pick: GBFirstRun.#onPick }
  };

  static PARTS = { body: { template: "modules/grand-bazaar/templates/first-run.hbs" } };

  picked = false;

  async _prepareContext() {
    // An SW5E world has shops alone to offer (0.137.0): the other cards would
    // turn on what SW5E keeps off.
    const sw5e = gbIsSw5e();
    const cards = sw5e ? GB_FIRST_RUN_CARDS.filter(card => card.id === "shops") : GB_FIRST_RUN_CARDS;
    return {
      sw5e,
      choices: cards.map(card => ({ id: card.id, name: gbT(card.name), lines: card.lines.map(k => gbT(k)) }))
    };
  }

  /** Closed without a pick: today's defaults stand, and it is not asked again. */
  _onClose(options) {
    super._onClose?.(options);
    if (!this.picked) game.settings.set(GB_ID, "firstRunChoice", "skipped").catch(() => {});
  }

  static async #onPick(event, target) {
    const choice = target?.dataset?.choice;
    if (!GB_FIRST_RUN_PRESETS[choice]) return;
    this.picked = true;
    await gbApplyFirstRun(choice);
    gbInfo("FirstRun.Done", { choice: gbT(GB_FIRST_RUN_CARDS.find(c => c.id === choice)?.name ?? "") });
    await this.close();
    await gbOpenGuide();
  }
}

/** A button in a guide page: @Bazaar[tool]{Label}. */
const GB_BAZAAR_LINK_RE = /@Bazaar\[([a-z]+)\](?:\{([^}]+)\})?/g;

/** What @Bazaar[tool]{Label} becomes on the page. */
function gbBazaarLinkHtml(tool, label) {
  const icon = tool === "settings" ? "fas fa-gears" : tool === "players" ? "fas fa-users"
    : GB_GUIDE_OPENS[tool]?.icon ?? (globalThis.GB_TOOL_ROWS ?? []).find(r => r.key === tool)?.icon ?? "fas fa-store";
  return `<a class="gb-open-tool" data-gb-tool="${gbEscapeHtml(tool)}"><i class="${icon}"></i> ${gbEscapeHtml(label ?? tool)}</a>`;
}

/**
 * What a @Bazaar button may open: the guide's own, never a row that writes as
 * it is pressed. The enricher reads any text, chat and item descriptions
 * included, so a player could write one for the GM to click (review, 0.135.0).
 */
const GB_BAZAAR_LINK_TOOLS = Object.freeze(["diagnose", "settlement", "players", "rehearse", "settings", "guide",
  "workshop", "themes", "recipeimport", "plays"]);

/**
 * The windows a guide button opens that are not toolbox rows (0.138.0, the
 * Make your own pages). Each only opens a window; nothing is written until
 * the GM presses something in it.
 */
const GB_GUIDE_OPENS = Object.freeze({
  workshop: { icon: "fas fa-wand-magic-sparkles", open: () => new GBWorkshop().render(true) },
  themes: { icon: "fas fa-store", open: () => new GBThemeEditor().render(true) },
  recipeimport: { icon: "fas fa-file-import", open: () => new GBRecipeImport().render(true) },
  plays: { icon: "fas fa-toggle-on", open: () => gbOpenPlays() }
});

/** Open what a guide button names: a toolbox row, or Settings. GMs only, as the toolbox is. */
function gbOpenBazaarTool(tool) {
  if (!game.user?.isGM || !GB_BAZAAR_LINK_TOOLS.includes(tool)) return;
  if (tool === "settings") {
    const sheet = game.settings?.sheet ?? new foundry.applications.settings.SettingsConfig();
    sheet.render(true);
    return;
  }
  if (GB_GUIDE_OPENS[tool]) { GB_GUIDE_OPENS[tool].open(); return; }
  globalThis.GB_TOOL_OPENS?.[tool]?.();
}

/** The enricher and the clicks, once, at init. */
function gbRegisterGuideLinks() {
  CONFIG.TextEditor.enrichers.push({
    pattern: GB_BAZAAR_LINK_RE,
    enricher: async (match) => {
      const holder = document.createElement("span");
      holder.innerHTML = gbBazaarLinkHtml(match[1], match[2]);
      return holder.firstElementChild;
    }
  });
  document.addEventListener("click", (event) => {
    const tool = event.target?.closest?.(".gb-open-tool");
    if (tool) { event.preventDefault(); gbOpenBazaarTool(tool.dataset.gbTool); return; }
    const guide = event.target?.closest?.(".gb-open-guide");
    if (guide) { event.preventDefault(); gbOpenGuide(guide.dataset.page ?? null); }
  });
}

/**
 * Each page with a translation laid over it, where one has been supplied.
 *
 * The same pattern gbLabel uses. The guide is the largest body of English in
 * the module, and moving it wholesale into lang/en.json would make it
 * translatable at the cost of making it very hard to edit -- which its own
 * header says is the point of keeping it as data. This way a translator adds
 * GRAND-BAZAAR.Guide.Page.<id>.Name and .Html and those win, while the English
 * stays here, readable, for the GM who wants to reword a paragraph for their
 * own table.
 *
 * @param {Array<{id: string, name: string, html: string}>} pages
 * @returns {Array<{id: string, name: string, html: string}>}
 */
function gbGuideTranslated(pages) {
  return pages.map(page => ({
    ...page,
    name: gbLabel(`Guide.Page.${page.id}`, "Name", page.name),
    html: gbLabel(`Guide.Page.${page.id}`, "Html", page.html)
  }));
}

/**
 * What bringing a guide up to date does, page by page (0.135.0). It used to be
 * written once and never again, so a world that opened it in an old version
 * kept that version's words for good.
 *
 * A page this module stamped and nobody has edited since is rewritten; one the
 * GM has edited is kept; a page this version has and the journal lacks is
 * added. A page written before pages were stamped cannot be told from one the
 * GM changed, so if any such page differs from this version's, the journal is
 * set aside whole (renamed, never deleted) and a fresh guide written.
 *
 * @param {Array<{id: string, name: string, content: string, flags: object}>} existing  the journal's pages
 * @param {Array<{id: string, name: string, html: string}>} fresh                       gbGuidePages()
 * @returns {{setAside: boolean, refresh: object[], keep: object[], create: object[], stamp: object[]}}
 */
function gbGuidePlan(existing, fresh, { hidden = [] } = {}) {
  const plan = { setAside: false, refresh: [], keep: [], create: [], stamp: [], drop: [] };
  const byGuideId = new Map();
  const unstamped = [];
  for (const page of existing ?? []) {
    const id = page.flags?.[GB_ID]?.guidePageId;
    if (id) byGuideId.set(id, page);
    else unstamped.push(page);
  }
  for (const page of fresh ?? []) {
    const had = byGuideId.get(page.id) ?? unstamped.find(p => p.name === page.name) ?? null;
    if (!had) { plan.create.push(page); continue; }
    const f = had.flags?.[GB_ID] ?? {};
    const content = String(had.content ?? "");
    if (!f.guidePageId) {
      // Written before stamps: the same words are simply stamped; anything else
      // may be the GM's, and is not overwritten.
      if (content === page.html) plan.stamp.push({ page, had });
      else plan.setAside = true;
      continue;
    }
    if (gbHashSeed(content) !== f.guidePageStored) plan.keep.push({ page, had });
    else if (f.guidePageSource !== gbHashSeed(page.html)) plan.refresh.push({ page, had });
  }
  if (plan.setAside) return { setAside: true, refresh: [], keep: [], create: [], stamp: [], drop: [] };
  // A page of a part this world stopped playing (0.143.0): taken out only while
  // it is still the module's own words, and written again when the part is back.
  // One the GM edited stays; one this version merely stopped writing is never touched.
  for (const id of hidden) {
    const had = byGuideId.get(id);
    if (had && gbHashSeed(String(had.content ?? "")) === had.flags?.[GB_ID]?.guidePageStored) plan.drop.push({ had });
  }
  return plan;
}

/** A guide page as it is written, stamped so a later version can tell whether it was edited. */
function gbGuidePageData(page, index) {
  return {
    name: page.name, type: "text", sort: (index + 1) * 100,
    text: { content: page.html, format: 1 },
    flags: { [GB_ID]: { guidePageId: page.id, guidePageSource: gbHashSeed(page.html) } }
  };
}

/** After Foundry has stored a page: what it holds, so an edit since can be told. */
async function gbStampGuideStored(page) {
  await page.update({ [`flags.${GB_ID}.guidePageStored`]: gbHashSeed(page.text?.content ?? "") });
}

/**
 * The two guides this module writes: the GM's Read me first, and the players'
 * page (owner's pick 1B, 0.135.0), which every player can read. Both are kept
 * up to date the same way, page by page.
 */
const GB_GUIDE_BOOKS = Object.freeze({
  gm: Object.freeze({ flag: GB_GUIDE_FLAG, name: () => `${GB_TITLE}: read me first`, oldName: () => GB_OLD_TITLES.map(title => `${title}: read me first`), pages: () => gbGuideInCredits(gbGuidePages()), ownership: () => null }),
  players: Object.freeze({ flag: "playersGuide", name: () => gbT("PlayersGuide.Name"), oldName: () => GB_OLD_TITLES.map(title => `${title}: for players`), pages: () => gbGuideInCredits(gbPlayersGuidePages()),
    ownership: () => ({ default: CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2 }) })
});

/** A guide's pages in the world's coin: credits in an SW5E world (0.137.0). */
function gbGuideInCredits(pages) {
  return pages.map(page => ({ ...page, name: gbCreditText(page.name), html: gbCreditText(page.html) }));
}

/** Write a fresh guide journal, every page stamped. */
async function gbWriteGuide(book = GB_GUIDE_BOOKS.gm, { folder = null } = {}) {
  const ownership = book.ownership();
  const journal = await JournalEntry.implementation.create({
    name: book.name(),
    // 0.169.2: a guide written in place of one set aside goes in that one's folder, not the journal root.
    ...(folder ? { folder } : {}),
    pages: book.pages().map(gbGuidePageData),
    ...(ownership ? { ownership } : {}),
    flags: { [GB_ID]: { [book.flag]: true, guideVersion: gbLoadedVersion(), guidePlays: gbPlaysKey() } }
  });
  for (const page of journal?.pages ?? []) await gbStampGuideStored(page);
  return journal;
}

/**
 * Bring a guide written by an earlier version up to date (see gbGuidePlan).
 * @param {JournalEntry} journal
 * @returns {Promise<JournalEntry>} the guide to open
 */
async function gbRefreshGuide(journal, book = GB_GUIDE_BOOKS.gm) {
  const version = gbLoadedVersion();
  // Written again when the module is newer, or when what this world plays has changed (0.143.0).
  const plays = gbPlaysKey();
  if (foundry.utils.getProperty(journal, `flags.${GB_ID}.guideVersion`) === version
    && foundry.utils.getProperty(journal, `flags.${GB_ID}.guidePlays`) === plays) return journal;
  // Written under one of the module's old names and never renamed: the new one (0.137.4, 0.158.0).
  await gbRenameOldDefault(journal, book.oldName?.(), book.name());
  const fresh = book.pages();
  const hidden = Object.keys(GB_PLAYS_PAGES).filter(id => !gbPlaysPageShown(id, gbPlaysOn));
  const plan = gbGuidePlan(journal.pages.contents.map(p => ({
    id: p.id, name: p.name, content: p.text?.content ?? "", flags: p.flags ?? {}
  })), fresh, { hidden });

  if (plan.setAside) {
    const oldName = gbT("Guide.OldName", { name: journal.name });
    await journal.update({ name: oldName, [`flags.${GB_ID}.-=${book.flag}`]: null });
    const made = await gbWriteGuide(book, { folder: journal.folder?.id ?? null });
    gbInfo("Guide.SetAside", { name: oldName }, { permanent: true });
    return made ?? journal;
  }

  for (const { page, had } of [...plan.refresh, ...plan.stamp]) {
    const doc = journal.pages.get(had.id);
    if (!doc) continue;
    const data = gbGuidePageData(page, fresh.indexOf(page));
    await doc.update({ name: page.name, "text.content": data.text.content, sort: data.sort, [`flags.${GB_ID}`]: data.flags[GB_ID] });
    await gbStampGuideStored(doc);
  }
  if (plan.create.length) {
    const made = await journal.createEmbeddedDocuments("JournalEntryPage",
      plan.create.map(page => gbGuidePageData(page, fresh.indexOf(page))));
    for (const doc of made ?? []) await gbStampGuideStored(doc);
  }
  if (plan.drop.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", plan.drop.map(d => d.had.id));
  await journal.update({ [`flags.${GB_ID}.guideVersion`]: version, [`flags.${GB_ID}.guidePlays`]: plays });
  if (plan.refresh.length || plan.create.length || plan.keep.length) {
    const count = plan.refresh.length + plan.create.length;
    if (plan.keep.length) gbInfoCount("Guide.UpdatedKept", count, { kept: plan.keep.map(k => k.had.name).join(", ") });
    else gbInfoCount("Guide.Updated", count);
  }
  return journal;
}

/**
 * The guide journal: the one this module wrote, brought up to date, or a new one.
 *
 * Found by flag rather than by name, so a GM can rename it, and reused rather
 * than duplicated, so their own notes on it survive.
 *
 * @returns {Promise<JournalEntry|null>}
 */
async function gbGuideJournal() {
  try {
    const existing = game.journal.find(j => foundry.utils.getProperty(j, `flags.${GB_ID}.${GB_GUIDE_FLAG}`));
    if (existing) return await gbRefreshGuide(existing);
    return await gbWriteGuide();
  } catch (err) {
    console.error("Angel's Emporium | could not write the guide:", err);
    gbError("Guide.WriteFailed");
    return null;
  }
}

/** The players' guide: the one this module wrote, brought up to date, or a new one in the Bazaar's folder. */
async function gbPlayersGuideJournal() {
  const book = GB_GUIDE_BOOKS.players;
  try {
    const existing = game.journal.find(j => foundry.utils.getProperty(j, `flags.${GB_ID}.${book.flag}`));
    if (existing) return await gbRefreshGuide(existing, book);
    const made = await gbWriteGuide(book);
    if (typeof gbFileJournal === "function") await gbFileJournal(made);
    return made;
  } catch (err) {
    console.error("Angel's Emporium | could not write the players' guide:", err);
    gbError("Guide.WriteFailed");
    return null;
  }
}

/**
 * Build or bring up to date the players' guide, open it for the GM, and ask
 * whether to show it to the table now.
 */
async function gbOpenPlayersGuide() {
  if (!game.user?.isGM) return null;
  const journal = await gbPlayersGuideJournal();
  if (!journal) return null;
  journal.sheet?.render(true);
  const show = await gbDialog.confirm({
    window: { title: "GRAND-BAZAAR.PlayersGuide.Name" },
    content: `<p>${gbEscapeHtml(gbT("PlayersGuide.ShowAsk"))}</p>`
  });
  if (show) {
    try { await game.journal.constructor.show(journal, { force: true }); }
    catch (err) { console.warn("Angel's Emporium | could not show the players' guide:", err); }
  }
  return journal;
}

/**
 * A link to the players' guide, the first time a harvest call or a study card
 * is written in this world ("call" or "study"); "" after that, and while no
 * players' guide has been built.
 * @param {"call"|"study"} kind
 * @returns {Promise<string>}
 */
async function gbPlayersGuideLinkOnce(kind) {
  try {
    const journal = game.journal?.find?.(j => j?.flags?.[GB_ID]?.playersGuide);
    if (!journal) return "";
    const told = { ...(gbSetting("playersGuideTold", {}) ?? {}) };
    if (told[kind]) return "";
    await game.settings.set(GB_ID, "playersGuideTold", { ...told, [kind]: true });
    return `<div class="gb-report-meta">${gbT("PlayersGuide.Link", { link: `@UUID[${journal.uuid}]{${gbEscapeHtml(gbT("PlayersGuide.Name"))}}` })}</div>`;
  } catch {
    return "";
  }
}

/**
 * The players' guide (owner's pick 1B): one page a player keeps open beside
 * the map. Each row starts from what they want to do and ends where the
 * button is; a few lines under it carry the numbers that matter.
 */
function gbPlayersGuidePages() {
  // The numbers as this table has them: the GM may have tuned them (review).
  const rules = typeof gbHaggleRules === "function" ? gbHaggleRules() ?? {} : {};
  const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : fallback);
  const pct = (value, fallback) => Math.round(num(value, fallback) * 100);
  const n = {
    r1: pct(rules.rung1, 0.1), r2: pct(rules.rung2, 0.2), r3: pct(rules.rung3, 0.35), step: num(rules.rungDC, 5),
    perPoint: pct(globalThis.GB_REPUTATION_DEFAULTS?.perPoint, 0.02), adj: num(rules.standingAdj, 1)
  };
  const rows = [
    ["Argue a price down", "The scales beside Buy, or Haggle and more, then Haggle", "That thing's row in the shop window (greyed where the shop won't haggle), or its title bar"],
    ["Sell from your pack", "Sell something, then Sell for or Haggle for; tick several to sell them at once", "The shop window's title bar, under Haggle and more"],
    ["Get what is not on the shelf", "Order something in", "Same. A quarter down, then days"],
    ["Have gear made better", "Commission", "Same, at a smith, armourer, jeweller or magic shop", "craft"],
    ["Take it without paying", "Steal", "Same. A miss is always caught", "", "stealing"],
    ["Cut up bodies after a fight", "Harvest them, then Roll or Pick parts", "The chat card, and the window it opens", "craft", "harvest"],
    ["Cut up a body near you", "Harvest, or Shift+H", "Token controls, left of the screen. The GM may be asked first", "craft", "harvest"],
    ["Keep a rare part fresh", "Preserve", "An alchemist's or magic shop's Workbench", "craft", "craft"],
    ["Craft, study, salvage, mend, scribe", "Emporium, then Workbench", "Your character sheet's title bar", "craft", "craft"],
    ["Learn what your parts make", "Study your parts", "Workbench, at the top", "craft", "craft"],
    ["Break gear down, or fix battered gear", "Salvage, Mend", "Workbench", "craft", "craft"],
    ["Write a scroll", "Scribe a scroll", "Workbench", "craft", "craft"],
    ["Lend a hand on a craft", "Help with the work", "Workbench, on the recipe", "craft", "craft"],
    ["Take a WANTED poster", "Take it", "The town's notice board journal"],
    ["Get a bounty paid", "Turn in", "Same"],
    ["Get a shop's bounty paid", "Turn in", "The shop window, under Bounties this shop pays. Kills are counted for the whole party as they happen"],
    ["See what things cost in a town", "Prices Current", "The top of the town's notice board journal"],
    ["See when your work is ready", "The workshop ledger", "Your sheet's Emporium card, or the token controls", "craft"],
    ["Drink", "Use it, then roll Constitution", "Your inventory"]
  ];
  // Harvesting and crafting are off in an SW5E world (0.137.0): their rows go;
  // and a part this world does not play (row[4], 0.140.0) takes its rows with it.
  const sw5e = gbIsSw5e();
  const shown = rows.filter(row => !(sw5e && row[3] === "craft") && (!row[4] || gbPlaysOn(row[4])));
  return gbGuideTranslated([{
    id: "what-to-press",
    name: "What to press, where",
    html: `
      <p>First, your GM assigns your character to you (Players list, bottom
      left: your name, User Configuration). Most of what follows asks the GM,
      who sets a DC; when the dice appear, roll.</p>
      <table>
        <thead><tr><th>To</th><th>Press</th><th>Where</th></tr></thead>
        <tbody>${shown.map(([to, press, where]) => `<tr><td>${to}</td><td><strong>${press}</strong></td><td>${where}</td></tr>`).join("")}</tbody>
      </table>
      <h2>Good to know</h2>
      <ul>
        <li><strong>Each shop remembers you</strong>, from -5 to +5, and the
          haggle, steal and sell windows say where you stand ("Warm, +2").
          Each point is ${n.perPoint}% on its prices and ${n.adj} on its haggle DCs. A won haggle
          is +1, a botched one -1; Intimidation costs a point, win or lose;
          getting caught stealing costs 3.</li>
        <li><strong>A haggle is a ladder:</strong> a win is ${n.r1}% off, then Push for ${n.r2}%, then ${n.r3}%, each push ${n.step} harder. Push and miss and the deal is
          off. A bad miss, or getting caught stealing, shuts haggling there
          until the next day; buying and selling go on.</li>
        ${sw5e ? "" : `<li><strong>A harvest roll:</strong> beat the DC well and you get more
          of each part; miss it and parts can come away damaged (worth half)
          or ruined.</li>`}
        <li><strong>Stolen goods:</strong> the shop you robbed always knows its
          own stock and will not buy it back.</li>
        <li><strong>The price sheet</strong> on a town's board says what is
          dear and what is cheap there. A figure struck through and written
          again in red was changed since the morning; Around the market says
          why. "Word of trouble" means something is stirring that nobody will
          name yet. Sell where it is dear, buy where it is cheap.</li>
        <li><strong>A WANTED poster with a seal and a danger stamp</strong>
          (Nuisance, Danger, Deadly) is a shop's own bounty. Every kill counts
          for the whole party as it happens, and it is paid at that shop:
          Turn in, under Bounties this shop pays.</li>
        <li><strong>Word travels.</strong> When a keeper greets you by name
          with something you did, word of it has reached their town. It moves
          their prices and haggles a little for you, or against you after a
          theft, and fades over a few weeks.</li>
        <li><strong>Lanterns and shutters.</strong> A lantern at the sign: it
          is night and the shop is open late. Shutters down over the shelf: it
          is shut, and the notice says why and when it opens again. Buying and
          haggling wait until then.</li>
        <li><strong>Nothing happened?</strong> Most of this needs your GM in
          the game, and your character selected on the map or assigned to
          you. You are told which.</li>
      </ul>`
  }]);
}

/**
 * Open the guide, writing it first if this world has never asked for it.
 * @returns {Promise<void>}
 */
async function gbOpenGuide(pageId = null) {
  const journal = await gbGuideJournal();
  const page = pageId ? journal?.pages?.find?.(p => p.flags?.[GB_ID]?.guidePageId === pageId) : null;
  journal?.sheet?.render(true, page ? { pageId: page.id } : {});
}

/**
 * The settings submenu entry.
 *
 * registerMenu wants an Application, and the guide is a journal rather than a
 * form, so this opens the journal and gets out of the way.
 */
class GBGuideMenu extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "grand-bazaar-guide-menu" };

  async render() {
    await gbOpenGuide();
    return this;
  }
}

Object.assign(globalThis, { GBGuideMenu, GBFirstRun, GB_SW5E_OFF_GUIDE_PAGES, GB_FIRST_RUN_PRESETS, GB_WHATS_NEW, GB_BAZAAR_LINK_RE, GB_GUIDE_BOOKS, GB_BAZAAR_LINK_TOOLS });

(globalThis.GB_RAN ??= new Set()).add("scripts/guide.js");
