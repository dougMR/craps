// Run with: node --test
// House edges are computed exactly, by weighting every roll by its odds, and compared to known values.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

// craps.js is a plain browser script, so evaluate it and hand back the functions under test.
const source = fs.readFileSync(path.join(__dirname, 'craps.js'), 'utf8');
const { newGame, totalBets, addBet, removeChip, settleRoll } =
    new Function(source + '; return { newGame, totalBets, addBet, removeChip, settleRoll };')();

const TOTALS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const ways = total => 6 - Math.abs(7 - total);          // out of 36
const worth = game => game.bankroll + totalBets(game);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

// A game with one bet down, optionally with a point already set.
function gameWith(bet, amount, point = null) {
    const game = newGame();
    game.point = point;
    assert.strictEqual(addBet(game, bet, amount), null);
    return game;
}
// Change in worth from one roll.
function profit(game, total) {
    const before = worth(game);
    settleRoll(game, total);
    return worth(game) - before;
}

// Expected profit per dollar on a line bet, played until it is decided.
function lineEdge(bet) {
    let expected = 0;
    for (const first of TOTALS) {
        const game = gameWith(bet, 100);
        expected += ways(first) / 36 * profit(game, first);
        const point = game.point;
        if (point === null) continue;

        const deciding = ways(point) + ways(7);
        for (const total of TOTALS) {
            const next = structuredClone(game), change = profit(next, total);
            if (total === point || total === 7) {
                assert.strictEqual(next.point, null);
                expected += ways(first) / 36 * ways(total) / deciding * change;
            } else {
                assert.strictEqual(next.point, point);
                assert.strictEqual(change, 0);
            }
        }
    }
    return expected / 100;
}

test('Pass house edge is 7/495', () => near(lineEdge('pass'), -7 / 495));
test("Don't Pass house edge is 3/220", () => near(lineEdge('dontPass'), -3 / 220));

test('Field house edge is 1/36', () => {
    near(TOTALS.reduce((sum, t) => sum + ways(t) / 36 * profit(gameWith('field', 100), t), 0) / 100, -1 / 36);
});

for (const [number, edge] of [[4, 1 / 15], [5, 1 / 25], [6, 1 / 66], [8, 1 / 66], [9, 1 / 25], [10, 1 / 15]]) {
    test(`Place ${number} house edge is 1/${Math.round(1 / edge)}`, () => {
        const point = number === 4 ? 5 : 4;             // any point other than the number itself
        const result = total => profit(gameWith('place' + number, 30, point), total);
        const expected = ways(number) * result(number) + ways(7) * result(7);
        near(expected / (ways(number) + ways(7)) / 30, -edge);
    });
}

test('Place bets are off on the come-out roll', () => {
    for (const number of [4, 5, 6, 8, 9, 10]) for (const total of TOTALS) {
        const game = gameWith('place' + number, 30);
        assert.strictEqual(profit(game, total), 0);
        assert.strictEqual(game.bets['place' + number], 30);
    }
});

test('payouts round down to the dollar', () => {
    assert.strictEqual(profit(gameWith('place6', 5, 4), 6), 5);    // 7 to 6 on $5 is $5.83
});

test('line bets lock while a point is on', () => {
    const game = gameWith('pass', 5);
    settleRoll(game, 6);
    assert.ok(addBet(game, 'pass', 5));
    assert.ok(addBet(game, 'dontPass', 5));
    assert.ok(removeChip(game, 'pass'));
    assert.strictEqual(game.bets.pass, 5);
    assert.strictEqual(game.bets.dontPass, 0);
});

test('chips come back one at a time, last one first', () => {
    const game = newGame(), start = game.bankroll;
    for (const chip of [25, 5, 5]) addBet(game, 'field', chip);
    for (const left of [30, 25, 0, 0]) {
        assert.strictEqual(removeChip(game, 'field'), null);
        assert.strictEqual(game.bets.field, left);
        assert.strictEqual(game.bankroll, start - left);
    }
});

test('chips from a lost bet cannot be taken back', () => {
    const game = gameWith('field', 5);
    settleRoll(game, 7);
    const after = game.bankroll;
    removeChip(game, 'field');
    assert.strictEqual(game.bankroll, after);
    assert.strictEqual(game.bets.field, 0);
});

test('bets cannot exceed the bankroll, and removed chips are refunded', () => {
    const game = newGame(), start = game.bankroll;
    assert.ok(addBet(game, 'field', start + 1));
    assert.strictEqual(game.bankroll, start);
    addBet(game, 'field', 5);
    assert.strictEqual(removeChip(game, 'field'), null);
    assert.strictEqual(game.bankroll, start);
});
