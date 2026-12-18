# Demo video — 2:30 (limit is 3:00)

Setup before filming:
- Deployed site open in a browser, logged in to the kitchen screens, data freshly seeded (`npm run db:seed` against production).
- Laptop webcam (or USB webcam) pointing down at a bin or a box. Real food or printed photos of food: a couple of tomatoes, a bread end, lettuce leaves.
- Phone ready to scan the badge QR.
- Screen recorder at 1280×720 or 1920×1080; record the voice-over separately if that's easier.

| Time | Screen | Voice-over |
| --- | --- | --- |
| 0:00–0:12 | Dashboard, big red € counter | "This is how much food this restaurant has thrown away this week. Most kitchens have no idea what this number is — so they order the same again next week." |
| 0:12–0:25 | Waste-rate-by-week chart (18% → 12% → 8% → last 7 days) | "Zero-Waste Kitchen closes that loop: a camera over the bin, an order engine that cuts next week's supplier order, and a public badge that proves it." |
| 0:25–0:55 | Bin camera page. Drop tomatoes in front of the webcam, press **Log throw** (or turn on auto-logging). Item prints onto the ticket, counter jumps. | "Every throw goes past the camera. The vision model names the item, estimates its weight, and we price it at the restaurant's wholesale cost. That's €2.40 of tomatoes." |
| 0:55–1:15 | Throw something ambiguous (bread end or mixed scraps); the confirm card appears; correct it with one tap. | "When the model isn't sure, the cook confirms in one tap. Every correction is saved next to the model's guess, so each kitchen builds its own training data." |
| 1:15–1:45 | Supplier orders → **Generate adjusted supplier order**. Scroll the table, highlight Lettuce and Bread rows; open the email; **Accept order**. | "At the end of the week, one click compares what was bought with what was binned. Lettuce was 12% wasted, so next week's lettuce order drops by 12%, rounded to the supplier's pack size. Here's the email, ready to send. Accept it, and it's booked for Monday." |
| 1:45–2:10 | Dashboard: "Not ordered" now shows kg. Then the public badge page; scan the QR with a phone, show it on the phone. | "That's food that's never grown, packed or shipped. And the restaurant gets this: a public badge for the window or the menu. It's computed straight from the bin log, so nobody can type in a nicer number." |
| 2:10–2:30 | Back to the badge's "How this is checked" section, then the repo README. | "It runs on a €30 webcam and a browser, costs a few euros a month in AI calls, and the whole loop is open source. Zero-Waste Kitchen: stop paying for food twice." |

Tips:
- Keep the cursor still while the ticket prints, so viewers see it.
- If the camera misreads during filming, use the confirm card. That's a feature, show it.
- Fallback if the webcam won't cooperate: **Use a photo instead** on the bin page, with photos of food taken beforehand.
