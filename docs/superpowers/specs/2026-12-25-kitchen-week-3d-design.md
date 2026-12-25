# Kitchen Week (3D) — design

Date: 2026-12-25 · Replaces "Rescue the Food" on `/play/<school>`.

## What it is
Students run their school kitchen for one week, in 3D. Low-poly foods are shaped in code
(three.js, already a dependency; no downloads) on a kitchen counter, next to an oven, a green
compost bin and a grey bin with the bin camera.

- **Monday and Wednesday:** half of this week's order arrives each time (bananas, bread, apples,
  milk, carrots, tomatoes), so the exact order lasts the week. Bananas and bread are over-ordered,
  like a real kitchen ordering out of habit; tomatoes are under-ordered.
- **After Thursday's lunch:** whatever is still on the counter is wasted (added after review).
- **Monday–Thursday:** lunch eats each food's daily amount, oldest first. What's left stays on the
  counter and ages: fresh → getting old → spoiled, shown by colour (bananas brown, bread dry).
  Children drag a pile to the **oven** (cook it: banana bread, croutons, crumble, soup, pancakes),
  the **compost** or the **bin**, or leave it for tomorrow. A pile left spoiled overnight goes in
  the bin by itself.
- **Friday:** the clipboard opens with next week's order. Children set each food with + and −,
  then see what Kitchen Zero orders: the exact amount the children ate (daily amount × 4).
- **Results:** food saved (€), food wasted (€), order accuracy, three home tips.

## Rules
- Cooking old food saves it. Composting is right only for spoiled food. The bin always wastes it.
- Same privacy as before: nothing saved or sent; best result in `localStorage` only.
- Every pile can also be handled with buttons in a list beside the 3D view (keyboard, screen
  readers, low-end devices). Reduced motion: no camera animation.
- The school's monthly numbers stay above the game. Facts and tips come from `kidsFacts.ts`.

## Approaches
A (picked): 3D, foods shaped in code. B: downloaded model pack (heavier, needs a download).
C: flat kitchen with the existing pictures (not 3D).
