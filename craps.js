// Craps rules: no DOM and no graphics. Amounts are whole dollars.
//
// Winning bets are paid to the bankroll and stay on the table; losing bets are cleared.
// Place bets are off during a come-out roll. Payouts round down to the dollar, as in a casino.

const START_BANKROLL = 1000;
const PLACE_ODDS = { 4: [9, 5], 5: [7, 5], 6: [7, 6], 8: [7, 6], 9: [7, 5], 10: [9, 5] };
const FIELD_ODDS = { 2: 2, 3: 1, 4: 1, 9: 1, 10: 1, 11: 1, 12: 3 };

function newGame() {
    const bets = { pass: 0, dontPass: 0, field: 0 };
    for (const n in PLACE_ODDS) bets['place' + n] = 0;
    // chips lists what was put on each bet, in order, so the last chip can be taken back.
    const chips = Object.fromEntries(Object.keys(bets).map(bet => [bet, []]));
    return { bankroll: START_BANKROLL, point: null, bets, chips };
}

const totalBets = game => Object.values(game.bets).reduce((a, b) => a + b, 0);

// Both return a reason when the bet is refused, or null when it is accepted.
function addBet(game, bet, amount) {
    if (game.point && (bet === 'pass' || bet === 'dontPass')) return 'Line bets open on the next come-out roll.';
    if (amount > game.bankroll) return `Not enough left for a $${amount} chip.`;
    game.bankroll -= amount;
    game.bets[bet] += amount;
    game.chips[bet].push(amount);
    return null;
}
function removeChip(game, bet) {
    if (game.point && bet === 'pass' && game.bets.pass) return 'A Pass bet stays until the point is decided.';
    const chip = game.chips[bet].pop() ?? 0;
    game.bankroll += chip;
    game.bets[bet] -= chip;
    return null;
}

// Settle every bet for one roll. Returns { total, call, won, lost }.
function settleRoll(game, total) {
    const { bets, chips, point } = game;
    let won = 0, lost = 0, call;
    const win = (bet, pays = 1, per = 1) => {
        const profit = Math.floor(bets[bet] * pays / per);
        won += profit;
        game.bankroll += profit;
    };
    const lose = bet => { lost += bets[bet]; bets[bet] = 0; chips[bet] = []; };

    if (FIELD_ODDS[total]) win('field', FIELD_ODDS[total]);
    else lose('field');

    if (point === null) {
        if (total === 7 || total === 11) {
            call = `${total}, Pass wins.`;
            win('pass');
            lose('dontPass');
        } else if (total === 2 || total === 3 || total === 12) {
            call = total === 12 ? "12, craps. Don't Pass ties." : `${total}, craps. Don't Pass wins.`;
            lose('pass');
            if (total !== 12) win('dontPass');
        } else {
            call = `The point is ${total}.`;
            game.point = total;
        }
    } else {
        if (total === 7) for (const n in PLACE_ODDS) lose('place' + n);
        else if (PLACE_ODDS[total]) win('place' + total, ...PLACE_ODDS[total]);

        if (total === point) {
            call = `${total}, point made. Pass wins.`;
            win('pass');
            lose('dontPass');
            game.point = null;
        } else if (total === 7) {
            call = "Seven out. Don't Pass wins.";
            lose('pass');
            win('dontPass');
            game.point = null;
        } else call = `${total}. The point is still ${point}.`;
    }
    return { total, call, won, lost };
}
