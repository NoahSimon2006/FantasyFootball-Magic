"""What a Sleeper league's settings mean for how far we can trust our numbers.

Our projections give three scoring variants (standard, half and full PPR) and cover QB, RB,
WR and TE only. A league can differ from that in ways we don't model; instead of silently
analyzing it as if it matched, we name each difference so the UI can say so. Pure functions
over the settings Sleeper returns.
"""

from collections.abc import Mapping, Sequence
from typing import Literal

LeagueKind = Literal["redraft", "keeper", "dynasty", "unknown"]

# Only the codes this module can detect from scoring settings and roster slots. The service
# layer adds the rest of the NoticeOut codes (KEEPER_LEAGUE, UNVALUED_PLAYERS, SEASON_COMPLETE).
NoticeCode = Literal[
    "TE_PREMIUM", "CUSTOM_SCORING", "K_DEF_NOT_VALUED", "IDP_NOT_VALUED", "BEST_BALL"
]

_STANDARD_PASS_TD = 4.0
_KICKER_DEFENSE_SLOTS = frozenset({"K", "DEF"})
_IDP_SLOTS = frozenset({"DL", "LB", "DB", "IDP_FLEX"})


def league_kind(settings_type: int | None) -> LeagueKind:
    """Sleeper's `settings.type`: 0 redraft, 1 keeper, 2 dynasty.

    Anything else, including a missing value, is "unknown" and treated as unsupported:
    we'd rather refuse a league than value it with the wrong time horizon.
    """
    kinds: dict[int, LeagueKind] = {0: "redraft", 1: "keeper", 2: "dynasty"}
    if settings_type is None:
        return "unknown"
    return kinds.get(settings_type, "unknown")


def scoring_notices(
    scoring_settings: Mapping[str, float],
    roster_positions: Sequence[str],
    best_ball: bool | int | None = False,
) -> list[NoticeCode]:
    """Differences between this league and what the value model assumes, in a fixed order.

    - TE_PREMIUM: `bonus_rec_te` > 0. Tight ends are worth more than we project.
    - CUSTOM_SCORING: passing TD not worth 4 (a missing key means Sleeper's default of 4), or
      any `bonus_*` setting above 0 other than the TE premium, which has its own notice (so a
      TE-premium league isn't told twice about the same setting). Our projections only vary
      reception points.
    - K_DEF_NOT_VALUED: a K or DEF starting slot exists; we project neither.
    - IDP_NOT_VALUED: a DL, LB, DB or IDP_FLEX slot exists; same reason.
    - BEST_BALL: Sleeper's `settings.best_ball` flag. Pass `settings.best_ball` straight in
      (1 means best ball, 0 or None means not); any truthy value counts. Lineups are set
      automatically there, which our optimizer matches, but the notice sets expectations.
    """
    notices: list[NoticeCode] = []
    if scoring_settings.get("bonus_rec_te", 0) > 0:
        notices.append("TE_PREMIUM")
    non_standard_pass_td = scoring_settings.get("pass_td", _STANDARD_PASS_TD) != _STANDARD_PASS_TD
    any_bonus = any(
        key.startswith("bonus_") and key != "bonus_rec_te" and value > 0
        for key, value in scoring_settings.items()
    )
    if non_standard_pass_td or any_bonus:
        notices.append("CUSTOM_SCORING")
    slots = set(roster_positions)
    if slots & _KICKER_DEFENSE_SLOTS:
        notices.append("K_DEF_NOT_VALUED")
    if slots & _IDP_SLOTS:
        notices.append("IDP_NOT_VALUED")
    if best_ball:
        notices.append("BEST_BALL")
    return notices
