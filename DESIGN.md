# wuwa Helper plugin design

## Shared principles

- Before changing a control, layout, or theme, read the [DSH UI guidance](.agents/skills/dsh-doc/references/practices.md#ui).
  Match the nearest built-in surface for typography, spacing, sizing, and interaction. If the pattern is unclear,
  [locate the installed sources](.agents/skills/dsh-doc/references/locate-docs.md) and inspect the component and its CSS together.
- Implement controls locally under `wuwa-` classes. Harness Client packages are private. Use `--dsw-alias-*` for
  semantic colors and `--dsw-radius-*` for corners. Keep shared button and picker states in
  [controls.css](src/client/controls.css). Preserve native keyboard behavior and a visible focus indicator.
- Start with the narrow dock. Allow long names and translated labels to wrap where space is limited.
- Give each task state one clear primary action. Keep secondary actions quiet, keyboard focus visible, and errors
  readable as text. Localize all visible copy, including tab titles when the language changes.
- Preserve the host appearance under the default theme. Use DSH theme colors for text, surfaces, borders, and controls.
  Let game artwork carry the visual identity. Keep panels and tabs readable over wallpapers in both light and dark mode.

## Account summary

- Lead the daily pane with one compact account card. Show the connected account's community avatar beside the bound
  game role's name and UID. Group Waveplates and Activity together, with labels and current and maximum values.
  Move both metrics below the identity when the card narrows.
- Give the card a quiet refresh action with a localized accessible name and tooltip. Show refresh and recoverable
  errors alongside the available data.
- When no role is bound, direct the user to settings to connect or select one. Keep account changes in settings.

## Resonator list

- Open the list from the daily pane in its own right-dock tab. Name the bound game role above the roster.
- Keep three columns. Place the soft-edged portrait, name, element, and level on the left, the five core skills in
  the middle, and the equipped weapon on the right. Keep the weapon's level, rank, and rarity on one line. Let narrow
  docks scroll horizontally to preserve the columns.
- Put single-character actions in the character information area and **Update all** above the roster. Fetch details
  only through these explicit actions. Opening the list may load the roster. Selection uses the data already available.
- Keep roster order and distinguish signed-out, unbound, empty, and failed states. Keep available rows visible during
  updates and partial failures. Mark rows with no saved details as not fetched.
- Opening a resonator moves its portrait from the row's crop into the panel, and going back returns it to a visible
  row. Skip the motion when the system requests reduced motion or the art is not loaded yet.

## Settings

- Use one settings entry named for the plugin. Group account connection and appearance separately. Show the account
  card after sign-in, offer role selection when needed, and keep **Disconnect** a secondary action outside the card.
- Lead sign-in with the phone field and its next action. Reveal the SMS code field when ready and make **Connect** the
  primary action at that step. Put feedback beside the affected input and keep verification controls easy to use.
- Place the setting name on the left and the control on the right. Wrap the control below the label when space runs out.
  Keep the selected character name visible and group wallpaper actions with the theme picker.
- For choice rows, follow Chat's `PreferenceRow` and use the same native picker as roster sorting. Keep a native
  fallback for browsers without `base-select`. For text fields, follow the Models settings `.input` pattern.

## Verify in DSH Web

- Follow [DSH verification guidance](.agents/skills/dsh-doc/references/verification.md) for browser access and review.
  Use [wuwa-web-preview](.agents/skills/wuwa-web-preview/SKILL.md) to launch the current build with pnpm or import
  a local roster. Open the changed surface through its normal entry point and exercise the affected flow.
- Check long names and translated labels in a narrow dock. Check the default theme and one character theme in light
  and dark mode, including text and tab readability over a wallpaper.
- Check keyboard focus, disabled controls, and feedback. Compare the result with a nearby DSH surface.
- For roster changes, confirm that opening the tab and selecting a character make no detail requests. Exercise both
  explicit update actions and check that an unsuccessful update leaves the available rows visible.
