# Games Scorer

A very simple score sheet for card games in Home Assistant.

- Name the game (optional): pick a name used before or type a new one on the
  New game screen, or tap the title on the sheet to rename it.
- Pick who's playing: tap players from past games, or add a new one by
  name or letter. **Shuffle** randomises the turn order, on the New game
  screen or on the sheet until the first score. Each player keeps their colour.
- Add scores one at a time as each player takes their turn, like a Scrabble
  score sheet: each line shows the running total on the left and the next
  score on the right. Players can have different numbers of scores.
- Tap out of a box to save the score, or press the keyboard's arrow (or the
  small arrow on the box) to save it and move to the next player.
- Tap any score to change or delete it; the totals below it update.
- Tap a player's letter to rename or remove them, or **+ Player** to add one.
- The controls stay at the bottom of the screen, and players drop onto a
  second row when there isn't room for them side by side.
- **End game** asks you to confirm and whether the highest or lowest score
  wins, then names the winner (ties share it). **Undo end** reopens the game.
- Games are saved automatically. **New game** keeps the old game under
  **Past games**, and **Load** there brings a past game back (the game you
  were on is saved first). Each past game shows its name, scores, winner,
  date and number of rounds (the most scores any one player has).

Scores are whole numbers and can be negative (type the minus on the
keyboard). Everything is stored in Home Assistant, so it
survives restarts and every phone or tablet sees the same game.

## Install

1. In HACS, add this repository as a custom repository (category: Integration).
2. Download **Games Scorer** and restart Home Assistant.
3. Go to **Settings > Devices & services > Add integration** and add **Games Scorer**.

## Use it

- **Sidebar:** a **Scores** page is added to the sidebar. You can turn it off in
  the integration's **Configure** options.
- **Dashboard card:** add the **Games Scorer** card from the card picker, or:

  ```yaml
  type: custom:games-scorer-card
  title: Scores   # optional
  ```

  The card's script is loaded by the integration, so there is no dashboard
  resource to add.

On a phone, the Back button closes any open dialog.

## Development

```sh
pip install -r requirements_test.txt
pytest
```
