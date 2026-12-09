# wuwa Helper plugin design

## Fit the DSH surface

- Render React inside the existing DSH slots. Start with the nearest host panel or settings row for typography, control sizes, focus behavior, and spacing. Inherit the system font. Follow the [DSH UI guidance](.agents/skills/dsh-doc/references/practices.md#ui) for controls, styles, and slot ownership.
- Treat the sidebar pane as a read-only summary and the wuwa Helper settings section as the place to act: sign in, bind a role, disconnect, choose a theme, and set the wallpaper. The pane never duplicates those controls; without a bound role it names the settings path instead.
- Start with the narrow dock. Use 8 px within groups, 12 px between groups, and 16 px for panel insets as a starting point. Keep the summary in one row while it fits, then move the two metrics together below the identity. Let long names and translated labels wrap without obscuring either the UID or the metric values.
- Put one clear primary action in each task state, and a separate low-emphasis action for disconnect. Keep visible keyboard focus, disabled states, and text for errors. Route product copy through the Client locale service.
- Localize every visible string, including names the host caches: register the tab title in `sidebar.right.pane.tab.title` so it follows a language switch without reopening the tab. Native browser controls keep the browser's own language, so render a localized button and hide the native file input instead of showing its "Choose file" text.

## Account summary

- Start the panel with one themed account card and a thin border. Group the community avatar, the selected role name, and its UID on the left. Place Waveplates and Activity on the right, each with an icon, visible label, and tabular current and total values. Limit the surface to these two metrics and the refresh action.
- Take the card title from the selected game role and the UID from the same role. Take the avatar from the connected account. The account API's display name is not the community nickname, so it is not shown.
- If the account has multiple game roles and none is selected, resolve the binding in account setup before showing metrics.
- Put a quiet circular-arrow refresh button in the card's top-right corner. Give it a localized accessible name and tooltip. Keep the card headerless and omit the last refresh timestamp. Keep disconnect outside the card.
- Let existing game and community artwork carry the visual identity. Reserve large character artwork for the shell wallpaper and use a solid themed surface for the account summary. Use provider artwork at its natural proportions with visible text labels so metrics remain readable if an icon fails to load.
- Keep the host chrome readable over a wallpaper. The active right-dock tab stays a translucent chip instead of going fully transparent, and its title reserves room for the close button so the label is never faded.

## Theme compatibility

- Preserve the host appearance when the default theme is selected. Derive text, surfaces, borders, and interaction colors from DSH semantic CSS tokens (`--dsw-alias-*`). Check the [palette mapping](src/client/themes.ts) when a color should follow the selected character. Extend it for a new semantic role when needed. Keep fixed palette values in the [character definitions](src/client/character-themes.ts). Artwork can use its own colors, and embedded third-party UI follows the provider's theming support.

## Apply the patterns

| Surface | Layout and behavior |
| --- | --- |
| Daily activity pane | Put the account card first. During refresh or a recoverable network error, show the status beside any available data. Without a bound role, replace the card with one line that names the settings path. |
| wuwa Helper settings | One navigation entry labelled with the plugin name, holding two sections: the KuroBBS account and Appearance. Account: explanation, phone field and its next action, then the SMS code and Connect. Connected: the same account card, role binding when needed, and Disconnect. Appearance: the character theme select and background import or reset. |
| Account connection | Keep the explanation and form in one section. Lead with the phone field and its next action. Reveal the SMS code field when the flow reaches that step, then make Connect the primary action. Place validation feedback beside the affected step. Keep the provider's verification controls at their usable size. |
| Appearance settings | Keep the DSH settings row layout. Show the selected character by name, and preview its palette only where the control already supports it. Keep background import and reset in the same group when available. |

## Verify in DSH Web

Build the current bundle and load it in a DSH Web development profile. Open the wuwa Helper settings entry and exercise the changed flow there, with the component visible. Test the default theme and at least one built-in character theme in both light and dark mode. Check identity and metric wrapping at a narrow dock width, text readability over the shell wallpaper, keyboard focus, and control states. Compare the result beside a similar host surface and report what you verified.

## Metric artwork

- The Waveplate icon comes from the [Kurobbs Waveplate entry](https://wiki.kurobbs.com/mc/item/1402021348281921536).
- The Activity Points icon comes from the [community-maintained Wuthering Waves Wiki](https://wutheringwaves.fandom.com/wiki/Guidebook/Activity#Activity_Tasks).
