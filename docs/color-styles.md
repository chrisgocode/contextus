# UI color styles

Six dark palettes are available from the **Appearance** icon button in the home,
room, and profile headers. Classic preserves the original black/red defaults.
The button and each option show a two-tone swatch (background and primary action
color); the selected style's name appears under the row, and each swatch names
its style in a tooltip. Native radio controls support keyboard selection and
expose the selected option to assistive technology.

Appearance belongs alongside personal navigation, separate from room setup and
host actions: guests and members can both change it, and the choice affects only
their browser. It is not shown on sign-in or on the static how-to-play and
privacy pages: those are one-off or reading pages without an app header, and the
saved style already applies there. The room header keeps it on the same row as
the room actions at every width; on phones the Copy button becomes an icon (a
check once copied) so the room code still fits beside the host controls at
360px. Existing typography
and game-result/error colors stay intact.

## Project comparisons

- [T3 Code’s theme-system discussion](https://github.com/pingdotgg/t3code/discussions/6973)
  describes six built-in themes, preview cards under Settings → Appearance,
  and browser-local persistence. We adopt the preset-card and immediate-selection
  pattern, without a theme editor or import/export.
- [Slack’s theme documentation](https://slack.com/help/articles/205166337-Change-your-Slack-theme)
  puts themes in personal Preferences and distinguishes them from shared workspace
  changes. Slack syncs across devices; this implementation saves the choice locally
  in the browser.

## Behavior

The root document restores a validated preset before rendering page content.
CSS variables recolor existing components without new dependencies or backend
changes. A failed storage write still applies the choice for the current page and
shows that it could not be saved. Clearing site data restores Classic.
