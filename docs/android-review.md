# What to bring forward from Android

This static review covers the [2023 source at 816264d](https://github.com/Bsovann/flush-poker-android/tree/816264dd7397fa21a85d3d0860c3eb06bcc98922) and the [migration plan's source map](migration-plan.md#1-preserve-the-2023-project-and-extract-what-works). The Android app and its tests were neither run nor changed. No Java, layouts or binary assets were copied into the web build.

## Reviewed deals

[HandTest.java](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/test/java/com/example/flush_poker_android/HandTest.java#L41-L187) checks one player's category at a time. Each row below is a separate valid deal. In the card codes, T means ten and c, d, h, s mean clubs, diamonds, hearts and spades. The last column gives the expected best five for a future comparison test.

| Android test    | Hole  | Board          | Reviewed result                    |
| --------------- | ----- | -------------- | ---------------------------------- |
| Royal flush     | Ah Kh | Qh Jh Th 9h 8h | Ace-high straight flush            |
| Straight flush  | 9d 8d | 7d 6d 5d 4d 3c | Nine-high straight flush           |
| Four of a kind  | Ah Ad | Ac As Kh Kd Qh | Four aces, king kicker             |
| Full house      | Ah Ad | Ac Ks Kh Jd Qh | Aces full of kings                 |
| Flush           | Ah Kh | 4h 7h 8c Jh Qs | Hearts, A K J 7 4                  |
| Straight        | Ah Ks | Qc Jd Th 9h 8s | Ace-high straight                  |
| Three of a kind | Ah As | Ac Kd Qh Qs Qc | **Correct to aces full of queens** |
| Two pairs       | Ah As | Kc Kd Qh Js 7c | Aces and kings, queen kicker       |
| Pair            | Ah As | 9c Kd Jh Ts 8c | Aces, K J T kickers                |
| High card       | Ah Ks | 4c Jd Th 9s 8c | A K J T 9                          |

The mislabeled deal has two sets of trips. For a true three-of-a-kind test, replace Qs and Qc with 8s and 4c. The best hand becomes three aces with king and queen kickers.

## Regression decisions

- [Hand.compareHands](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/Hand.java#L32-L59) gives stronger categories lower numbers. [Practice winner selection](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/PracticeModeGameController.java#L344-L359) takes the largest number and keeps one winner. The [showdown fixtures](../tests/fixtures/showdowns.json) from the migration plan catch that inversion, a missing kicker comparison and a tie on the board. Assert winners and awards for each pot.
- [DeckTest.java](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/test/java/com/example/flush_poker_android/DeckTest.java) checks counts and a non-null deal. Retain shuffle, deal, draw and reset scenarios. Verify all 52 distinct cards survive a shuffle, an injected order yields the expected first card, drawing five leaves 47 disjoint cards and reset restores the full deck.
- The [practice controller](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/PracticeModeGameController.java#L21-L61) depends on Android threads and UI. Its [test setup](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/test/java/com/example/flush_poker_android/TexasHoldEmGamePracticeModeTest.java#L15-L23) starts an uninitialized game. Supply the initial state and deck explicitly. Future [practice bots](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Client/PracticeActivity.java#L110-L124) should receive the same filtered view as human seats.
- The [client](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/ClientPlayer.java#L44-L45) uses 9898, the [listener](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/GameController.java#L58-L89) uses 9999, and the [message](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/Utility/PlayerActionMessage.java) supplies a name. Retire peer networking. Resolve seats from server sessions. The [betting](../tests/fixtures/betting.json) and [pot](../tests/fixtures/pots.json) cases are new web examples based on the plan, covering turn order, retries and unequal contributions.

## Asset inventory

**Reuse rights are unverified for every group.** The paths below identify where resources were found. The [Android README](https://github.com/Bsovann/flush-poker-android/blob/816264d/README.md) gives no asset credits and the pinned tree has no standalone license file.

| Android resource                                                                                   | Origin evidence                                                                                                     |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| [Card PNGs](https://github.com/Bsovann/flush-poker-android/tree/816264d/app/src/main/res/drawable) | 52 faces, two backs and two jokers. Original artist and distributor unknown.                                        |
| Other drawable resources                                                                           | Logo, chip, Android image, chat and reaction icons, table and control XML. Authorship unknown.                      |
| [Launcher icons](https://github.com/Bsovann/flush-poker-android/tree/816264d/app/src/main/res)     | `mipmap-*` WebP and XML variants. Original artwork source unknown.                                                  |
| [Fonts](https://github.com/Bsovann/flush-poker-android/tree/816264d/app/src/main/res/font)         | Bundled `belgrano.ttf` of unknown provenance. XML requests Montserrat and Paytone One through Google Play services. |

Exclude these files from the web app. Before considering any reuse, record the original source, creator, license or permission, allowed web redistribution and required attribution for each item. Otherwise use original work or system fonts.
