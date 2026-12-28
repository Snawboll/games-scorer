# Games Scorer

A very simple score sheet for card games in Home Assistant.

- Type a letter (or short name) for each player across the top.
- Add a round of scores; each round is a row, totals sit at the bottom.
- Tap any score to change it, clear it or delete the round.
- Tap a player's letter to rename or remove them, or **+** to add one.
- **New game** keeps the old game under **Past games**.

Scores are whole numbers and can be negative (use the **±** button on a phone
keyboard without a minus key). Everything is stored in Home Assistant, so it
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
