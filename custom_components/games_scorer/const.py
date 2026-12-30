"""Constants for Games Scorer."""

DOMAIN = "games_scorer"

CONF_SHOW_PANEL = "show_panel"
DEFAULT_SHOW_PANEL = True

PANEL_URL_PATH = "games-scorer"
PANEL_TITLE = "Scores"
PANEL_ICON = "mdi:cards-playing"
PANEL_ELEMENT = "games-scorer-panel"

STATIC_URL = "/games_scorer_static"
CARD_FILE = "games-scorer-card.js"

STORAGE_KEY = DOMAIN
STORAGE_VERSION = 1

MAX_NAME_LENGTH = 12
MAX_GAME_NAME_LENGTH = 30
MAX_PLAYERS = 12
MAX_SCORES = 500
MAX_PAST_GAMES = 50
MAX_SCORE = 1_000_000
