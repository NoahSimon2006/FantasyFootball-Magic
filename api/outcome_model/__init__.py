"""Trains the experimental trade-outcome model. Offline only: the API never imports this.

    uv run python -m outcome_model publish [--season S]   # predictions the API serves
    uv run python -m outcome_model evaluate               # score against real trades

Data: nflverse CSV files (CC-BY-4.0) and the trades in our own database. Sleeper's old
projections are not used, because Sleeper rewrites them after the games.
"""
