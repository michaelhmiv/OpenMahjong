# American Mahjong on the Practice Card

Solo play uses the 40 original hands in the Open Mahjong Practice Card, version 1. The learning views and engine share the same source in `packages/engine/src/american/practice-card.json`. The [generation record](../../packages/web/src/education/practice-card-generation.md) documents the card's origin.

## Deal and Charleston

Four players start at zero points. Play is an open-ended session: hands are dealt in rotation, East passes to the next seat after every hand, points accumulate across hands, and the session ends when the player ends it. East starts with 14 tiles and the other seats start with 13. Each hand uses a seeded shuffle of 136 plain standard tiles, eight flowers, and eight jokers. Flowers remain in players' hands and are interchangeable for matching.

- First Charleston goes right, across, then left. The reverse round goes left, across, then right and requires four votes to continue.
- Each pass is committed before any receives are shown. First Left and Last Right accept zero to three rack tiles. The other slots forward concealed incoming tiles. A slot with four blind forwards makes no exchange.
- A courtesy offer goes across and exchanges the smaller of the two offers. Each order of selection is preserved so a player who offers more tiles knows which of their selected tiles the other seat will receive.
- Jokers cannot be passed. East starts the discard phase after the courtesy pass.

## Turn and hand resolution

- Mahjong beats an ordinary exposure claim. Ties go to the first eligible claimant in turn order from the discarder.
- A discard can complete a pung, kong, or quint exposure. A single or pair can take a discard only to finish the entire hand. Discarded jokers immediately leave play.
- An exposure must bind a distinct group on an exposed card line. A misexposure with no compatible line makes the hand dead. Dead seats stop drawing and claiming. Their exposures stay visible and their jokers are frozen.
- A player can exchange a matching natural for a joker from their own or another living player's exposure during their turn before discarding. The exposure keeps its group size and face.
- A concealed line requires an unexposed rack, including when a final discard completes it. Jokers fill positions in groups of three or more. Singles and pairs require natural tiles.
- The final discard opens a claim window before the wall game is declared. A wall game makes no payments. East rotates after each hand.

## Points and records

When more than one printed line fits, the winner chooses the scored line. Its printed value doubles for a jokerless hand outside Singles & Pairs. On a discard win the discarder pays double and the other two opponents pay single. On a self-pick all three opponents pay double. Concealed values are built into the printed ladder. Tied totals share a place.

Schema-four records store the seed, ordered choices, and the rules, card, engine, and CPU versions. History reconstructs standings, the matched lines, and payments from those choices. This is the solo profile. Online play and decision review are tracked separately.
