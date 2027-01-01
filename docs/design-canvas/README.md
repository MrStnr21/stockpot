# Design canvas

The design canvas is the source of truth for stockpot's interface: the kit and every screen at 390,
768 and 1440 px, in light and dark. The canvas itself lives in the owner's design tool; this folder
is its export, so that every board can be read, reviewed and implemented from the repository.

## Change the canvas first, then the code

When the code and a board disagree, the board wins. To change the design:

1. Change the canvas in the design tool.
2. Export it again into this folder (see [Exporting again](#exporting-again)).
3. Change the code to match, in a story that names the boards it implements.

Never fix the design here or in the code alone: the next export would undo it. Every UI story names
its boards in a **Boards** line, and its pull request is reviewed against them; the
[styling guideline](../guidelines/styling.md#start-from-the-design-canvas) has the rule for the code.

The weekly summary (DIG-7) is an exception: it was removed from the MVP in
[DIG-8](https://github.com/MrStnr21/stockpot/issues/205). Its frames and its settings row stay in
this export until the canvas is exported again. Do not implement them.

The engine step's text is an exception as well: the first-run boards still promise that Gemini's free
tier is enough to start and offer a free key. [BUG-18](https://github.com/MrStnr21/stockpot/issues/240)
corrected both in the app; keep the app's text.

The depth switch and **Deeper** are an exception too: since
[WEB-10](https://github.com/MrStnr21/stockpot/issues/204) only a word can go deeper, and since
[WEB-14](https://github.com/MrStnr21/stockpot/issues/258) no card has the switch. A card shows its levels on
one page, each further one under its title, so do not implement the switch on any board.

The opened card's actions are an exception as well. Since
[WEB-14](https://github.com/MrStnr21/stockpot/issues/258) its bar reads **Keep**, then **Got it** on the
right. **Deeper** for a word, **Share**, **Copy as Markdown** and **Delete** are under **More**. The cards on Today keep the boards' order.

The brand mark is an exception as well: the boards still draw the pot tile, which
[FEATURE-4](https://github.com/MrStnr21/stockpot/issues/226) replaced with a folded note in an inbox
tray. Its source is [`favicon.svg`](../../packages/app/public/icons/favicon.svg). The mark has colours
of its own and takes none from the kit.

Three changes were made in this export first: the palette
([WEB-13](https://github.com/MrStnr21/stockpot/issues/220)), the one sidebar with its top bar
([WEB-11](https://github.com/MrStnr21/stockpot/issues/218)) and settings in a dialog
([WEB-12](https://github.com/MrStnr21/stockpot/issues/219)). Copy `project/` back into the design tool
before the next export, or the export brings the old design back.

## What is here

| Path                     | What it is                                                                                                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`kit.css`](kit.css)     | Every kit token as CSS custom properties, for light (`:root`, `[data-scheme='light']`) and dark (`[data-scheme='dark']`). WEB-2 moved them into the [UI theme](../../packages/ui/src/theme.css).     |
| [`boards/`](boards/)     | One image per board and scheme, rendered from the canvas: what to look at when implementing or reviewing.                                                                                            |
| [`project/`](project/)   | The canvas's own files, as the design tool stores them: the index `canvas.json`, one `.dc.html` file per board, and the CSS the boards read (`tokens.css`, `kit.css` for primitives, `screens.css`). |
| [`README.md`](README.md) | This file: how the canvas is organised and the list of boards.                                                                                                                                       |

The `.dc.html` files render only inside the design tool, which supplies their runtime; read them for
exact values, and the images for the look. Fonts are named by family only, Inter for the interface
and Literata for what the owner reads. The boards load them from Google Fonts to draw; production
serves the fonts from the app, vendored unmodified in `packages/ui/src/fonts/` with their licences.

## How the canvas is organised

The canvas has five pages, one per design story. Each board is a sheet with a header (a kicker such
as "stockpot kit · 01", a title and a paragraph on what the board decides) above its content.

- **Kit** (DES-1): nine sheets, 1680 px wide, for the foundations (colour, type, spacing, categories)
  and the primitives (controls, card, lists, navigation, feedback). Most draw a light panel and a
  dark panel side by side.
- **Capture**, **Notes and cards**, **Settings and first run** and **Today** (DES-2 to DES-5): one
  screen board per width. A screen board stacks a light panel over a dark panel; each panel is a row
  of numbered frames at the device width, one per state (`01 · Suggestions`, `02 · Typing`, …), with
  a line under the number on what the frame shows. Long pages are drawn at full scroll length.
  Frames with the on-screen keyboard show the room it leaves.

The app shell around a screen is one 304 px sidebar at 1440 with a reading column of at most 680 px.
It holds the search, the filter, the navigation and the note history. Below 1024 px it is a drawer
behind the menu in a 56 px top bar, and on Notes at 390 it is the page itself. The screen boards add
`project/screens.css` (device frames, the shell and screen parts) on the kit tokens, with no new
tokens.

## Decisions

The owner approved each page on 2026-11-18 (kit) and 2026-11-19 (screens). The full decisions are
in the last comments of [DES-1](https://github.com/MrStnr21/stockpot/issues/8),
[DES-2](https://github.com/MrStnr21/stockpot/issues/9),
[DES-3](https://github.com/MrStnr21/stockpot/issues/10),
[DES-4](https://github.com/MrStnr21/stockpot/issues/11) and
[DES-5](https://github.com/MrStnr21/stockpot/issues/12); in short:

- **Palette** (WEB-13, approved on 2026-12-31): ivory grounds (OKLCH hue 80) and graphite ink
  (hue 240) in light, the reverse in dark. The accent that fills buttons is graphite in light
  (#1F282E) and ivory in dark (#ECE7DF); teal (#155857) and sea-glass (#98CBB6) mark links, focus
  and selection. Red (hue 27) is only for destructive actions and errors. Every text pair passes
  4.5:1 in both schemes; category icons at rest, focus rings and control outlines pass 3:1. OKLCH in
  `kit.css` is the source; the hex on the boards is its sRGB rendering.
- **Navigation** (WEB-11, approved on 2026-12-31): one sidebar instead of a navigation and a list. A
  row is one line, the category, the term and a mark for its state; a card that is ready and unread
  is bold. The note's second line shows only in search results.
- **Settings** (WEB-12, approved on 2026-12-31): a dialog of 960 × 720 px over the page it was opened
  from, with the sections in a list of its own; the whole screen on a phone. Closing returns to the
  same page.
- **Type:** Inter for the interface (title-l 28/34 down to micro 11/14), Literata for card titles,
  card text and reports (read-display 34/40 down to read-quote 15/22 italic). Both are variable and
  cover Latin and Cyrillic.
- **Spacing, radius, elevation, motion:** Tailwind's 4 px step; radius xs 6, sm 10, md 14, lg 20,
  xl 28 and full; shadows in light, borders and depth in dark; fast 120 ms, base 200 ms, slow
  320 ms, shimmer 1400 ms, with standard, enter and exit easings. Reduced motion keeps colour
  changes and drops scale, slide and shimmer. Focus is a 2 px teal ring with a 2 px gap.
- **Categories:** six colours, each with solid (icon), soft (ground) and ink (text) values in both
  schemes, and an icon from one stroke set (24 px grid, 1.75 stroke). The icon and the name always
  come with the colour, so no category depends on hue alone.

  | Category   | Hue | Light solid | Dark solid | Icon                    |
  | ---------- | --- | ----------- | ---------- | ----------------------- |
  | English    | 255 | #2D74CA     | #75AEF5    | speech bubble with an A |
  | AI         | 300 | #814EC6     | #B995F6    | sparkles                |
  | Technology | 195 | #008C8C     | #57C5C5    | code brackets           |
  | Concept    | 145 | #419547     | #77CB7B    | shapes                  |
  | Idea       | 65  | #C27405     | #F3B94C    | lightbulb               |
  | Other      | 265 | #6D7584     | #9DA5B5    | circle with three dots  |

- **State** is drawn with `data-state` and ARIA attributes (pressed, disabled, `aria-busy` for
  loading), as the styling guideline asks, and token names follow Tailwind 4 theme variables.
- **Notion export is cancelled**
  ([#208](https://github.com/MrStnr21/stockpot/issues/208)): the boards still draw its card action,
  list button and settings, but the app does not build them.

## Boards

Images are named `<page>-<board>-<width>-<scheme>.webp`. A screen board has one image per scheme,
cut to its light or dark panel; the first-run board for 768 and 1440 has one per width. Sheets that
draw light and dark side by side have one image of the whole board, named `light-dark`. Type and
Spacing are drawn on a light sheet only; their `dark` image is the same board rendered with the dark
tokens. Images are lossy WebP at 1x: 47 images, 6.7 MB.

| Page                   | Board (file)                                               | Shows                                                                                                                                                                                     | Width     | Schemes      | Designed in | Built in                                                                                                                                                                          | Images                                                                                                                                                                                                            |
| ---------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------ | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kit                    | Colour (`Main.dc.html`)                                    | Surfaces, ink, accent, danger, inverse and loading colours; the accent options                                                                                                            | 1680      | side by side | DES-1       | [WEB-1](https://github.com/MrStnr21/stockpot/issues/38), [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                  | [light and dark](boards/kit-colour-1680-light-dark.webp)                                                                                                                                                          |
| Kit                    | Type (`Type.dc.html`)                                      | The interface and reading type scales                                                                                                                                                     | 1680      | light, dark  | DES-1       | [WEB-1](https://github.com/MrStnr21/stockpot/issues/38), [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                  | [light](boards/kit-type-1680-light.webp), [dark](boards/kit-type-1680-dark.webp)                                                                                                                                  |
| Kit                    | Spacing, radius, elevation, motion (`Space.dc.html`)       | Spacing steps, radii, elevation, easings and durations, focus, the layout per width                                                                                                       | 1680      | light, dark  | DES-1       | [WEB-1](https://github.com/MrStnr21/stockpot/issues/38), [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                  | [light](boards/kit-space-1680-light.webp), [dark](boards/kit-space-1680-dark.webp)                                                                                                                                |
| Kit                    | Categories and icons (`Categories.dc.html`)                | The six category colours and icons; the icon set                                                                                                                                          | 1680      | side by side | DES-1       | [WEB-2](https://github.com/MrStnr21/stockpot/issues/39), [CAP-4](https://github.com/MrStnr21/stockpot/issues/31)                                                                  | [light and dark](boards/kit-categories-1680-light-dark.webp)                                                                                                                                                      |
| Kit                    | Controls (`Controls.dc.html`)                              | Button, Chip, CategoryChip, StatusBadge and Switch in every state                                                                                                                         | 1680      | side by side | DES-1       | [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                                                                           | [light and dark](boards/kit-controls-1680-light-dark.webp)                                                                                                                                                        |
| Kit                    | Card (`Card.dc.html`)                                      | A card in its format, and the compact card                                                                                                                                                | 1680      | side by side | DES-1       | [WEB-2](https://github.com/MrStnr21/stockpot/issues/39), [WEB-5](https://github.com/MrStnr21/stockpot/issues/42)                                                                  | [light and dark](boards/kit-card-1680-light-dark.webp)                                                                                                                                                            |
| Kit                    | Lists (`Lists.dc.html`)                                    | ListRow and SwipeActions                                                                                                                                                                  | 1680      | side by side | DES-1       | [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                                                                           | [light and dark](boards/kit-lists-1680-light-dark.webp)                                                                                                                                                           |
| Kit                    | Navigation (`Navigation.dc.html`)                          | Sheet, the top bar and SearchField                                                                                                                                                        | 1680      | side by side | DES-1       | [WEB-1](https://github.com/MrStnr21/stockpot/issues/38), [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                  | [light and dark](boards/kit-navigation-1680-light-dark.webp)                                                                                                                                                      |
| Kit                    | Feedback (`Feedback.dc.html`)                              | Toast, EmptyState and Skeleton                                                                                                                                                            | 1680      | side by side | DES-1       | [WEB-2](https://github.com/MrStnr21/stockpot/issues/39)                                                                                                                           | [light and dark](boards/kit-feedback-1680-light-dark.webp)                                                                                                                                                        |
| Capture                | Capture · 390 (`Capture390.dc.html`)                       | All twelve capture states: empty, typing, suggestions, already seen, already saved, sense choice, private, all categories, saving, couldn't save, saved, research now                     | 390       | light, dark  | DES-2       | [WEB-3](https://github.com/MrStnr21/stockpot/issues/40)                                                                                                                           | [light](boards/capture-sheet-390-light.webp), [dark](boards/capture-sheet-390-dark.webp)                                                                                                                          |
| Capture                | Capture · 768 (`Capture768.dc.html`)                       | The capture dialog: suggestions, already seen, sense choice, saved                                                                                                                        | 768       | light, dark  | DES-2       | [WEB-3](https://github.com/MrStnr21/stockpot/issues/40)                                                                                                                           | [light](boards/capture-sheet-768-light.webp), [dark](boards/capture-sheet-768-dark.webp)                                                                                                                          |
| Capture                | Capture · 1440 (`Capture1440.dc.html`)                     | The capture dialog: suggestions, already seen, sense choice, saved                                                                                                                        | 1440      | light, dark  | DES-2       | [WEB-3](https://github.com/MrStnr21/stockpot/issues/40)                                                                                                                           | [light](boards/capture-sheet-1440-light.webp), [dark](boards/capture-sheet-1440-dark.webp)                                                                                                                        |
| Capture                | Capture · Shortcut menus (`CaptureShortcut.dc.html`)       | The "Add to stockpot" Shortcut: its menus, the dictation prompt and the closing banners                                                                                                   | 1680      | side by side | DES-2       | [CAP-5](https://github.com/MrStnr21/stockpot/issues/32)                                                                                                                           | [light and dark](boards/capture-shortcut-menus-1680-light-dark.webp)                                                                                                                                              |
| Notes and cards        | Notes and Base · 390 (`Notes390.dc.html`)                  | Notes, filtered, the filter, multi-select, search, no results, empty; Base, Base search, an empty Base                                                                                    | 390       | light, dark  | DES-3       | [WEB-4](https://github.com/MrStnr21/stockpot/issues/41), [WEB-7](https://github.com/MrStnr21/stockpot/issues/43)                                                                  | [light](boards/notes-notes-390-light.webp), [dark](boards/notes-notes-390-dark.webp)                                                                                                                              |
| Notes and cards        | Cards · 390 (`Cards390.dc.html`)                           | Each format ready at full length, then new, queued, researching, an idea being researched, failed, draft, unsure, level 2, a level 3 not written yet                                      | 390       | light, dark  | DES-3       | [WEB-5](https://github.com/MrStnr21/stockpot/issues/42)                                                                                                                           | [light](boards/notes-cards-390-light.webp), [dark](boards/notes-cards-390-dark.webp)                                                                                                                              |
| Notes and cards        | Cards · every format in every state (`CardStates.dc.html`) | The compact card for each format in each state                                                                                                                                            | 390       | light, dark  | DES-3       | [WEB-5](https://github.com/MrStnr21/stockpot/issues/42), [DIG-3](https://github.com/MrStnr21/stockpot/issues/47)                                                                  | [light](boards/notes-card-states-390-light.webp), [dark](boards/notes-card-states-390-dark.webp)                                                                                                                  |
| Notes and cards        | Notes, cards, Base · 768 (`Notes768.dc.html`)              | An AI card, the drawer filtered to Idea, multi-select in the drawer, Base                                                                                                                 | 768       | light, dark  | DES-3       | [WEB-4](https://github.com/MrStnr21/stockpot/issues/41), [WEB-5](https://github.com/MrStnr21/stockpot/issues/42), [WEB-7](https://github.com/MrStnr21/stockpot/issues/43)         | [light](boards/notes-notes-768-light.webp), [dark](boards/notes-notes-768-dark.webp)                                                                                                                              |
| Notes and cards        | Notes, cards, Base · 1440 (`Notes1440.dc.html`)            | The sidebar beside an AI card, filtered to Idea with a report, multi-select, Base                                                                                                         | 1440      | light, dark  | DES-3       | [WEB-4](https://github.com/MrStnr21/stockpot/issues/41), [WEB-5](https://github.com/MrStnr21/stockpot/issues/42), [WEB-7](https://github.com/MrStnr21/stockpot/issues/43)         | [light](boards/notes-notes-1440-light.webp), [dark](boards/notes-notes-1440-dark.webp)                                                                                                                            |
| Settings and first run | Settings · 390 (`Settings390.dc.html`)                     | The settings list, categories, the category editor, deleting a category, engines, an engine at its limit, engine details, devices and the Shortcut, adding a device, integrations, Notion | 390       | light, dark  | DES-5       | [WEB-8](https://github.com/MrStnr21/stockpot/issues/44)                                                                                                                           | [light](boards/settings-settings-390-light.webp), [dark](boards/settings-settings-390-dark.webp)                                                                                                                  |
| Settings and first run | First run · 390 (`FirstRun390.dc.html`)                    | Account, engine key, a rejected key, Home Screen, notifications, Shortcut, done, signing in later                                                                                         | 390       | light, dark  | DES-5       | [WEB-9](https://github.com/MrStnr21/stockpot/issues/54)                                                                                                                           | [light](boards/settings-first-run-390-light.webp), [dark](boards/settings-first-run-390-dark.webp)                                                                                                                |
| Settings and first run | First run · 768 and 1440 (`FirstRunWide.dc.html`)          | 768: the five steps on an iPad; 1440: account, engine key, a QR code to continue on the phone, sign in                                                                                    | 768, 1440 | light, dark  | DES-5       | [WEB-9](https://github.com/MrStnr21/stockpot/issues/54)                                                                                                                           | 768 [light](boards/settings-first-run-768-light.webp), [dark](boards/settings-first-run-768-dark.webp); 1440 [light](boards/settings-first-run-1440-light.webp), [dark](boards/settings-first-run-1440-dark.webp) |
| Settings and first run | Settings · 768 (`Settings768.dc.html`)                     | Digest, the category editor, engines, devices                                                                                                                                             | 768       | light, dark  | DES-5       | [WEB-8](https://github.com/MrStnr21/stockpot/issues/44)                                                                                                                           | [light](boards/settings-settings-768-light.webp), [dark](boards/settings-settings-768-dark.webp)                                                                                                                  |
| Settings and first run | Settings · 1440 (`Settings1440.dc.html`)                   | Digest, the category editor, engines, devices                                                                                                                                             | 1440      | light, dark  | DES-5       | [WEB-8](https://github.com/MrStnr21/stockpot/issues/44)                                                                                                                           | [light](boards/settings-settings-1440-light.webp), [dark](boards/settings-settings-1440-dark.webp)                                                                                                                |
| Today                  | Today · 390 (`Today390.dc.html`)                           | The morning digest, in progress, swiping a card, all read, nothing today, Sunday with the weekly summary, the weekly summary page, offline                                                | 390       | light, dark  | DES-4       | [DIG-3](https://github.com/MrStnr21/stockpot/issues/47), [DIG-7](https://github.com/MrStnr21/stockpot/issues/50), [WEB-1](https://github.com/MrStnr21/stockpot/issues/38) (shell) | [light](boards/today-today-390-light.webp), [dark](boards/today-today-390-dark.webp)                                                                                                                              |
| Today                  | Today · 768 (`Today768.dc.html`)                           | Morning, in progress, all read, the weekly summary                                                                                                                                        | 768       | light, dark  | DES-4       | [DIG-3](https://github.com/MrStnr21/stockpot/issues/47), [DIG-7](https://github.com/MrStnr21/stockpot/issues/50), [WEB-1](https://github.com/MrStnr21/stockpot/issues/38) (shell) | [light](boards/today-today-768-light.webp), [dark](boards/today-today-768-dark.webp)                                                                                                                              |
| Today                  | Today · push copy (`TodayPush.dc.html`)                    | The digest, Ready, a report ready, the weekly summary and a private note, with the rules                                                                                                  | 1680      | side by side | DES-4       | [WEB-6](https://github.com/MrStnr21/stockpot/issues/53), [DIG-4](https://github.com/MrStnr21/stockpot/issues/55), [DIG-7](https://github.com/MrStnr21/stockpot/issues/50)         | [light and dark](boards/today-push-1680-light-dark.webp)                                                                                                                                                          |
| Today                  | Today · 1440 (`Today1440.dc.html`)                         | Morning, in progress, all read, the weekly summary                                                                                                                                        | 1440      | light, dark  | DES-4       | [DIG-3](https://github.com/MrStnr21/stockpot/issues/47), [DIG-7](https://github.com/MrStnr21/stockpot/issues/50), [WEB-1](https://github.com/MrStnr21/stockpot/issues/38) (shell) | [light](boards/today-today-1440-light.webp), [dark](boards/today-today-1440-dark.webp)                                                                                                                            |

## Exporting again

After the canvas changes, in the same pull request:

1. Replace `project/` with the design tool's project files, unchanged. Prettier skips the folder, so
   a re-export stays a plain copy.
2. Copy the token blocks of `project/tokens.css` into `kit.css`, keeping its header.
3. Render the changed boards to `boards/` with the same names: each board at its frame size in the
   design tool's runtime, headless, at 1x, cut as described under [Boards](#boards), saved as lossy
   WebP at quality 0.75. Add a row here for a new board, and remove the images of a deleted one.
4. Read the changed boards for personal data before committing. Sample notes stay generic: no real
   names, emails, machine or network names, and none of the owner's own notes.
5. Update the **Boards** line of every UI story the change touches.
