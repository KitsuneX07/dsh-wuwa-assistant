---
name: wuwa-combat-character
description: "Add, update, or debug Wuthering Waves character combat-mechanic rules: verify versioned Nanoka evidence, scope effects to exact entries, review uncertain rules, and validate serialized plans and shared state."
---

# Add or update Wuthering Waves combat mechanics

Use this workflow when a character, resonance-chain node, inherent skill, outro, weapon, or Sonata effect needs a new rule or a verified rule update. Keep game text, player-supplied combat state, and kernel behavior separate: source text proves what the effect says; a plan instance states whether its trigger, stacks, and coverage are active; the kernel applies only the declared operation to matching damage entries.

## Read the implementation contract

Read the combat TODO and the current stage-3 implementation before editing:

- `dev-docs/combat/combat-calculator-todo.md`, section 3, defines the stage boundary.
- `dev-docs/combat/combat-data-and-formulas.md`, sections 2.2, 3.4–3.5 and the fixed examples, defines Nanoka fields, per-entry damage type, supported multipliers, and known limits.
- `src/shared/combat/contracts.ts` defines serializable definitions, instances, parameter units, source evidence, filters, verification and snapshots.
- `src/shared/combat/mechanics.ts` defines accepted operations and scope matching.
- `src/host/combat/mechanism-catalog.ts` contains reusable verified definitions and explicitly inert evidence candidates.
- `src/host/combat/mechanisms.ts` contains plan edits, candidate review, discovery, reverse lookup, validation and settlement preparation.
- `src/host/combat/settle.ts` applies the stage-2 formula entry by entry and retains effect attribution.
- `test/combat-mechanics.test.ts` is the executable adaptation pattern.

Use the shared stage-2 snapshot, adapter, settlement and report paths. Stage 3 is the rule engine and its pure business interfaces. Stage 4 owns rotation timelines and automatic state progression; stage 5 owns DSH tool registration and persistence; stage 6 owns UI. Keep those changes for their stages.

## Steps

1. **Pin the source version.** Read the local Nanoka cache through `wuwa_db` or the existing read-only cache. Record exact `version`, `lang`, character ID, and the fetched detail reference. Check the cache coverage and source shape before reading a field. If the target version is absent, use the project data loader or fetch the exact versioned Nanoka source; never substitute `live`, `latest`, or a different game version silently. Compare a versioned `chains[n]`, `skill_trees[n].skill`, `skill.damage[id]`, weapon detail, or Sonata record. `skill_trees` object keys are not stable skill IDs; `skill.damage` IDs are strings. Preserve the original localized clause, placeholder indexes, `param` values, and all damage IDs that the clause covers.

   Completion: every proposed value and affected entry can be traced to one source version and record. If no source text or structured declaration supports a value, keep it out of a verified definition.

2. **Map the actual settlement target.** Read each affected Nanoka `skill.damage` item and record its `element`, `type`, `related_property`, and `rate_lv`. Use the damage item's `type` for matching; the parent skill type and the action that triggered the damage are separate facts. Do not infer hit counts from `*N`, treat duplicate IDs as repeated hits, or combine mutually exclusive variants. Bind only the confirmed set of IDs, skill names, character IDs, damage types and elements in `MechanismScope`.

   Check the counterexamples in `combat-data-and-formulas.md` section 3.4: Sanhua's “无明心音” mixes Heavy and Resonance Skill entries; Zhezhi's Liberation-triggered 墨鹤 is Basic damage; Luosela's `type=0`/`type=5` entries are mode alternatives. Completion: tests show the modifier reaches exactly the intended entry set, including at least one nearby entry that must not receive it.

3. **Choose reuse or kernel work.** Reuse existing operations from `src/shared/combat/mechanics.ts`: fixed values, per-stack and constant-plus-stack amounts; supported damage effects; supported stat modifiers; and the defined critical-rate overflow to critical-damage conversion. Reuse `MechanismScope` filters, `requiresChain`, `requiresConditions`, parameter limits, evidence references and the copy-on-write business APIs in `mechanisms.ts`. Keep one definition per distinct game rule and a separate instance for player state.

   When the text describes a single next hit, use definition-level `entrySelection: 'single-when-ambiguous'`. If several frozen plan entries match the rule, require an explicit `selectedEntryIds` choice on the instance; intersect those IDs with the definition scope and leave the effect inert while the choice is missing. Never treat a trigger cast as proof that all repeated entries are covered. Instance entry selections apply only to `damageEffect`; `statModifier` and conversions remain character/team scoped until per-entry arithmetic is implemented, so reject entry-limited use instead of leaking it globally.

   If the rule needs an absent operation, unsupported damage type, alternate multiplier zone, DoT/effect settlement, defense ignore, state accumulation, duration scheduler or stacking interaction not expressed by the current plan, save it as a candidate or an explicit unsupported record with the source quote and reason. Extend the shared contract and kernel only when the behavior is general, the formula/evidence is sufficient, and entry-level regression cases can cover it. Do not add a character-only formula to `settle.ts`.

   Completion: the rule either maps entirely to the declared operation vocabulary, or an explicit unsupported issue explains the missing generic capability and the damage is not attributed a guessed effect.

4. **Write the definition.** Give the rule a stable `id` and semantic `version`; a change to scope, math, source interpretation, or parameter meaning gets a new version. Add its localized name and search aliases, `kind`, character ID/name, chain requirement, conditions, scope, optional `entrySelection`, parameter names/aliases/units/ranges/default/source, operations, family, source, exact quote, refs, assumptions and verification status. Use `verification: 'verified'` only after evidence review and targeted settlement tests. Definitions copied into a plan must remain self-contained for offline replay.

   Use a player-facing parameter such as `层数` with a unit `count`, not an implementation key as the Agent's prompt. Mark user inputs `source: 'player'`. Mark derived outputs `source: 'derived'` and name the input users can change. Keep separate parameters when values have separate meaning; use one `sharedKey` for rules reading the same in-game stack count so an edit cannot leave inconsistent values.

   Completion: serialization round-trips the definition and instance; source/version/evidence, assumptions and all parameter bounds remain present.

5. **Use candidate review for uncertain extraction.** Create a candidate from a Nanoka quote plus a structured declaration through `createMechanismCandidate`; preserve its source ref, version, language, quote, parameters and damage IDs. Candidate and rejected definitions do not affect settlement. Run `reviewMechanismCandidate` with an explicit reviewer and review note only after confirming the exact reading, units, limits and target entries. Export/import only reviewed verified definitions with `exportVerifiedMechanisms` and `importVerifiedMechanisms`. If a same-ID same-version definition differs, increase its version; a candidate may never replace a verified definition.

   Completion: an unreviewed candidate is visible as a candidate and contributes no damage; a reviewed rule can be reused in a second plan without overwriting its content.

6. **Exercise the Agent-facing business path.** Use `catalogMechanisms` with a character, skill, mechanism name, or alias; use `inspectDamageParameters` with a concrete entry ID to show player-facing parameter name, current value, unit, allowed range, editable/derived source, and affected entries; use `setMechanismParameter` to make a valid copy-on-write edit. Use `selectMechanismEntries` to apply an instance's damage effect to explicit entry IDs; the API checks that each entry lies inside the definition scope. `inspectDamageParameters` reports the selected IDs and whether a single hit still needs confirmation. When ambiguous, require the caller to add a character or entry filter. An invalid value returns the allowed range and leaves the original snapshot byte-for-byte unchanged. Never require an Agent to know an internal contract property to discover or edit a parameter.

   Completion: query, reverse lookup, valid edit and invalid edit are asserted in a test using names or aliases.

7. **Track stale confirmations.** A confirmed mechanism records a dependency digest. After changing character configuration, chain unlocks, scoped hits, hit counts, declared states or rule parameters, use `auditMechanismState` and expose each changed field with before/after values. Call `confirmMechanismState` only after the player reviews those changes; it records the new confirmation without deciding that a condition is active. Confirmed configuration is separate from player-declared state and from computed conversions.

   Completion: a changed target hit, hit count, selected entry, state, parameter, or applicable character configuration produces a located stale issue; an unchanged plan stays quiet.

8. **Verify and hand off.** Add focused regression tests to `test/combat-mechanics.test.ts`. Cover the rule's base case, its chain threshold, stacks/ranges, exact matching and a near-miss entry. For combined interactions, test a full-stack and chain-gated case, reverse lookup and edit, candidate isolation/review/reuse, invalid input, snapshot serialize/re-settle, and stage-2 schema-1/kernel regression where applicable. Check provenance and effect attribution in `DamageResult.effects` or `DamageResult.mechanisms`. Run the new targeted test, `npm run check`, and `npm run lint`.

   Completion: all relevant tests pass; `settle` reports unsupported inputs and incomplete assumptions explicitly; malformed definitions, operations, parameters, scopes and missing amount objects return exact paths from both `deserializeSnapshot` and direct `settle`, with no TypeError escaping; the TODO records what the case proves and what still needs state or timing input.

## Examples

### Sanhua, Nanoka 3.8 zh

The `wuwa_db` detail for character `1102`, `chains.5`, says “共鸣回路冰绽的暴击伤害提升{0}”; its source links to `skill.damage/1102030010`, `1102020003`, and `1102040003`. Those entries are Resonance Skill type (`type=4`) damage inside the Resonance Circuit skill. The neighboring `1102011001` entry is Heavy (`type=1`), and Sanhua's unrelated `1102020011` is the direct Resonance Skill. `sanhua.chain5.ice-burst-crit-damage@1.0.0` therefore filters character `1102`, “无明心音”, Skill damage and those three damage IDs. Its `critDamageBonus +100` changes only crit damage on those entries; non-crit damage does not change. The stage-2 Sanhua example's 4812/4642 totals have crit disabled and differ because of Heavy versus Skill damage-type bonuses; they are not evidence for the chain-5 crit effect.

### Sanhua, Nanoka 3.8 zh, chain 4 candidate

The cached character `1102` record was fetched at `2026-12-11T07:53:41.100Z`; `chains.4` says “并且{1}秒内的下次重击爆裂伤害提升{2}。” with params `5` and `120%`. `skill_trees` links the hit to `skill.damage/1102011001`, whose entry is Heavy (`type=1`) with `rate_lv[0]=9370`. The text and base multiplier establish the amount and eligible hit, but do not establish whether “伤害提升” enters `multiplierBoost`, damage bonus, or another zone. Therefore `sanhua.chain4.burst-multiplier@1.0.0` remains a candidate with `entrySelection: 'single-when-ambiguous'`; its unreviewed `multiplierBoost` is inert. Two repeated matching entries require choosing one in `selectedEntryIds`, and the condition must explicitly mean that selected hit occurred within 5 seconds after Liberation.

### Augusta shared Crown stacks

Character `1306`, chain 2 says each 【以众愿为冕】 stack adds 20% Crit and Crit above 100% converts at 2% Crit Damage per surplus percentage point, capped at 100%. The outro skill text defines the separate per-stack Electro Damage bonus and its stack cap. The catalog keeps the stack input bounded, adds the chain requirement, and declares conversion as its own operation. Chain 6 raises the stack cap and adds defense ignore; the current version leaves those as explicit unsupported definitions rather than widening the chain-1/2 cap or treating defense ignore as defense reduction.

### Calcharo walkthrough for this skill

Character `1301`, Nanoka 3.8 zh, `chains.2` “零和博弈” states that after either named Intro Skill, Resonance Skill damage gets +30% for 15 seconds. Check `skill.damage/1301011001` is type 4. The rule asks the player to declare the intro/coverage state, applies only `damageTypes: ['skill']`, and leaves a Liberation-triggered Basic damage entry unchanged. This walkthrough adds one catalog definition and one focused test; it needs one explicit trigger/coverage confirmation, reuses the current damage bonus operation, and does not change generic settlement code.

## Report the case and remaining work

For each adapted character, list the exact definition IDs and versions added, Nanoka version and source refs, tests and result, player confirmation inputs, unsupported clauses, modified files, and whether shared kernel code changed. Report observed implementation work as changes and decisions made; do not estimate hours unless time was actually measured. State the sample's coverage limits. A one-rule walkthrough does not establish the cost or completeness of adapting a whole character.
