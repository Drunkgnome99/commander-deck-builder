// How decks win: reads how a single card can end the game, and knows a list of well-known combos.
// Pure logic with no page access. Engine passes in its card helpers.
'use strict';
const Wins = (() => {
  // Each way to win: a title, how it works, what stops it, and whether it needs creatures to attack.
  // n is the number read from the card (damage, power...), when there is one.
  const KINDS = {
    combo: { title: 'Combo', how: 'These cards repeat each other without end once they are all on the table.', stop: 'Someone removes one of the pieces before you finish.' },
    alt: { title: 'Card that wins by itself', how: 'The card says “you win the game” or “that player loses the game”. Life totals don’t matter, only its condition.', stop: 'It gets removed before the condition is met.' },
    enter: { title: 'Damage whenever creatures enter', how: 'Every creature that arrives hurts your opponents, with no attack needed. Making many creatures at once can finish the whole table.', stop: 'The card is removed, or you run out of creatures to play.' },
    die: { title: 'Damage whenever creatures die', how: 'Each creature that dies takes life from your opponents, so even a board wipe helps you.', stop: 'The card is removed first, or your creatures get exiled instead.' },
    cast: { title: 'Damage whenever you cast spells', how: 'Each spell you cast also hurts your opponents. A turn with many cheap spells adds up fast.', stop: 'The card is removed, or you run out of spells.' },
    draw: { title: 'Damage whenever you draw', how: 'Every card you draw also deals damage, so drawing a lot becomes the attack.', stop: 'The card is removed.' },
    gain: { title: 'Damage whenever you gain life', how: 'Every time you gain life, your opponents lose some.', stop: 'The card is removed, or you stop gaining life.' },
    blast: { title: 'Big direct damage', how: 'Takes a large amount of life straight from opponents, with no attack. Best saved to finish players who are already low.', stop: 'It gets countered, or you don’t have enough mana yet.' },
    overrun: { title: 'One huge attack', how: 'Play it when you have several creatures. They all get much stronger for one turn, and you attack with everything.', stop: 'You have few creatures, or someone wipes the table first.', attack: true },
    pump: { title: 'Bigger creatures for good', how: 'Your whole team stays stronger every turn, so normal attacks finish players much sooner.', stop: 'You have few creatures, or the card is removed.', attack: true },
    combat: { title: 'Attack more than once a turn', how: 'You attack, your creatures untap, and you attack again in the same turn. That is twice the damage before anyone can recover.', stop: 'You have few creatures, or they can all be blocked.', attack: true },
    steal: { title: 'Attack with everyone’s creatures', how: 'You take every creature on the table for one turn and attack with all of them. Opponents have nothing left to block with.', stop: 'It gets countered, or there are few creatures on the table.', attack: true },
    double: { title: 'Doubled power', how: 'Doubles how hard a creature or your team hits. Two hits’ worth of damage lands at once.', stop: 'The creature is blocked or removed.', attack: true },
    turn: { title: 'Extra turns', how: 'You take another turn right away: draw, play and attack again before anyone can answer.', stop: 'It gets countered, or your table isn’t strong enough yet to use the turn.', attack: true },
    poison: { title: 'Poison', how: 'A player with 10 poison counters loses, whatever their life total is.', stop: 'Your creatures are blocked or removed.', attack: true },
    mill: { title: 'Emptying their library', how: 'A player who has to draw from an empty library loses. You put their cards into the graveyard until none are left.', stop: 'It is slow: each opponent starts with 99 cards.' },
    commander: { title: 'Commander damage', how: 'A player who has taken 21 combat damage from the same commander loses, even at high life.', stop: 'Your commander is blocked or removed.', attack: true },
    big: { title: 'Big creature that is hard to block', how: 'A large creature with flying or trample that keeps attacking. Slow, but opponents must answer it.', stop: 'A single removal spell.', attack: true },
  };

  const OWN = {
    'Thassa\'s Oracle': ['Play it when your library is nearly empty. If your devotion to blue is at least the number of cards left, you win. It needs a card that empties your library.', .5],
    'Laboratory Maniac': ['Empty your own library, then draw a card: you win instead of losing.', .5],
    'Jace, Wielder of Mysteries': ['Empty your own library, then draw a card: you win instead of losing.', .5],
    'Approach of the Second Sun': ['Cast it once. It goes back into your library, seventh from the top. Cast it a second time from your hand and you win.', 1],
    'Revel in Riches': ['Makes a Treasure whenever an opponent’s creature dies. Start your turn with ten Treasures and you win.', .8],
    'Darksteel Reactor': ['Gets one counter each of your turns and can’t be destroyed. At 20 counters you win. Very slow without help.', .5],
    'Felidar Sovereign': ['Start your turn with 40 or more life and you win. You begin at 40, so a little life gain is enough.', 1],
  };

  const SMALL = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const amount = s => { const m = s.match(/(?:deals?|loses?) (\d+|X|one|two|three|four|five)\b/i); return !m ? 0 : /^\d+$/.test(m[1]) ? +m[1] : SMALL[m[1].toLowerCase()] || 0; };
  const HURTS = /(deals? (\d+|X|that much|twice[^.]*)? ?damage[^.]*(each opponent|each player|any target|any other target|target opponent|target player)|(each|target) opponent loses? |each opponent loses|target player loses|deals? damage equal to[^.]*(each opponent|any target|target opponent)|deal damage equal to its power to any target)/i;
  const quote = s => `“${s.trim().replace(/\s+/g, ' ').replace(/[“”"]/g, "'")}”`;

  // Returns the best way this card can end a game: { kind, v (0-1), how, n } or null.
  function how(c, h) {
    if (c._win !== undefined) return c._win;
    const found = [], t = h.text(c), add = (kind, v, text, n, kin) => found.push({ kind, v, how: text, n, kin });
    if (!c.land) {
      const self = s => s.replace(/~/g, c.n.split(/,| \/\/ /)[0]);
      const parts = t.split(/\n/).flatMap(x => x.split(/(?<=\.)\s+/)).map(s => s.trim()).filter(Boolean);
      for (const s of parts) {
        if (/you win the game/i.test(s) && !/can't|would win/i.test(s)) add('alt', .5, `Wins the game if you meet its condition: ${quote(self(s))}`);
        else if (/(that player|target player|target opponent|each opponent|opponents?|they) loses? the game/i.test(s) && !/can't|don't/i.test(s)) add('alt', .6, `Knocks a player out: ${quote(self(s))}`);
        if (/gain control of (all|each) (other )?creatures|untap all creatures and gain control/i.test(s) && /until end of turn/i.test(s)) add('steal', 1, 'For one turn every creature on the table is yours, untapped and ready to attack.');
        if (/creatures you control [^.]*infect/i.test(s)) add('poison', 1, 'Attack with everything. Your creatures deal poison instead of damage, and 10 poison knocks a player out.');

        const when = /^(?:.*— ?)?(?:whenever|at the beginning)/i.test(s);
        if (when && HURTS.test(s) && !/combat damage to|to (its|that creature's|their) controller/i.test(s)) {
          const [cause] = s.split(/, /), n = amount(s), each = /each (opponent|player)/i.test(s), who = each ? 'each opponent' : 'one opponent';
          const text = `${quote(self(s))}${n ? ` That has to happen ${Math.ceil(40 / n)} times to take ${each ? 'every opponent' : 'one opponent'} from 40 life to 0, and other damage counts too.` : each ? '' : ` It hurts ${who} at a time.`}`;
          // Works only with one creature type, for example Dragons.
          const kin = (cause.match(/(?:another|a|an|one or more|other) (?:nontoken )?([A-Z][a-z]+)\b/) || [])[1];
          if (/enters?\b/i.test(cause) && /(another|a|one or more|nontoken|other)\b[^,]*(creature|token|you control)/i.test(cause) && !/^whenever ~ enters/i.test(cause) && !/opponent controls|artifact|land/i.test(cause)) add('enter', n === 1 ? .8 : .9, text + (/that creature's controller/i.test(s) ? ' Watch out: opponents’ creatures do it too.' : ''), n, kin);
          else if (/\bdies?\b|is put into (a|your) graveyard from/i.test(cause) && /(another|a|one or more|or)\b[^,]*(creature|you control)/i.test(cause)) add('die', .85, text, n, kin);
          else if (/casts?\b/i.test(cause) && /\byou\b|a player/i.test(cause) && !/first|second/i.test(cause)) add('cast', n > 1 ? .75 : .5, text, n);
          else if (/you draw/i.test(cause) && !/second/i.test(cause)) add('draw', .8, text, n);
          else if (/you gain life/i.test(cause)) add('gain', .75, text, n);
        } else if (!when || /^when ~ enters/i.test(s)) {
          const m = s.match(/each opponent loses (X|half|twice|\d+)/i), b = s.match(/deals? (X|twice X|\d+) damage to (each opponent|each player|any target|target player|each creature and each player|each creature without flying and each player)/i);
          const big = m ? (/^\d+$/.test(m[1]) ? +m[1] >= 4 : true) : b ? (/^\d+$/.test(b[1]) ? +b[1] >= 6 : true) : false;
          if (big && !/unless|sacrifices/i.test(s)) {
            const everyone = m || /each/i.test(b[2]), you = b && /each player|each creature/i.test(b[2]), X = /X/.test((m || b)[1]);
            add('blast', everyone ? .8 : .55, `${quote(self(s))} It takes life from ${everyone ? 'every opponent' : 'one player'} at once${X && /\{X\}/.test(c.m) ? ', and the more mana you spend, the bigger it is' : ''}.${you ? ' It hits you too, so be ahead on life.' : ''}`);
          }
        }
      }
      if (h.kw(c, 'Storm') && /loses? \d+ life|\d+ damage/i.test(t)) add('blast', .7, 'Copies itself for every spell cast before it this turn. Cast many cheap spells first, then this.');
      if (h.has(c, 'extra-combat-phase')) add('combat', 1, 'Gives you another attack in the same turn.');
      if (h.has(c, 'extra-turn') && /takes? (an|two) extra turn/i.test(t)) add('turn', /seven or more|would be put into/i.test(t) ? .4 : .6, /lose the game/i.test(t) ? 'Take one more turn, but you lose at the end of it. Only play it when that turn wins.' : 'Take another full turn right after this one.');

      const temp = parts.find(s => /creatures you control[^.]* (get|gets) \+(X|[2-9]|\d\d)/i.test(s) && /until end of turn/i.test(s));
      if (h.has(c, 'overrun') || temp) { const m = (temp || '').match(/\+(X|\d+)\/\+(X|\d+)/); const s = temp || parts.find(s => /creatures (you control )?[^.]*(get|gain|have|are)\b/i.test(s)) || '';
        add('overrun', 1, (s ? quote(self(s)) + ' ' : '') + (m && m[1] !== 'X' ? `With 10 attackers that is ${10 * m[1]} extra damage in one attack.` : 'Save it for one big attack with everything you have.')); }
      const anthem = parts.find(s => /creatures you control[^.]* gets? \+/i.test(s) && !/until end of turn/i.test(s) && !/^(when|whenever|at)\b/i.test(s));
      if (anthem) {
        const m = anthem.match(/\+(X|\d+)\/\+(X|\d+)/) || [], per = /for each|where X/i.test(anthem), n = +m[1] || 0;
        if (per) add('pump', .7, `${quote(self(anthem))} That bonus can grow large and it stays, so a few creatures are enough to finish a player.`);
        else if (n >= 2) add('pump', .6, `${quote(self(anthem))} It stays every turn. With 10 of those attackers that is ${10 * n} extra damage per attack.`, n);
      }
      if (h.has(c, 'power-doubler') && /double (the power|target|its|their|equipped)|double [^.]*power/i.test(t) && !/double ~'s power/i.test(t)) add('double', .5, 'Doubles a creature’s power, so one unblocked attacker can take a player out.');
      if (/(target|each) (opponent|player) (mills|puts the top) (half|X|ten|\w+teen|twenty|\d\d)/i.test(t)) add('mill', .4, 'Puts a large part of a library into the graveyard.');
      const p = h.num(c.p);
      if (c.creature && p >= 6 && (h.has(c, 'evasion') || h.kw(c, 'Trample') || h.kw(c, 'Flying'))) add('big', .5, `Hits for ${p}. It takes ${Math.ceil(40 / p)} hits to bring one player from 40 life to 0.`, p);
      if (OWN[c.n]) { found.length = 0; add('alt', OWN[c.n][1], OWN[c.n][0]); }
    }
    found.sort((a, b) => b.v - a.v);
    return (c._win = found[0] || null);
  }

  // ------------------------------------------------------------ combos
  // Each piece is a card name, or a list of cards that do the same job.
  // gives: win - ends the game; mana, turns, tokens, life, loop - endless amounts of that.
  const SAC = ['Viscera Seer', 'Carrion Feeder', 'Altar of Dementia', 'Ashnod\'s Altar', 'Phyrexian Altar', 'Goblin Bombardment', 'Yahenni, Undying Partisan', 'Woe Strider'];
  const DRAIN = ['Blood Artist', 'Zulaport Cutthroat', 'Bastion of Remembrance', 'Cruel Celebrant', 'Elas il-Kor, Sadistic Pilgrim', 'Falkenrath Noble', 'Vengeful Bloodwitch'];
  const COMBOS = [
    { p: [['Exquisite Blood', 'Bloodthirsty Conqueror'], ['Sanguine Bond', 'Vito, Thorn of the Dusk Rose', 'Marauding Blight-Priest', 'Enduring Tenacity', 'Cliffhaven Vampire', 'Defiant Bloodlord']], gives: 'win', how: 'Once an opponent loses any life, you gain life, which makes an opponent lose life, which gains you life… until they are all dead. Any life gained or lost starts it.' },
    { p: ['Thassa\'s Oracle', 'Demonic Consultation'], gives: 'win', how: 'Play the Oracle. While its ability waits, cast Demonic Consultation and name a card you don’t have. Your whole library is exiled, so the Oracle wins the game.' },
    { p: ['Mikaeus, the Unhallowed', 'Triskelion'], gives: 'win', how: 'Triskelion shoots opponents and then itself to die. Mikaeus brings it back with fresh counters. Repeat until everyone is dead.' },
    { p: ['Heliod, Sun-Crowned', 'Walking Ballista'], gives: 'win', how: 'Give the Ballista lifelink with Heliod. It shoots for 1, you gain 1 life, Heliod puts the counter back. Repeat. The Ballista needs at least 2 counters to start.' },
    { p: ['Kiki-Jiki, Mirror Breaker', ['Zealous Conscripts', 'Felidar Guardian', 'Restoration Angel', 'Pestermite', 'Deceiver Exarch', 'Village Bell-Ringer', 'Hyrax Tower Scout']], gives: 'win', how: 'Kiki-Jiki copies the other creature. The copy readies Kiki-Jiki again when it enters. Repeat for as many hasty attackers as you want, then attack.' },
    { p: ['Splinter Twin', ['Pestermite', 'Deceiver Exarch', 'Zealous Conscripts', 'Village Bell-Ringer']], gives: 'win', how: 'Put Splinter Twin on the creature. It makes a copy of itself, and the copy untaps the original. Repeat, then attack with all the copies.' },
    { p: ['Saheeli Rai', 'Felidar Guardian'], gives: 'win', how: 'Saheeli copies the Guardian. The copy blinks Saheeli, who comes back ready to copy again. Repeat, then attack with all the hasty copies.' },
    { p: ['Dualcaster Mage', ['Twinflame', 'Heat Shimmer']], gives: 'win', how: 'Cast the spell on any creature, then flash in Dualcaster Mage to copy it, aiming the copy at the Mage. Each new Mage copies the spell again. Attack with all the hasty Mages.' },
    { p: [['Niv-Mizzet, Parun', 'Niv-Mizzet, the Firemind'], ['Curiosity', 'Ophidian Eye', 'Tandem Lookout']], gives: 'win', how: 'Niv-Mizzet deals damage when you draw, and the other card lets you draw when he deals damage to an opponent. One draw starts a chain that kills the table.' },
    { p: [['Professor Onyx', 'Witherbloom Apprentice'], 'Chain of Smog'], gives: 'win', how: 'Cast Chain of Smog on yourself and keep copying it. Each copy drains your opponents, even with no cards left in hand.' },
    { p: ['Sedgemoor Witch', 'Chain of Smog'], gives: 'tokens', how: 'Cast Chain of Smog on yourself and keep copying it. Each copy makes a Pest, so you get as many creatures as you want.' },
    { p: ['Godo, Bandit Warlord', 'Helm of the Host'], gives: 'win', how: 'Each attack, the Helm makes a new Godo, and each new Godo gives you another attack. You keep attacking until everyone is dead.' },
    { p: ['Combat Celebrant', ['Helm of the Host', 'Kiki-Jiki, Mirror Breaker']], gives: 'win', how: 'Each attack makes a fresh copy of the Celebrant, and each copy gives you one more attack. You never stop attacking.' },
    { p: ['Aggravated Assault', ['Sword of Feast and Famine', 'Bear Umbra', 'Neheb, the Eternal', 'Savage Ventmaw']], gives: 'win', how: 'Each attack gives you the mana back to pay for another attack. Works with about five lands and an attacker that can connect.' },
    { p: ['Hellkite Charger', 'Bear Umbra'], gives: 'win', how: 'Attack with the Charger wearing Bear Umbra. Your lands untap, and seven of them pay for another attack. Repeat.' },
    { p: ['Najeela, the Blade-Blossom', ['Nature\'s Will', 'Druids\' Repository']], gives: 'win', how: 'Each attack gives back enough mana to use Najeela’s ability for another attack, with more Warriors each time.' },
    { p: ['Krenko, Mob Boss', 'Thornbite Staff', ['Skirk Prospector', 'Goblin Bombardment', 'Ashnod\'s Altar', 'Phyrexian Altar', 'Viscera Seer', 'Carrion Feeder']], gives: 'tokens', how: 'Put the Staff on Krenko. Tap him for Goblins, then sacrifice one: a creature died, so the Staff untaps Krenko. Repeat and the number of Goblins doubles again and again.' },
    { p: ['Krenko, Mob Boss', 'Intruder Alarm'], gives: 'tokens', how: 'Tap Krenko for Goblins. Creatures arriving untaps him through Intruder Alarm. Repeat for as many Goblins as you want.' },
    { p: ['Earthcraft', 'Squirrel Nest'], gives: 'tokens', how: 'Put the Nest on a basic land. Tap the land for a Squirrel, tap the Squirrel to untap the land, and repeat.' },
    { p: [['Scurry Oak', 'Herd Baloth'], ['Rosie Cotton of South Lane', 'Ivy Lane Denizen']], gives: 'tokens', how: 'Each new creature token puts a counter on the first card, and each counter makes another token. It never has to stop.' },
    { p: ['Chatterfang, Squirrel General', 'Pitiless Plunderer'], gives: 'loop', how: 'Sacrifice a Squirrel to Chatterfang. The Plunderer makes a Treasure, and Chatterfang adds a new Squirrel. The Treasure pays for the next one. It can shrink and kill opposing creatures one by one, and wins with a card that hurts opponents when creatures die.' },
    { p: ['Gravecrawler', 'Phyrexian Altar', DRAIN], gives: 'win', how: 'With another Zombie on the table: sacrifice Gravecrawler for black mana, cast it again from the graveyard with that mana, and repeat. Each death takes life from your opponents.' },
    { p: ['Gravecrawler', 'Rooftop Storm', SAC, DRAIN], gives: 'win', how: 'With another Zombie on the table: Gravecrawler is free to cast from the graveyard. Sacrifice it, cast it again, and repeat. Each death takes life from your opponents.' },
    { p: ['Karmic Guide', 'Reveillark', SAC, DRAIN], gives: 'win', how: 'Sacrifice Reveillark to bring back Karmic Guide, which brings back Reveillark. Sacrifice both and repeat. Each death takes life from your opponents.' },
    { p: [['Melira, Sylvok Outcast', 'Vizier of Remedies'], 'Murderous Redcap', SAC], gives: 'win', how: 'Redcap deals damage when it enters. Sacrifice it and it comes back, and the first card stops it from getting its -1/-1 counter, so it can do this forever.' },
    { p: [['Melira, Sylvok Outcast', 'Vizier of Remedies'], 'Kitchen Finks', SAC], gives: 'life', how: 'Sacrifice Finks, it returns and gains you 2 life. The first card stops it from getting its -1/-1 counter, so you can repeat it for as much life as you want.' },
    { p: ['Spike Feeder', ['Heliod, Sun-Crowned', 'Archangel of Thune']], gives: 'life', how: 'Remove a counter from Spike Feeder to gain life, which puts a counter back. Repeat for as much life as you want.' },
    { p: ['Mindcrank', ['Bloodchief Ascension', 'Duskmantle Guildmage']], gives: 'win', how: 'When an opponent loses life they mill cards, and cards going to their graveyard make them lose life. Any damage starts it. (Bloodchief Ascension needs its three counters first.)' },
    { p: ['Painter\'s Servant', 'Grindstone'], gives: 'win', how: 'Painter’s Servant makes every card the same color, so Grindstone never stops and empties a player’s whole library. They lose on their next draw.' },
    { p: ['Helm of Obedience', ['Rest in Peace', 'Leyline of the Void']], gives: 'win', how: 'Cards never reach the graveyard, so the Helm never stops. It exiles a player’s whole library, and they lose on their next draw.' },
    { p: ['Bolas\'s Citadel', 'Sensei\'s Divining Top', 'Aetherflux Reservoir'], gives: 'win', how: 'Play cards from the top of your library with life, and put the Top back on top to play it again. Aetherflux Reservoir gives more life for each spell, then pays 50 life to deal 50 damage.' },
    { p: ['Sensei\'s Divining Top', 'Mystic Forge', ['Etherium Sculptor', 'Foundry Inspector', 'Jhoira\'s Familiar', 'Cloud Key', 'Helm of Awakening']], gives: 'loop', how: 'The Top costs nothing, draws you a card and goes on top of your library, where you can cast it again. You draw your whole deck.' },
    { p: ['Underworld Breach', 'Brain Freeze', 'Lion\'s Eye Diamond'], gives: 'win', how: 'Cast the Diamond and Brain Freeze again and again from the graveyard. Brain Freeze fills your graveyard to pay for it, then empties everyone else’s library.' },
    { p: ['Time Sieve', ['Thopter Assembly', 'Tivit, Seller of Secrets']], gives: 'turns', how: 'You make at least five artifacts every turn, and Time Sieve turns five artifacts into an extra turn. No one else gets to play again. With Tivit, his attack must connect.' },
    { p: ['Sage of Hours', 'Ezuri, Claw of Progress'], gives: 'turns', how: 'With five or more experience counters, Ezuri gives the Sage enough counters each turn to take another turn.' },
    { p: ['Thopter Foundry', 'Sword of the Meek', ['Krark-Clan Ironworks', 'Ashnod\'s Altar']], gives: 'mana', how: 'Sacrifice the Sword for a Thopter, and the Sword returns by itself. Sacrifice the Thopter for 2 mana, which pays for the next one. You gain mana and life each round.' },
    { p: ['Isochron Scepter', 'Dramatic Reversal'], gives: 'mana', how: 'Put Dramatic Reversal under the Scepter. It untaps your mana rocks and the Scepter. If your rocks and mana creatures make 3 or more, you gain mana every time.' },
    { p: ['Basalt Monolith', ['Rings of Brighthearth', 'Power Artifact', 'Forsaken Monument', 'Kinnan, Bonder Prodigy']], gives: 'mana', how: 'The Monolith can untap itself for 3 mana. With the other card, it makes more than it costs each time.' },
    { p: ['Grim Monolith', 'Power Artifact'], gives: 'mana', how: 'Power Artifact makes untapping the Monolith cost less than the mana it makes. Repeat.' },
    { p: ['Deadeye Navigator', ['Peregrine Drake', 'Palinchron', 'Great Whale']], gives: 'mana', how: 'Pair the two creatures. Spend 2 mana to blink the second one, which untaps five or more lands. You gain mana every time.' },
    { p: ['Peregrine Drake', 'Ghostly Flicker', 'Archaeomancer'], gives: 'mana', how: 'Flicker both creatures: the Drake untaps your lands and Archaeomancer returns Ghostly Flicker to your hand. Repeat.' },
    { p: ['Food Chain', ['Eternal Scourge', 'Misthollow Griffin', 'Squee, the Immortal']], gives: 'mana', how: 'Exile the creature to Food Chain for more mana than it costs, then cast it again from exile. The mana can only be spent on creatures.' },
    { p: ['Devoted Druid', 'Vizier of Remedies'], gives: 'mana', how: 'The Druid untaps by taking a -1/-1 counter, and the Vizier stops the counter. Tap and untap for as much green mana as you want.' },
    { p: [['Bloom Tender', 'Faeburrow Elder'], ['Freed from the Real', 'Pemmin\'s Aura']], gives: 'mana', how: 'Put the Aura on the creature. It taps for one mana of each of your colors, and one blue mana untaps it. With two or more colors on the table you gain mana every time.' },
    { p: [['Priest of Titania', 'Elvish Archdruid', 'Karametra\'s Acolyte', 'Marwyn, the Nurturer', 'Circle of Dreams Druid'], ['Umbral Mantle', 'Sword of the Paruns', 'Staff of Domination']], gives: 'mana', how: 'Once the creature taps for more than it costs to untap it (4 mana, or 5 with the Staff), you can repeat it for as much mana as you want.' },
    { p: ['Grand Architect', 'Pili-Pala'], gives: 'mana', how: 'Turn Pili-Pala blue. Tap it with the Architect for 2 mana, and use that mana to untap it, which gives 1 more. Repeat.' },
    { p: ['Brago, King Eternal', 'Strionic Resonator'], gives: 'mana', how: 'When Brago hits, copy his ability with the Resonator and blink your mana rocks and the Resonator. If your rocks make 3 or more, you gain mana every time.' },
    { p: ['Displacer Kitten', 'Teferi, Time Raveler', 'Sol Ring'], gives: 'mana', how: 'Casting Sol Ring blinks Teferi, who returns Sol Ring to your hand and draws a card. Cast it again and repeat: you draw your deck and make mana.' },
  ];
  const GIVES = {
    win: 'Wins the game', mana: 'Endless mana', turns: 'Endless turns', tokens: 'Endless creatures', life: 'Endless life', loop: 'Endless loop',
  };
  const AFTER = {
    win: '', turns: 'You then attack every turn until everyone is dead.',
    tokens: 'You then win by attacking with them. They can’t attack until your next turn unless you give them haste.',
    life: 'This keeps you alive but doesn’t win by itself. You still need a way to finish.',
    loop: '',
    mana: 'Mana doesn’t win by itself. You need something to spend it on',
  };
  // Cards that turn endless mana into a win.
  const SPEND = ['Walking Ballista', 'Exsanguinate', 'Torment of Hailfire', 'Crackle with Power', 'Comet Storm', 'Fireball', 'Finale of Devastation', 'Debt to the Deathless', 'Staff of Domination', 'Helix Pinnacle', 'Thrasios, Triton Hero', 'Jaya\'s Immolating Inferno', 'Banefire', 'Blue Sun\'s Zenith', 'Stroke of Genius'];

  let made = null, madeFor = null;
  function list(db, norm) {
    if (madeFor === db) return made;
    const card = n => { const c = db.byName.get(norm(n)); return c && c.l === 1 ? c : null; };
    madeFor = db;
    made = COMBOS.map(x => ({ slots: x.p.map(s => [].concat(s).map(card).filter(Boolean)), gives: x.gives, how: x.how })).filter(x => x.slots.every(s => s.length));
    made.spend = SPEND.map(card).filter(Boolean);
    return made;
  }
  // Combos you can make from the cards `has` accepts. Also returns ones short of a single piece (missing).
  function combos(db, norm, has, allowed = () => true) {
    const full = [], near = [], all = list(db, norm), spend = all.spend.filter(c => has(c) && allowed(c));
    for (const x of all) {
      const mine = x.slots.map(s => s.filter(c => has(c) && allowed(c)));
      const gaps = mine.map((m, i) => m.length ? -1 : i).filter(i => i >= 0);
      if (gaps.length > 1) continue;
      const after = x.gives === 'mana' ? AFTER.mana + (spend.length ? `, such as ${spend.slice(0, 3).map(c => c.n).join(' or ')}.` : ', like Walking Ballista or Exsanguinate. You have none of the usual ones here.') : AFTER[x.gives];
      const row = { gives: x.gives, label: GIVES[x.gives], how: x.how, after, wins: ['win', 'turns', 'tokens'].includes(x.gives) || (x.gives === 'mana' && spend.length > 0), pieces: mine.filter(m => m.length).map(m => m[0]), also: mine.flatMap(m => m.slice(1)), spend };
      if (!gaps.length) full.push(row);
      else { const want = x.slots[gaps[0]].filter(allowed); if (want.length && row.pieces.length) near.push(Object.assign(row, { missing: want })); }
    }
    return { full, near };
  }

  return { KINDS, GIVES, how, combos, list, COMBOS };
})();
