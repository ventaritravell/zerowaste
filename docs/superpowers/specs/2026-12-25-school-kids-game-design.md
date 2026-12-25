# School kids' game — design

Date: 2026-12-25 · Built for unihacks (Waste and Recycling)

## Why

Kitchen Zero's main users are school kitchens. The children eating there never see what their
school throws away. A page made for them shows their own school's numbers each month and, through a
short game, teaches how much of everyday foods gets thrown away and how to waste less at home.
It puts the children, not the kitchen, at the centre of the project.

## What it is

- **One page per kitchen:** `/play/<slug>`, e.g. `/play/sunflower-primary`. Anyone with the link
  can open it (no secret code, no sign-in); it is written for the school's own students.
- **A "Kids' game" page for the kitchen** at `/kids`, reached from a new icon in the top bar next to
  the badge: it shows the link, a QR code to print, a Share button and a preview button.
- **The school's numbers, top of the page:** "<School name>", a big line such as
  "We cut 11 kg of food waste in November", and one bar per month (last 4 months; the current
  month marked "so far"). Food thrown away = bin throws in kg, without trim (peels, cores, pits),
  exactly as the rest of the app counts it.
- **The game, "Rescue the Food":** foods (pear, carrot, croissant, bread, banana, apple, milk,
  rice, potato, tomato, lettuce, cheese) arrive one by one and slowly go off: fresh → getting
  old → spoiled. The child taps (or drags) each food to **Eat**, **Cook**, **Freeze** or
  **Compost**. Eat it while fresh; rescue it by cooking or freezing when it's getting old; only
  spoiled food goes to compost. Food left too long ends up "in the bin" and counts against you.
  A round lasts 2 minutes.
- **After each food:** a short fact card with a number from a named source (e.g. how much bread
  households throw away) and one tip for home. Every number links to its source.
- **End of round:** score, foods rescued, foods binned, and the 3 tips seen most. Best score is
  kept on the child's own device only.
- **Demo school:** "Sunflower Primary" is seeded next to the smoothie bar (reset each morning
  with it), with about 4 months of improving bin logs, so judges can open a working game.

## Rules

- **No data about children.** No sign-in, names, emails, cookies, analytics or shared
  leaderboard. Nothing the child does is sent to the server. (unihacks rule.)
- **Numbers on the page are worked out from the bin logs** each time it loads; nobody types them.
- **Every food fact has a source** that was read when the fact was written; a fact without a
  checked number is written as a tip without a number.
- Copy says "orders the exact amount", never "orders less". The earlier hackathon is never named.
- Works on a phone first; tap works as well as drag; keyboard works; reduced motion respected.

## Non-goals

- No accounts for teachers or classes, no class codes, no secret links.
- No school-chosen toggles for which numbers show (YAGNI; the page shows the monthly kg only, not
  money or waste rates).
- No change to the existing restaurant flow or the public badge.

## Approaches

1. **Rescue the Food (picked).** A sorting game against the clock. Teaches the home habits
   directly; fun for ages ~7–14; all logic is a small pure reducer that is easy to test.
2. Quiz rounds. Quicker to build, but feels like homework rather than a game.
3. Run the school kitchen (order food, see the bin). Closest to the app, but too hard for
   younger children.

## Left to the builder

Visual style inside the app's existing look (Tailwind tokens, `FoodIcon` pictures; the croissant
uses the emoji fallback since there is no picture for it), exact timings and points (start from
the plan's values, tune by playing), fact wording.
