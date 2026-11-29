---
name: GM Desk
description: An NFL front office in the browser; the franchise you run wears its own colors.
colors:
  paper: "#f6f7f9"
  panel: "#ffffff"
  panel-raised: "#f0f2f5"
  ink: "#101722"
  ink-secondary: "#4f5a6a"
  ink-muted: "#667184"
  night: "#0b111a"
  night-panel: "#111925"
  night-raised: "#172131"
  night-ink: "#e9eef5"
  night-ink-secondary: "#a9b4c4"
  night-ink-muted: "#8591a3"
  bar: "#0c1118"
  goalpost: "#f2b705"
  goalpost-ink: "#1a1405"
  accent-light: "#8a5a00"
  good-light: "#067647"
  bad-light: "#b42318"
  good-dark: "#5fd39a"
  bad-dark: "#fca5a5"
typography:
  masthead:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "44px"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-0.005em"
  display:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 2.4vw, 2.25rem)"
    fontWeight: 750
    lineHeight: 1.05
    letterSpacing: "-0.01em"
  figure:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "38px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "-0.01em"
  panel-title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  table:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4
  caption:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.02em"
rounded:
  sm: "4px"
  md: "5px"
  lg: "6px"
  xl: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.goalpost}"
    textColor: "{colors.goalpost-ink}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 14px"
    height: "36px"
  panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
  top-bar:
    backgroundColor: "{colors.bar}"
    textColor: "{colors.night-ink}"
    height: "52px"
  position-tag:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: "20px"
---

# Design System: GM Desk

## Overview

**Creative North Star: "The franchise media guide"**

Every NFL club publishes a media guide in its own colors: a cover that is unmistakably that team, and inside, page after page of tables. GM Desk works the same way. The franchise you run takes over the top of its workspace in its own primary color, with its secondary as a sleeve stripe along the bottom edge. Everything else is GM Desk's own neutral world: paper or night ink, an ink top bar, and one loud color, goalpost yellow, kept for the brand mark and the main action.

The product is a working tool (Operate) with a home page that has to start a session (Persuade). Density comes from real tables with a clear reading order, not from shrinking type: body text is 15px, tables 14px, and nothing is smaller than 12px. Personality comes from type, color and one signature device, the masthead, never from decoration.

**Key Characteristics:**
- Team color owns the masthead and the on-the-clock banner; GM Desk stays neutral around it.
- One family, Archivo, across its width axis: condensed for mastheads and figures, normal for reading.
- Ruled tables over cards; panels are flat with one border.
- Goalpost yellow appears once per screen, on the primary action.
- Dark and light are both designed; the top bar is ink in both.

## Colors

### Primary
- **Goalpost** (`#f2b705`): the brand mark, the primary button, the active nav underline, the "You're on the clock" flag, selection highlight. Text on it is goalpost ink `#1a1405`.

### Team (runtime)
- **Team primary / ink / stripe** (`--team`, `--team-ink`, `--team-stripe`): set per franchise by `teamTheme()` in `client/src/lib/teams.js`. Ink is white or `#0c1118`, whichever reads at 4.5:1 on the primary; the stripe is the secondary color unless it is near-black or too close to the primary, in which case it is white.

### Neutral
- **Paper** `#f6f7f9`, **panel** `#ffffff`, **raised** `#f0f2f5`, **ink** `#101722`, secondary `#4f5a6a`, muted `#667184` (light theme).
- **Night** `#0b111a`, **night panel** `#111925`, **raised** `#172131`, **ink** `#e9eef5`, secondary `#a9b4c4`, muted `#8591a3` (dark theme).
- **Bar** `#0c1118` (light) / `#070b11` (dark): the top bar and mobile tab bar.

### Interactive and state
- **Accent** (links, "Yours", "Need", active rows): `#8a5a00` on light, goalpost on dark.
- **Good / bad**: `#067647` / `#b42318` light, `#5fd39a` / `#fca5a5` dark. Never the only signal: always paired with text.
- **Position markers**: QB `#ef4444`, RB `#22d3ee`, WR `#3b82f6`, TE `#f472b6`, OT `#eab308`, IOL `#ca8a04`, EDGE `#f97316`, DT `#a78bfa`, CB `#a3e635`, S `#34d399`, LB `#2dd4bf`; specialists `#94a3b8`. Used only as the small square inside a position tag.

### Named Rules
**The Team Owns the Masthead Rule.** Team color fills the masthead and the on-the-clock banner and nothing else. Panels, tables and controls never take team color. The one exception is the franchise wall on Home, where all 32 colors appear together because that is where the user chooses which colors to wear.

**The One Loud Color Rule.** Goalpost yellow marks the single primary action on a screen (plus the brand mark and clock flag). Two yellow buttons side by side means one of them is secondary.

## Typography

**Family:** Archivo (Google Fonts, variable: width 62–125, weight 400–800), fallback `ui-sans-serif, system-ui`. Figures are tabular everywhere (`font-variant-numeric: tabular-nums` on `body`).

### Hierarchy
- **Masthead** (800, width 76%, 34px mobile / 44px desktop, uppercase): the team name on the masthead and banner. The only uppercase display text.
- **Display** (750, width 80%, 28–36px): page titles.
- **Figure** (700, width 76%, 19–48px): pick numbers, masthead figures, rank numerals.
- **Panel title** (700, width 88%, 17px).
- **Body** (400, 15px, 1.45) and **table** (400, 14px); reading pages use 16px at 1.65 and a 720px column.
- **Caption** (600, width 92%, 12px, muted): column headers and stat labels. Never placed above a heading.

### Named Rules
**The Width Is the Voice Rule.** Hierarchy comes from Archivo's width and weight, not from letter-spacing or all-caps. No tracked uppercase labels.

## Layout

- Fluid to 1680px with 16px (mobile) / 24px (desktop) gutters. Work areas split into a wide main column and a 340–400px side column at `xl`; they stack below it.
- Spacing steps: 4, 8, 16, 24, 40px. Panels sit 20px apart.
- Phones get a bottom tab bar (Office, Draft, Board, League) 58px tall plus the safe-area inset; pages pad their bottom to clear it. The draft room hides it and keeps its own bottom controls.
- Navigation height is the `--nav-h` variable (52px); fixed layouts offset by it.

## Elevation & Depth

Flat. Panels use one 1px border and no shadow. The only shadow is `--pop-shadow` on menus and dialogs (team switcher, dropdowns), with a real offset and blur. Dark-theme team logos get a 0.6px light edge (`.team-logo`) so near-black marks stay legible; logos on team color sit on a white disc (`.logo-plate`).

## Shapes

Radii 4–6px (tags 4, buttons 5, panels 6; 8 for large surfaces). Full rounding only for avatars and logo plates. The masthead and banner are square full-bleed bands.

## Components

### Buttons
Primary: goalpost fill, goalpost-ink text, 36px tall (32/40/44 at sm/lg/xl), semibold semi-condensed sentence case; hover darkens slightly. Secondary: panel fill, 1px border. Ghost: text only. Danger: outlined in the error color.

### Position tag
20px tall, 4px radius, a 8px colored square then the abbreviation in bold. Muted variant greys the square and text (drafted players).

### Panel
Flat panel with a 46px title row: panel title, optional muted meta, actions at right. Bodies hold ruled tables (`.data-table`: sticky 12px caption headers, 8×12px cells, row hover tint, right-aligned `.num` columns).

### Navigation
Ink top bar: brand mark (goalpost notched square) and wordmark, then Front Office · Draft Room · Big Board · League with a 3px goalpost underline on the active item, then the team switcher (logo plate, team name, chevron; opens a division-grouped picker), theme toggle, account.

### Franchise wall (Home hero)
All 32 teams as color cards in eight division columns (four rows of four on phones and tablets), each in its primary with team-ink text, a logo plate, the nickname in masthead type and the city underneath, and a 4px sleeve stripe that thickens to 8px on hover or focus. A 1px inner edge keeps near-black primaries off the night ground. The chosen team gets a 3px goalpost outline and reads "Your franchise". It is the page's one bold element; the projected first round and consensus top 10 sit quietly beneath it.

### Team Masthead (signature)
Full-bleed band in team primary: 56–64px logo plate, masthead-type team name, a subtitle line, up to four figures (value above label, value animates in with `figure-in` when it changes), folder tabs on the bottom edge (active tab takes the page ground), and a 5px team-stripe along the bottom. The draft room's on-the-clock banner is the same band for whichever team is picking, with the pick number as a 44px figure.

## Do's and Don'ts

### Do:
- **Do** let the user's franchise color the masthead and the clock, and keep everything else neutral.
- **Do** show real figures from the data (picks, chart value, needs); label anything projected as projected.
- **Do** use ruled tables for anything with more than three attributes per row.
- **Do** keep text at 12px or larger and pair every color signal with text.

### Don't:
- **Don't** put eyebrows or kickers above headings, or tracked uppercase labels anywhere.
- **Don't** add a colored bar down one side of a rounded box; use a leading marker, a tint or a full border.
- **Don't** use gradients, glows, glass, or monospace as decoration; figures are tabular Archivo, not a code font.
- **Don't** use text glyphs as icons; draw icons as SVG.
- **Don't** use more than one goalpost-yellow action per screen.
- **Don't** join meta into strings with middle dots or append arrows to link and button text; write it as a phrase ("10 picks, 3 trades") and name the action ("View my mocks").
