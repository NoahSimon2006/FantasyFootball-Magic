"""Turn a trade evaluation into a list of visible reasons ("drivers").

Every adjustment the model makes is listed here with its number, so nothing happens
silently inside a total. The UI and the AI advisor both consume this same list.
"""

from typing import Literal

from app.schemas.players import PlayerRef
from app.schemas.trades import DriverOut
from app.valuation.trade import EVEN_THRESHOLD, SideValue, TradeEvaluation

# Below this many points a depth adjustment is rounding noise, not worth a chip.
MIN_DEPTH_DISCOUNT = 0.005
# A lineup change smaller than this would display as "0.0 pts/week", so it reads "unchanged".
MIN_LINEUP_CHANGE = 0.05


def build_drivers(evaluation: TradeEvaluation) -> list[DriverOut]:
    drivers: list[DriverOut] = []

    match evaluation.verdict:
        case "even" if evaluation.side_a.adjusted_total == evaluation.side_b.adjusted_total == 0:
            # "Too close to call" would read as two well-matched sides.
            drivers.append(
                DriverOut(
                    kind="value_gap",
                    side=None,
                    amount=0.0,
                    label=(
                        "Nothing to compare: neither side has any projected value over a free agent"
                    ),
                )
            )
        case "even":
            drivers.append(
                DriverOut(
                    kind="value_gap",
                    side=None,
                    amount=round(evaluation.margin, 2),
                    label=(
                        f"Too close to call: the gap is {evaluation.margin_share:.1%} of the "
                        f"larger side, under the {EVEN_THRESHOLD:.0%} threshold"
                    ),
                )
            )
        case "a" | "b" as winner:
            drivers.append(
                DriverOut(
                    kind="value_gap",
                    side=winner,
                    amount=round(evaluation.margin, 2),
                    label=(
                        f"Team {winner.upper()} gets {evaluation.margin:.1f} more value "
                        f"points ({evaluation.margin_share:.0%} of the larger side)"
                    ),
                )
            )

    sides: tuple[tuple[Literal["a", "b"], SideValue], ...] = (
        ("a", evaluation.side_a),
        ("b", evaluation.side_b),
    )
    for key, side in sides:
        discount = side.raw_total - side.adjusted_total
        if len(side.player_ids) > 1 and discount > MIN_DEPTH_DISCOUNT:
            drivers.append(
                DriverOut(
                    kind="depth_adjustment",
                    side=key,
                    amount=round(discount, 2),
                    label=(
                        f"The {len(side.player_ids)} players Team {key.upper()} gets are "
                        f"discounted by {discount:.1f} points because extra players compete for "
                        f"starting spots"
                    ),
                )
            )
    return drivers


# In-league trades are told from one team's seat: side "a" is the team asking ("you"), side
# "b" its trade partner ("they"). The market drivers above say "Team A/B": naming the
# managers would cost the trade endpoint a third Sleeper request, and the league page already
# knows them, so it writes those sentences with usernames itself (trade-result.tsx).


def lineup_change_driver(side: Literal["a", "b"], change: float) -> DriverOut:
    """'Your lineup gains 3.1 pts/week'. `amount` is the change in lineup points per week,
    after any player the trade forces the team to cut."""
    owner = "Your" if side == "a" else "Their"
    if abs(change) < MIN_LINEUP_CHANGE:
        label = f"{owner} lineup is unchanged"
    else:
        verb = "gains" if change > 0 else "loses"
        label = f"{owner} lineup {verb} {abs(change):.1f} pts/week"
    return DriverOut(kind="lineup_change", side=side, amount=round(change, 2), label=label)


def roster_drop_driver(side: Literal["a", "b"], player: PlayerRef, value: float) -> DriverOut:
    """'You'd drop X to make room': a cut the roster limit forces, never made silently.
    `amount` is the market value of the player cut."""
    who = "You'd" if side == "a" else "They'd"
    return DriverOut(
        kind="roster_drop",
        side=side,
        amount=round(value, 2),
        label=f"{who} drop {player.name} to make room",
    )
