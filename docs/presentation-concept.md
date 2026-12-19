# Presentation concept (rule 21)

Status: default in use, **pending the owner's yes** (to be shown with the art audition).

## 1. One-line concept
**"Carrier launch deck."** The player is the Commander standing at the launch-control board of a Carrier: cards sit on catapult rails, lanes are painted deck lines running out to the horizon, and everything is called out the way a launch officer would call it.

## 2. Must not look like
| Name | Why it is a risk | What we do differently |
|---|---|---|
| project-x ("precinct dispatch") | Same author, same stack, same donor config | No terminal greens, no dispatch ticker, no isometric grid chrome |
| Project W (tabletop board) | Last sibling game | No wood, felt or tabletop framing; no miniature bases shown in the UI |
| The arcade game that inspired the genre | Same genre | Our own layout: hand on angled catapult rails at the bottom, Carrier status as deck lamps, no scan-in framing, no holographic blue grid, none of its card frame shapes, gauges or fonts |
| Generic sci-fi HUD | Default for anything with machines | Painted steel and stencils instead of glowing glass panels |

## 3. Tokens
| Surface | Decision |
|---|---|
| Palette (named roles) | `deck` #1c2430 (painted steel navy-grey), `deck-2` #2b3644, `stencil` #e9e4d4 (off-white paint), `signal` #f2b81c (launch yellow), `go` #3ecf7a, `abort` #e5483b, `haze` #7f8ea3. Faction colours appear only on cards and units. |
| Typefaces | Display: a stencil face (Saira Stencil One). Body: Barlow Condensed. Numerals: Barlow Condensed tabular. Bundled locally, no CDN. |
| Frame shapes | Chamfered steel plates with one clipped corner, painted hazard chevrons on edges that can be acted on, rivet rows; no rounded glass. |
| Title screen and menu | The Carrier's bow seen from the deck at dawn, title stencilled on the deck, menu items as launch-board switches. |
| HUD | Bottom: the hand as cards on angled catapult rails with Supply as a fuel gauge. Top: both Carriers' hull as rows of deck lamps, match clock as a launch countdown. Lanes labelled by painted numbers. |
| Event feed | Short launch-officer callouts ("Rail two away", "Bastion one breached") in stencil caps, right edge. |
| Unit cards | Portrait plate over a data plate: riveted frame, faction colour bar, role chevron, cost stamped in a fuel-drop. Rarity shown by the plate metal (painted steel, brushed steel, brass, gold leaf). |
| Prompts and modals | Clipboard-style launch orders with a stamped confirm. |
| Icons | Deck-crew hand-signal pictograms and stencil glyphs. |
| Transitions and stingers | Catapult shuttle wipe; blast-deflector raise for cut-ins. |
| Music and voice | Orchestral rock with snare-driven launch cadences; a calm female launch officer as announcer; Operators voiced in English. |
| End screen | After-action report on a clipboard, with the reward card delivered up the ammunition lift. |

## 4. Kept from the template (structure only)
Save and Continue flow, settings layout, loading gate, `base.css`.

## 5. Checks before the first playable ships
- [ ] Title, deck-builder and mid-match screenshots beside project-x's and Project W's; none could be mistaken for the other.
- [ ] Owner's yes recorded in `PLAN.md` with the date.

## Sources
Owner's answers of 2026-12-18; KB rules 16 and 21.
