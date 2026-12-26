# Phone sketches

These sketches describe future screens in portrait orientation. Phase 0 ships only the welcome page.

## Waiting room · host view

```text
┌────────────────────────────────┐
│ Friday table           [Leave] │
│ Private · 2 of 6 seats taken   │
│ 2,000 chips · Blinds 10/20     │
│                                │
│ Display name                   │
│ [ Sam                   ]      │
│ [Save name]                    │
│                                │
│ 1  Sam (you)    Host · Ready   │
│ 2  Lee                 Ready   │
│ 3–6                    Open    │
│                                │
│ [Copy invite link]             │
│ [Start hand with 2 players]    │
└────────────────────────────────┘
```

Only the host sees invite and start controls. Explain why Start is disabled when fewer than two players are ready. Guests see their seat and “Waiting for host” or “Joining next hand”. Announce a copied link or a seat change in a status region.

## Table · heads-up before the flop

```text
┌────────────────────────────────┐
│ Hand 1 · Preflop     [History] │
│ Lee · Big blind                │
│ 1,980 left · 20 in             │
│                                │
│           Pot 30               │
│       –   –   –   –   –        │
│                                │
│ You · Button · Small blind     │
│ A♦  K♣   1,990 left · 10 in    │
│────────────────────────────────│
│ YOUR TURN · 10 to call         │
│ [Fold]              [Call 10]  │
│ Raise to (40–2,000 total)      │
│ [ 60      ]     [Raise to 60]  │
└────────────────────────────────┘
```

- Keep the acting player's name and turn status in view. Announce each change once in a polite live region. When waiting, show “Lee's turn” and disable betting. During reconnect show a text status and wait for a fresh view before enabling actions.
- Render only the server's legal options. Show **Check** when the call costs zero. Label the whole-chip input, describe the limits and announce validation errors. Editing the amount never places a bet. The button names the final street total, including chips already posted.
- Use native buttons with at least 44 × 44 CSS pixel targets, space Fold away from Call and provide visible keyboard focus in reading order. Spell out cards for screen readers, such as “ace of diamonds”. Never rely on color alone for suits or turns.
- Let seats wrap into a compact list for larger tables. Keep controls clear of the phone's safe area and avoid covering focused inputs when the keyboard opens. Allow scrolling as text grows.
