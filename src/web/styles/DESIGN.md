# Klef - design language

The tokens in `tokens.css` (imported by `global.css`, and by the docs site
in `docs-site/`) and the rules for reaching for them. See them all side by
side at `/dev/design` (dev-only route, both themes at once).

The through-line: Klef holds secrets. The interface should feel **quiet,
exact, and fast** - dense but calm, closer to a terminal someone cared about
than to a consumer app. Lines separate things; shadows only say "this
floats". Nothing decorative moves. Nothing is animated that a person does a
hundred times a day, and everything a person does a hundred times a day has a
key.

## Colour

A cool grey ramp (hue 264, chroma under 0.01), one ember accent, and nothing
else carrying meaning. Semantic tokens only - never a raw hex or a Tailwind
palette colour in a component.

**Two surfaces make the layout.** `--sidebar` is the canvas: navigation, and
the backdrop of auth and setup screens. `--background` is the content panel
that sits on it - white in light mode, one step lighter than the canvas in
dark mode. Cards and popovers step up from there.

| Token                       | For                                            |
| --------------------------- | ---------------------------------------------- |
| `--sidebar`                 | Canvas: sidebar, auth backdrops                |
| `--background`              | Content panel                                  |
| `--card` `--popover`        | Raised surfaces, menus and dialogs             |
| `--muted`                   | Hover and quiet fills                          |
| `--muted-subtle`            | Half a step: table headers, quiet wells and chips |
| `--accent`                  | Active and selected rows, pressed toggles      |
| `--skeleton`                | Loading placeholders (a step past muted, so they read on white) |
| `--sidebar-hover` `--sidebar-accent` | The same two steps on the canvas      |
| `--primary`                 | The one bright fill: the primary action in view, active marks |
| `--brand`                   | Ember as text/icon where the fill can't hold contrast |
| `--muted-foreground`        | Every piece of secondary text                  |
| `--success` `--warning` `--info` `--destructive` | State, never decoration    |
| `--destructive-solid`       | The fill under white text on a destructive-solid button |
| `--diff-add` `--diff-remove`| Diff gutters and rows                          |
| `--syntax-*`                | Env editor highlighting (keys, quoted values, `export`) |

**Environments are text, never colour.** A file's name usually says its
environment (`.env.local` is development, `.env.production` production; see
`src/shared/env-from-name.ts`), so nothing is shown for it. A quiet text
label appears only when it adds something: an environment set on a name that
doesn't imply one, or one that contradicts the name. A dot in a tab means
unsaved changes, nothing else, and red stays for errors.

**One primary per view.** If two buttons on screen are ember, one of them is
wrong. Everything else is `outline`, `secondary` or `ghost`.

**Ember means act or focus.** `--primary` fills the primary action, and the
focus ring is ember; nothing else is. Selection and pressed state are
`bg-accent`, never an ember border or tint. A primary button that is not
ready yet goes quiet grey, never washed-out ember; a busy one keeps its colour. Ember as text or an icon is
`text-brand` (`text-primary` fails contrast on white).

**Warning means missing or at risk**: a key missing from a file, a token
about to expire, trailing spaces a parser may keep, a weak passphrase.
An explanation of why something is off (a disabled Save) is muted text,
not amber.

**One quiet fill.** `bg-muted` is hover; `bg-muted-subtle` is the half step
below it. Never `bg-muted/40`, `/50` or `/60`: a new opacity is a new colour
the contrast table doesn't know about.

`::selection` wears a 32% ember tint and inputs take an ember caret - text
selection is half of what this app is for.

### Contrast

Checked in both themes against the surface each pair actually sits on
(WCAG 2.1: 4.5:1 for text, 3:1 for UI).

| Pair                                   | Light | Dark  |
| -------------------------------------- | ----- | ----- |
| `foreground` / `background`            | 17.7  | 16.4  |
| `muted-foreground` / `background`      | 6.3   | 7.2   |
| `muted-foreground` / `sidebar`         | 5.8   | 7.6   |
| `muted-foreground` / `muted` (hover)   | 5.6   | 6.5   |
| `muted-foreground` / `accent` (active) | 5.1   | 5.8   |
| `muted-foreground` / `sidebar-hover`   | 5.4   | 6.9   |
| `muted-foreground` / `sidebar-accent`  | 4.9   | 6.0   |
| `primary-foreground` / `primary`       | 7.5   | 8.1   |
| `brand` / `background`                 | 5.5   | 9.0   |
| `destructive` / `background`           | 5.2   | 6.5   |
| `success` / `background`               | 4.6   | 8.5   |
| `warning` / `background`               | 4.8   | 9.9   |
| `diff-add` / `background`              | 5.0   | 8.6   |
| `syntax-key` / `background`            | 5.9   | 9.5   |
| `ring` / `background` (UI)             | 5.0   | 8.3   |

`--border` and `--input` sit near 1.3-1.5:1 on purpose: they are hairlines,
not the only cue. Every input also has a visible label or placeholder and an
ember focus ring, and no state is shown by a border colour alone.

## Layout

- **One navigation surface.** The sidebar holds everything you move between:
  workspace switcher, search, the project tree with its files, settings. The
  content header only says where you are (breadcrumb) and what you can do
  here. Never put the same switcher in two places.
- **One search.** The sidebar's Search field opens the command palette
  (`⌘K`), which finds files, projects, commands and key names; `#` in it
  narrows to key names across every workspace, saying where each is
  missing. Nothing else is a search entry point: a "find X" action opens
  the palette in the right mode.
- **Rows inside, cards around.** Files are always rows: 32px tall, one line,
  metadata right-aligned in `muted-foreground`. A card goes around a set that
  is read as a unit: a project with its files, a recovery key, an empty
  state. Never a card per file, except the Recent row below.
- **The overview is where you pick up again.** A title bar holds the page
  title, a match count only while filtering, the filter and the one primary; it sticks from
  `@2xl` up. Then **Recent**: the last four files opened on this device, when
  there are at least two, gone while filtering. On phones it is one
  card with a line per file, so names show in full. Then the list,
  under a label with its View options (grouping, ordering, empty projects) at
  the right: a card per project, two
  across from `@2xl` and three from `@5xl`; the other groupings are full
  width. A card's header is one strip that folds it, with + (new file) and
  the menu on top, and a line between it and the rows. The rows are only files. Folds and view options persist per device
  (`lib/overview-view.ts`), and a filter shows every match, folded or not.
- **Counts are plain numbers.** A project's file count in the sidebar is a
  muted number; its tooltip and screen readers say "3 files". With a mouse
  the row's menu takes its place on hover and keyboard focus.
- **Density.** Rows are `h-8` (`h-7` for files in the sidebar tree,
  `h-10` for file rows on touch), toolbar controls `h-7`, the content header
  `h-11`. Page gutters are `px-4` on phones and `px-6` from `sm`.
- The content panel sits inset on the canvas with a 1px border and
  `rounded-xl` from `md` up; on phones it runs edge to edge.

## Spacing

**Distance says how related two things are.** Pick the relationship, not a
number: the closer two things belong, the closer they sit. A reader should
see what goes with what before reading a word.

| Step  | px | Relationship                                              |
| ----- | -- | --------------------------------------------------------- |
| `0.5` | 2  | Neighbours in a stack of rows; a label and its own hint   |
| `1`   | 4  | Title to its description; icon to keycap; a list's edge to its rows |
| `2`   | 8  | A 16px icon to its label; a field's label to the field; inset of a menu row |
| `3`   | 12 | A tile or avatar to its label; inset of a strip or list row; cards in a grid |
| `4`   | 16 | Groups on a page; inset of a settings row; phone gutters  |
| `5`   | 20 | Inside a dialog, sheet or card, and between their parts   |
| `6`   | 24 | Page heading to content; page gutters from `sm`           |
| `8`   | 32 | Between sections; page top                                |
| `10`  | 40 | Above and below a full-screen step                        |

- **Two half steps, inside controls only.** 6px (`1.5`) from an icon to its
  label in a button, tab or crumb, and above and below a 28px control in a
  strip. 10px (`px-2.5`) from a control's edge to its text. Layout never uses
  them.
- **One left edge.** Things stacked in one surface start their text on the
  same line, whatever they are. A project card's header (12px) and its rows
  (4px of card, 8px of row) both start at 12; the date at the far end stops
  at 12 too. In a file, the tabs, notices, toolbar and key table all start
  at 12. In the sidebar, the workspace, every row and the account start at 8.
- **Icon 8, tile 12.** A bare 16px icon is part of the label, so it sits
  close. A tile or avatar (28px and up) is an object of its own.
- **Menus are one component to the hand.** Dropdown, context, select,
  combobox and command rows share an inset (8px), a gap (8px) and a pointer.
  Checked and inset rows line up at 32px.
- **A close button is centred on the title's first line**, and its glyph
  stops where the content does.
- **Rows never touch.** Any stack of hoverable rows (sidebar menus and the
  tree, dropdown and context menus, selects, comboboxes, the command menu)
  keeps 2px between rows: `gap-0.5` on a flex list, or the adjacent-row rule
  the menu primitives carry. Without it a hovered row merges with the active
  one above it into a single slab.
- Rows divided by hairlines (the shortcuts list) are the exception: the rule separates them.
- **The tree indents to the label.** Files sit under their project's name,
  not its icon: the sub-list's rule lines up with the icon's centre and the
  file names with the project name.

## Interaction states

Three quiet steps, the same in every list, each visibly apart from the one
before it in both themes. Hover never equals active.

| State              | Content panel | Canvas (sidebar)  |
| ------------------ | ------------- | ----------------- |
| Rest               | none          | none              |
| Hover              | `bg-muted`    | `bg-sidebar-hover` |
| Active / selected  | `bg-accent`   | `bg-sidebar-active` raised, `font-medium` |
| Focus (keyboard)   | 2px ring in `--ring` (ember), on top of any fill | |

Hovering an active row keeps it active: the fill doesn't step back down.
Keyboard focus is one utility, never hand-built rings: `focus-ring` on a
control, `focus-ring-inset` on a full-width row (sidebar items, list rows,
the settings nav), where an outside ring would clip or touch its neighbour.
Both draw a 2px ember outline only for keyboard focus, so they never fight a
border or shadow. Text fields keep their highlighted border instead.
Pressed toggles (filters, segmented controls) use the active step.

## Components

Reach for the primitive in `components/ui/`; a hand-built version of one of
these is a bug.

- **`Segmented`** for one choice out of a few, all visible: filters, view
  toggles, the theme, name suggestions. Single-select over Base UI's
  ToggleGroup, `sm` (h-6) or default (h-7), pressed on `bg-accent`, an
  optional `count`; `variant="outline"` draws each item as a chip. An
  icon-only item takes a `label`, which becomes its name and tooltip. A lone
  on/off control stays a `Button` with `aria-pressed`, pressed on
  `bg-accent`.
- **`IconButton`** for every button that is only an icon. `label` is
  required and is both the accessible name and the tooltip; `shortcut`
  adds keycaps. No native `title=` on a control: `title` is for truncated
  text only. An icon nobody can name doesn't ship.
- **`IconTile`** for an icon that stands for a thing (a project, a passkey,
  a token) rather than an action: one size, fill and radius.
- **`Well`** for a quiet box to read or copy from inside a card or dialog: a
  token, a code, what a role can do.
- **`Callout`** for a notice inside a surface, on a tint of its tone:
  `warning` (a risk to read first), `destructive` (what can't be undone, or
  an error), `info`. The tone colours the tint, edge and icon; the text
  stays foreground. `Banner` is for the app shell: plain, like a toast, with
  only its icon in colour. Toasts are for news.
- **Toasts** are a menu's white card: only the icon carries the type's
  colour, and the action is an outline button, because the page behind
  already has its one ember action.
- **A settings row's button** has an icon and a label, `outline` and `sm`. Red
  is only for what can't be undone from there: delete and revoke.
- **Settings on phones** fill the screen, with the rail as a tab bar (icon
  over label) that shows every section at once. A `SettingRow` keeps its
  control on the right; only a wide one (a text field, two buttons) sets
  `stack` to drop below. A row's last button becomes an icon, name kept.
- **A row's own actions** (Send, Delete in the key table) show on hover or
  focus, keep their space, and always show on touch.
- **`Empty`** for every list or view with nothing in it: icon, title, one
  line of description, then the action. A no-match state names the query in
  mono and offers to clear it.
- **`PageTitle`** for a page or full-screen step; dialog, sheet and card
  titles come from their primitives. Nothing sets a title size by hand.

## Keyboard

Every frequent action has a key, shown next to it (menu item, tooltip or
`Kbd`). Shortcuts never animate.

`lib/shortcuts.ts` is the one list: the shortcuts dialog (`?`) renders it,
and keycaps anywhere come from it through `<ShortcutKeys id="..." />`, never
typed by hand or set as spaced-out text. A new shortcut adds
its row there in the same change as its handler.

| Keys          | Action                    |
| ------------- | ------------------------- |
| `⌘K`          | Command menu              |
| `#` (in it)   | Key names only, every workspace |
| `?`           | Keyboard shortcuts        |
| `/`           | Filter the overview       |
| `↑` `↓` / `j` `k` | Move through overview rows |
| `←` `→`       | Fold / unfold a group     |
| `⌘B`          | Toggle the sidebar        |
| `⌘S`          | Save the open file        |
| `⌘⇧L`         | Lock the vault            |
| `⌥1`-`⌥9`     | Jump to an open tab (9 is the last) |
| `⌥[` `⌥]`     | Previous / next tab       |
| `⌥W`          | Close the tab             |

Tab keys use Option/Alt because the browser keeps `⌘1`-`9`, `⌘W` and `⌃Tab`
for its own tabs and never hands them to the page.

## The UI check

`pnpm check:ui` (`scripts/check-ui.ts`, run in CI and as a unit test)
holds the rules in this file that a grep can: no `text-[...]` sizes or
`rounded-[...]` radii, no opacity on `text-muted-foreground` or
`bg-muted`, no spacing off the scale, no hand-drawn floating edge
(`ring-foreground/10`), no icon off the three sizes or under a second name, no `transition-all` or `tracking-tight`, and no raw
`<button>` without `focus-ring`/`focus-ring-inset`. It skips
the DesignLab, and holds `components/ui/` to the icon rules only. A justified exception says why on the
line above: `// ui-check: allow (reason)`.

It also reads `marketing.css`: type only from `--m-text-*`, margins, padding
and gaps on the 4px grid, icons at 12, 16 or 20px. A grep can't tell a
control from a layout, so keeping 6 and 10px inside controls is on you.

## Motion

One named curve per job. If a new animation needs a curve that isn't here, the
question is usually whether it should animate at all.

| Token           | Curve                            | For                                    |
| --------------- | -------------------------------- | -------------------------------------- |
| `--ease-out`    | `cubic-bezier(0.16, 1, 0.3, 1)`  | Entering, leaving, travelling          |
| `--ease-quick`  | `cubic-bezier(0.2, 0, 0, 1)`     | Hover, press, icon swaps               |
| `--ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)`   | Movement that rests at both ends       |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | The one overshoot (the theme glyph) |

| Token              | Value   | For                                  |
| ------------------ | ------- | ------------------------------------ |
| `--duration-fast`  | 120ms   | State flips, tooltips, menus leaving |
| `--duration-base`  | 180ms   | Menus, dialogs, switch thumbs        |
| `--duration-slow`  | 260ms   | Sheets, screen hand-offs             |

Rules:

- **Leaving is faster than arriving.** A dialog enters at `base` and exits at
  `fast`; the user has already decided by then.
- **A press gives.** Buttons scale to 0.97 while held, larger cards to 0.98,
  under `motion-safe:`. Full-width rows only change colour, and a button that
  opens a menu stays still, since the menu is the answer.
- **Tooltips wait once.** The first one fades in; moving along a toolbar shows
  the next at once, with no animation (`data-instant`).
- **Never `transition-all`.** Use `transition-interactive` (the utility in
  `global.css`) for a control that answers to hover and press, or name the
  properties.
- **Nothing past 300ms.** Longer stops reading as feedback and starts reading
  as waiting. Even the theme reveal and the screen hand-off run at `slow`.
- **Reduced motion keeps the fade.** Dialogs, menus, tooltips and sheets
  appear without a zoom or slide. One rule in `global.css` covers them all;
  a new animation outside them needs its own `motion-reduce:`.
- **Never animate a keyboard action.** The command palette and lock shortcut
  open instantly, on purpose.
- Durations are used as `duration-(--duration-base)` in classes -
  `--duration-*` is not a Tailwind theme namespace, so `duration-base` would
  silently do nothing.
- Curves are a Tailwind theme namespace, so they are the named utility:
  `ease-out`, `ease-quick`, `ease-in-out`, `ease-spring`. Never
  `ease-(--ease-quick)`. In CSS, `var(--ease-out)` and
  `var(--duration-slow)`, never a literal.
- JS-driven motion (WAAPI, inline styles) imports the mirrors in
  `lib/motion.ts`; `lib/motion.test.ts` holds them to the CSS.

## Loading

A wait should look like the thing that is coming, not like a screen of its
own. There is no splash: a cold load of the app draws the app.

- **Skeletons for content-shaped waits** (lists, tables, the editor, the
  shell). Draw them with the real component's container, row heights,
  paddings and gaps, so nothing moves when content lands; check with
  bounding boxes, not by eye. Shared pieces live in
  `components/skeletons.tsx`; the primitives are `Skeleton` (a block) and
  `SkeletonText` (one line of text, inline so it takes its parent's line
  height). Static chrome (labels, icons, the search field) is drawn for real.
- **Counts come from what this device last saw** (`lib/layout-hint.ts`:
  project and file counts, expanded projects, the Recent row, an open file), never from a
  guess that changes every load.
- **Spinners for actions and short indeterminate waits**: a button that is
  submitting (`<Button loading>`), a decrypt with no shape to draw. They
  appear only past 200ms and then stay at least 500ms
  (`useDelayedLoading`), so a fast request shows nothing and a slow one
  never ends in a blink. A button disables the moment it is pressed,
  whatever the spinner is doing.
- **A region that waits says so**: `aria-busy` on it and a `LoadingStatus`
  (a polite live region with visually hidden text). Skeletons and spinners
  are decorative.
- **Reduced motion**: skeletons stop pulsing, spinners slow down rather than
  stop, so the wait still reads as work.

## Elevation

Borders separate; shadows only float. Three layers, and in dark mode each
leads with a top-edge highlight, because a cast shadow alone can't separate
two near-black surfaces.

| Utility          | For                                                |
| ---------------- | -------------------------------------------------- |
| `shadow-raised`  | Cards - resting on the page (barely there)         |
| `shadow-overlay` | Menus, selects, comboboxes, toasts - floating over it |
| `shadow-modal`   | Dialogs, sheets - the only thing that matters      |

**The edge says what kind of thing it is**, so there is one way to draw each:

| Edge                                | Means                                  |
| ----------------------------------- | -------------------------------------- |
| `border`                            | Rests on the page: cards, wells, lists |
| `border-input`                      | You can type or pick here              |
| `ring-1 ring-foreground/10`         | Floats: menus, dialogs, toasts. Drawn by the primitive, never by hand |
| `border-b` / `border-t` / `divide-y`| Splits one surface; never a box in a box |

Rows and panels on the page get a border and no shadow at all.
No `shadow-xs`, `shadow-sm` or bare `shadow`: a pressed tab or a floating
sidebar is `shadow-raised`.

## Type

Inter for the interface, JetBrains Mono for anything the user pasted.

| Utility     | Size / line | For                                       |
| ----------- | ----------- | ----------------------------------------- |
| `text-xs`   | 12 / 16     | Metadata, counts, kbd hints               |
| `text-sm`   | 13 / 20     | The interface: rows, menus, buttons, body |
| `text-lg`   | 17 / 24     | Dialog, sheet and card titles (500)       |
| `text-xl`   | 20 / 28     | Page titles (`PageTitle`, 600)            |
| `text-2xl`  | 24 / 32     | A code compared by eye, in mono           |

- **Nothing below 12px, nothing in between.** No `text-[11px]`,
  `text-[0.8rem]` or other one-offs: if a size isn't in the table, the design
  is asking for a weight or colour change instead.
- **Type doesn't change size with the breakpoint.** No `md:text-sm`, no
  `max-sm:text-base`. Text fields use `field-type` (built into `Input`,
  `Textarea` and `CommandInput`): 13px everywhere, with 16px typed text on
  iOS alone, where Safari zooms into anything smaller.
- Weights: 400 body, 500 for anything you can click or that labels a group,
  600 only for page titles and the workspace name. Nothing bolder (the 404
  wordmark is the one exception).
- Hierarchy, top to bottom: page title (`text-xl` 600), section label
  (`text-xs` 500 `muted-foreground`, like "Projects"), row text (`text-sm`),
  meta (`text-xs` `muted-foreground`). File and key names are mono at
  `text-xs`, which matches the optical size of 13px Inter.
- Headings get their tracking from the base layer; don't add
  `tracking-tight` on top.
- Muted text is `text-muted-foreground`, never `text-foreground/60` or an
  opacity on top of muted: opacity drops a pair below 4.5:1 without the
  contrast table noticing. Decorative glyphs (the `=` in the key table,
  breadcrumb chevrons, editor line numbers) are the only exception.
- `truncate` sits on line heights of at least 1.25, so descenders on g, j,
  p and y are never clipped.
- Headings pull tracking in to `-0.014em` and use `text-wrap: balance`; body
  copy uses `text-wrap: pretty`.
- Inter runs with `cv01` and `cv08` (flagged 1, serifed I), so `l`, `I` and
  `1` never collide in a key name.
- **Ligatures are off** in mono. A value has to read back exactly as typed -
  `!=` is two characters, not a glyph.
- Numbers that change in place take `tabular-nums`, so a counter never reflows
  the row it sits in. Badges, `kbd` and `<time>` get it from the base layer.
- Timestamps are `<time dateTime={...}>`, not a bare span.

## Icons

Lucide, and nothing beside it but product and framework marks.

| Size            | For                                                            |
| --------------- | -------------------------------------------------------------- |
| 16 (`size-4`)   | The default: rows, menus, tabs, and controls 28px and up        |
| 12 (`size-3`)   | Inside a 24px control or a badge, beside `text-xs`, and marks that trail a label (chevrons, an external arrow) |
| 20 (`size-5`)   | Empty states and the round status icon on a full-screen step    |

- **Leading is 16, whatever the text.** An icon that opens a row is 16px even
  when the row is set in `text-xs`, so icons down a list share one column.
  12px is for an icon that belongs to a line of small text.
- **The primitive sizes it.** `Button`, `Segmented`, menus and `Empty` size
  their own icons; a size class on one is usually a mistake.
- **One line weight.** Every icon draws at 1.33px, whatever its size
  (`global.css`). Never set `strokeWidth`.
- **One icon, one meaning**, so nobody has to work out whether two differ:

| Icon          | Means                                              |
| ------------- | -------------------------------------------------- |
| `Lock`        | Locked, or encrypted                               |
| `Columns3`    | Compare environments                               |
| `Diff`        | Changes in this file                               |
| `Undo2`       | Take back an edit that isn't saved                 |
| `RotateCcw`   | Go back to an earlier version                      |
| `RotateCw`    | Try again                                          |
| `RefreshCw`   | Replace a key with a new one                       |
| `History`     | The list of past versions or sends                 |
| `Ellipsis`    | More actions                                       |

- **One name in code**: `Check`, not `CheckIcon`; `Ellipsis`, not
  `MoreHorizontal`.

## Radius

`--radius: 0.5rem`, with `sm`/`md`/`lg`/`xl` derived from it. Nested
surfaces step down: `rounded-xl` dialog, content panel and card,
`rounded-lg` control and a row inside a card, `rounded-md` menu and sidebar
row.

- **An inner corner is the outer corner minus the padding**, so the two
  curves run parallel: a 12px card with 4px of padding holds 8px rows.

- **One radius per control.** Every button size is `rounded-lg`, so an h-7
  button beside an h-8 one matches; inputs and selects too. Buttons come in
  two heights, `sm` (h-7, toolbars) and default (h-8, forms), plus square
  `icon-xs`/`icon-sm`/`icon` (24, 28, 32px). Nothing smaller than 24px is
  a target.
- **Badges are `rounded-md`**, never pills: the badge and
  the keycap read as the same small shape. Segmented items and chips
  are `rounded-md` too.

## Marketing pages

The same system at reading distance. `marketing.css` is plain CSS, so the
scale lives in variables at the top of that file.

| Variable           | px       | For                                          |
| ------------------ | -------- | -------------------------------------------- |
| `--m-text-xs`      | 12       | Labels, commands, captions                   |
| `--m-text-sm`      | 13       | Buttons, links, tables, supporting copy      |
| `--m-text-md`      | 15       | Paragraphs, and the small headings over them |
| `--m-text-lg`      | 17       | The lead under a title, the wordmark         |
| `--m-text-xl`      | 20       | Headings inside a page                       |
| `--m-text-2xl`     | 24       | Figures                                      |
| `--m-text-heading` | 28 to 40 | Section headings                             |
| `--m-text-title`   | 34 to 48 | The page title, once                         |

- **15px is the one step the app doesn't have.** It is for paragraphs, which
  the app rarely shows and these pages are made of.
- **`--m-text-picture` (11px) is not type.** It is the app's 12px drawn at a
  smaller scale, for the drawn app and terminal only.
- Body copy sits on a 1.6 line height; transcripts are looser, titles tighter.
- Spacing, icon sizes, line weight and icon meanings are the app's. A cell in
  a bordered grid has 20px on every side.

## Product shots

The app drawn on the marketing pages (`Landing.tsx`, styled in
`marketing.css`) is a picture of the product, not a second copy of it. It
earns attention by being quiet everywhere but one spot.

- **Draw the whole structure, in neutral greys.** Sidebar, header, tabs and
  rows are all there, but only 3-7 places carry real words, and all of them
  sit in the core area the shot is about. The edges (other projects, the user
  row, toolbar labels, metadata) are grey placeholder bars.
- **One lead.** A shot has a single subject: a window, a card or a phone.
  Anything else in the frame is much smaller (the hero's terminal against
  its app window). Never a row of same-sized, same-bordered cards.
- **The lead fills the frame.** At least two thirds of it, and it runs off
  one edge. A window floating in the middle with space on all four sides
  reads as a thumbnail.
- **No decoration standing in for the product.** No sparkle icons, and no
  fake logo made of one letter in a square: the mark is the Strand
  (`lib/strand.ts`) or nothing.
- **Check it at two widths.** Screenshot at the width it actually renders
  and at 390px. Fix the biggest problem first, in this order: composition,
  then hierarchy, then details.
