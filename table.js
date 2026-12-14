// Connects the felt and rails to the rules in craps.js and the dice in render.js.
if (gl) {
    const $ = id => document.getElementById(id);
    const betButtons = [...document.querySelectorAll('.bet')];
    const throwButton = $('throw'), puck = $('puck');
    const names = { pass: 'Pass Line', dontPass: "Don't Pass", field: 'Field' };
    const money = n => '$' + n.toLocaleString('en-US');
    let game = newGame(), rolling = false;

    const say = text => { $('message').textContent = text; };
    const broke = () => game.bankroll === 0 && totalBets(game) === 0;

    function update() {
        $('bankroll').textContent = money(game.bankroll);
        $('staked').textContent = money(totalBets(game));
        for (const button of betButtons) {
            const bet = button.dataset.bet, amount = game.bets[bet];
            const place = bet.startsWith('place'), off = place && !game.point;
            const name = names[bet] || 'Place ' + bet.slice(5);
            button.querySelector('.chip')?.remove();
            if (amount) {
                const chip = document.createElement('span');
                chip.className = `chip c${[100, 25, 5, 1].find(v => amount >= v)}${off ? ' off' : ''}`;
                chip.textContent = amount;
                button.append(chip);
            }
            button.setAttribute('aria-label', name + (amount ? `, ${money(amount)} bet${off ? ', off until a point is set' : ''}` : ', no bet'));
            button.setAttribute('aria-disabled', rolling || (!!game.point && !place && bet !== 'field'));
        }
        puck.textContent = game.point ? 'ON' : 'OFF';
        document.querySelector(`[data-bet="${game.point ? 'place' + game.point : 'dontPass'}"]`).append(puck);
        throwButton.textContent = broke() ? 'New game' : 'Throw';
        throwButton.setAttribute('aria-disabled', rolling);
    }

    $('felt').addEventListener('click', event => {
        const button = event.target.closest('.bet');
        if (!button || rolling) return;
        sound.unlock();             // audio takes a moment to start, so do it before the first throw
        const chip = Number(document.querySelector('[name="chip"]:checked').value);
        const bet = button.dataset.bet;
        const refused = chip ? addBet(game, bet, chip) : removeChip(game, bet);
        if (refused) say(refused);
        update();
    });
    // Right-click takes back the last chip without switching away from the chip in use.
    $('felt').addEventListener('contextmenu', event => {
        const button = event.target.closest('.bet');
        if (!button) return;
        event.preventDefault();
        if (rolling) return;
        const refused = removeChip(game, button.dataset.bet);
        if (refused) say(refused);
        update();
    });
    document.querySelector('[name="chip"][value="0"]').addEventListener('change', () =>
        say('Click a bet to take back its last chip. Right-click works any time.'));

    throwButton.addEventListener('click', () => {
        if (rolling) return;
        if (broke()) {
            game = newGame();
            say('New game. Place your bets.');
            return update();
        }
        rolling = true;
        sound.unlock();
        say('No more bets.');
        update();
        roll(([a, b]) => {
            rolling = false;
            const { call, won, lost } = settleRoll(game, a + b);
            const result = [won && `Won ${money(won)}.`, lost && `Lost ${money(lost)}.`].filter(Boolean).join(' ');
            say(`${a} + ${b}: ${call} ${result}${broke() ? ' You are out of chips.' : ''}`);
            update();
        });
    });

    $('mute').addEventListener('click', ({ currentTarget: button }) => {
        const muted = button.getAttribute('aria-pressed') !== 'true';
        button.setAttribute('aria-pressed', muted);
        button.textContent = muted ? '🔇' : '🔊';
        sound.setMuted(muted);
    });

    say('Come-out roll. Place your bets.');
    update();
}
