import type * as React from 'react';
import type { Character } from '../shared/protocol.ts';
import { echoStatColors } from '../shared/scoring/index.ts';
import aeroStatIcon from './artwork/stats/aero-dmg-bonus.webp';
import atkStatIcon from './artwork/stats/atk.webp';
import basicStatIcon from './artwork/stats/basic-attack-dmg-bonus.webp';
import critDmgStatIcon from './artwork/stats/crit-dmg.webp';
import critRateStatIcon from './artwork/stats/crit-rate.webp';
import defStatIcon from './artwork/stats/def.webp';
import electroStatIcon from './artwork/stats/electro-dmg-bonus.webp';
import energyStatIcon from './artwork/stats/energy-regen.webp';
import fusionStatIcon from './artwork/stats/fusion-dmg-bonus.webp';
import glacioStatIcon from './artwork/stats/glacio-dmg-bonus.webp';
import havocStatIcon from './artwork/stats/havoc-dmg-bonus.webp';
import healingStatIcon from './artwork/stats/healing-bonus.webp';
import heavyStatIcon from './artwork/stats/heavy-attack-dmg-bonus.webp';
import hpStatIcon from './artwork/stats/hp.webp';
import offTuneStatIcon from './artwork/stats/off-tune-buildup-rate.webp';
import resonanceLiberationStatIcon from './artwork/stats/resonance-liberation-dmg-bonus.webp';
import resonanceSkillStatIcon from './artwork/stats/resonance-skill-dmg-bonus.webp';
import spectroStatIcon from './artwork/stats/spectro-dmg-bonus.webp';
import { panelAttributes } from './character-attributes.ts';
import { coreSkillTypes, createCharacterPortrait, createEquipmentIcon, elements } from './character-display.tsx';
import { characterThemes } from './character-themes.ts';
import type { CharacterRow } from './character-list-state.ts';
import { characterScores } from './character-scores.ts';
import type { CharactersStore } from './characters.ts';
import { words } from './locales.ts';
import type { Translate } from './locales.ts';
import { normalizeName, portraitUrl } from './portrait-index.ts';
import type { PortraitIndexStore } from './portrait-index.ts';
import type { ThemeStore } from './theme-store.ts';
import css from './character-panel.css';

type ReactRuntime = typeof React;

export interface CharacterPanelProps {
  t: Translate;
  /** The roster row the panel shows, with or without loaded details. */
  row: CharacterRow;
  back(): void;
}

/**
 * The character theme whose label names this resonator in either dictionary, independent of
 * the current UI language. Folding keeps variants apart: `秧秧` never matches `秧秧·玄翎`.
 */
function themeForCharacter(name: string) {
  const folded = normalizeName(name);
  return characterThemes.find(theme => {
    const zh = words.zh[theme.label];
    const en = words.en[theme.label];
    return normalizeName(zh) === folded || normalizeName(en) === folded;
  });
}

const elementStatIcons: Record<string, string | undefined> = {
  冷凝: glacioStatIcon,
  热熔: fusionStatIcon,
  导电: electroStatIcon,
  气动: aeroStatIcon,
  衍射: spectroStatIcon,
  湮灭: havocStatIcon,
};

/** Echo stat names use the same artwork as the character attribute rows. */
const echoStatIcons: Record<string, string | undefined> = {
  生命: hpStatIcon,
  生命值: hpStatIcon,
  生命百分比: hpStatIcon,
  生命值百分比: hpStatIcon,
  攻击: atkStatIcon,
  攻击力: atkStatIcon,
  攻击百分比: atkStatIcon,
  攻击力百分比: atkStatIcon,
  防御: defStatIcon,
  防御力: defStatIcon,
  防御百分比: defStatIcon,
  防御力百分比: defStatIcon,
  共鸣效率: energyStatIcon,
  暴击: critRateStatIcon,
  暴击率: critRateStatIcon,
  暴击伤害: critDmgStatIcon,
  治疗效果加成: healingStatIcon,
  治疗效果: healingStatIcon,
  治疗加成: healingStatIcon,
  普攻伤害加成: basicStatIcon,
  普攻伤害: basicStatIcon,
  常态攻击伤害加成: basicStatIcon,
  常态攻击伤害: basicStatIcon,
  常态攻击: basicStatIcon,
  重击伤害加成: heavyStatIcon,
  重击伤害: heavyStatIcon,
  共鸣技能伤害加成: resonanceSkillStatIcon,
  共鸣技能伤害: resonanceSkillStatIcon,
  共鸣解放伤害加成: resonanceLiberationStatIcon,
  共鸣解放伤害: resonanceLiberationStatIcon,
  冷凝: glacioStatIcon,
  冷凝伤害加成: glacioStatIcon,
  冷凝伤害: glacioStatIcon,
  热熔: fusionStatIcon,
  热熔伤害加成: fusionStatIcon,
  热熔伤害: fusionStatIcon,
  导电: electroStatIcon,
  导电伤害加成: electroStatIcon,
  导电伤害: electroStatIcon,
  气动: aeroStatIcon,
  气动伤害加成: aeroStatIcon,
  气动伤害: aeroStatIcon,
  衍射: spectroStatIcon,
  衍射伤害加成: spectroStatIcon,
  衍射伤害: spectroStatIcon,
  湮灭: havocStatIcon,
  湮灭伤害加成: havocStatIcon,
  湮灭伤害: havocStatIcon,
  偏谐值累积效率: offTuneStatIcon,
};

const elementNames = Object.keys(elementStatIcons);

/** Element damage rows use the element artwork, which needs the same monochrome treatment. */
function isElementEchoStat(name: string): boolean {
  const key = name.trim().replace(/[%％]$/, '');
  return (
    key === '属性伤害加成' ||
    key === '属性伤害' ||
    key === '全属性伤害加成' ||
    key === '全属性伤害' ||
    elementNames.some(element => key.startsWith(element))
  );
}

/** The generic element row uses the viewed resonator's element, then falls back to any upstream icon. */
function echoStatIcon(name: string, element: string, fallback?: string): string | undefined {
  const key = name.trim().replace(/[%％]$/, '');
  if (key === '属性伤害加成' || key === '属性伤害' || key === '全属性伤害加成' || key === '全属性伤害') {
    return elementStatIcons[element] ?? fallback;
  }
  return echoStatIcons[key] ?? fallback;
}

/**
 * One resonator's panel, in the same right-dock tab as the list.
 *
 * It reads the store state the list already has: entering and going back never request details.
 * A row whose details were never fetched shows what the roster returned and keeps its update action.
 */
export function createCharacterPanel(
  React: ReactRuntime,
  characters: CharactersStore,
  preferences: ThemeStore,
  portraits: PortraitIndexStore,
): React.ComponentType<CharacterPanelProps> {
  const { useEffect, useRef, useSyncExternalStore } = React;
  const CharacterPortrait = createCharacterPortrait(React);
  const EquipmentIcon = createEquipmentIcon(React);

  return function CharacterPanel({ t, row, back }: CharacterPanelProps) {
    const state = useSyncExternalStore(characters.subscribe, characters.getSnapshot);
    const { showEchoScores, theme } = useSyncExternalStore(preferences.subscribe, preferences.getSnapshot);
    const index = useSyncExternalStore(portraits.subscribe, portraits.getSnapshot);
    const backButton = useRef<HTMLButtonElement>(null);
    const { character, failure } = row;
    const subject: Pick<Character, 'name'> | undefined = character ?? failure;

    // The panel replaces the list, so focus moves here instead of staying on a row that is gone.
    useEffect(() => {
      backButton.current?.focus();
    }, []);

    // The roster starts the index; asking again keeps a directly opened panel working.
    useEffect(() => {
      portraits.ensure();
    }, []);

    if (!subject) return null;

    // A row that keeps its saved details still reports why its last update failed.
    const issue = character ? state.updateIssues?.get(row.id) : failure?.error;
    const reported = issue && issue.code !== 'upstream-verification' && issue.code !== 'not-loaded' ? issue : undefined;
    const status = state.error === 'upstream-verification' ? 'charactersVerification' : state.error;
    const elementDisplay =
      character && Object.hasOwn(elements, character.element.name) ? elements[character.element.name] : undefined;
    const elementLabel = character ? (elementDisplay ? t(elementDisplay.label) : character.element.name) : undefined;
    const level = character ? character.level : failure?.level;
    const attributes = character ? panelAttributes(character) : [];
    const weaponStats = character?.weapon?.mainStats ?? [];
    const coreSkills = character?.skills.filter(skill => Object.hasOwn(coreSkillTypes, skill.type)) ?? [];
    const chainTheme = (character && themeForCharacter(character.name)) ?? theme;
    const chainAccent = chainTheme
      ? ({
          '--wuwa-chain-accent-light': chainTheme.light.accent,
          '--wuwa-chain-accent-dark': chainTheme.dark.accent,
        } as React.CSSProperties)
      : undefined;
    const echoElement = character?.element.name ?? '';
    const scoring = showEchoScores && character ? characterScores(character) : undefined;
    const calcMap = scoring?.calcMap;

    return (
      <div className="wuwa-character-panel">
        <style>{css}</style>
        <div className="wuwa-panel-actions">
          <button type="button" className="wuwa-panel-back" ref={backButton} onClick={back}>
            <span aria-hidden="true">←</span> {t('backToList')}
          </button>
          <button type="button" disabled={state.busy} onClick={() => characters.updateOne(row.id)}>
            {t('updateOne')}
          </button>
        </div>
        {status && (
          <p className="wuwa-alert" role="alert">
            {t(status)}
          </p>
        )}
        {reported && (
          <p className="wuwa-alert" role="alert">
            {t(reported.code)}
            {reported.upstreamCode != null && ` (${reported.upstreamCode})`}
          </p>
        )}
        {state.busy && (
          <p role="status" className="wuwa-secondary">
            {t('loading')}
          </p>
        )}
        <section className="wuwa-panel-hero">
          <div className="wuwa-panel-figure">
            <div className="wuwa-panel-heading">
              <div className="wuwa-panel-name-line">
                <h2 className="wuwa-panel-name">{subject.name}</h2>
                {level !== undefined && (
                  <span className="wuwa-panel-level">
                    {t('level')} {level}
                  </span>
                )}
              </div>
              {elementLabel && (
                <span className="wuwa-panel-element">
                  {elementDisplay ? (
                    <img
                      className="wuwa-character-element"
                      src={elementDisplay.icon}
                      alt={elementLabel}
                      title={elementLabel}
                    />
                  ) : (
                    elementLabel
                  )}
                </span>
              )}
            </div>
            <CharacterPortrait
              source={index.catalog ? portraitUrl(index.catalog, row.id, subject.name) : undefined}
              name={subject.name}
              version={index.version}
            />
          </div>
          <div className="wuwa-panel-identity">
            {character && (
              <>
                <h3 className="wuwa-panel-hero-heading">{t('characterAttributes')}</h3>
                {attributes.length === 0 ? (
                  <p className="wuwa-secondary">{t('unavailable')}</p>
                ) : (
                  <ul className="wuwa-panel-attributes">
                    {attributes.map((attribute, index) => (
                      <li key={attribute.id ?? `${attribute.name}-${index}`}>
                        <span className="wuwa-panel-stat-label">
                          {attribute.iconUrl && <EquipmentIcon source={attribute.iconUrl} />}
                          <span className="wuwa-panel-stat-name" title={attribute.name}>
                            {attribute.name}
                          </span>
                        </span>
                        <span className="wuwa-panel-stat-value">{attribute.value}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="wuwa-panel-weapon-slot">
                  {character.weapon ? (
                    <>
                      <div className="wuwa-panel-weapon">
                        <EquipmentIcon source={character.weapon.iconUrl} />
                        <div className="wuwa-panel-item-text">
                          <p className="wuwa-panel-item-name">{character.weapon.name}</p>
                          <p className="wuwa-panel-meta">
                            <span>
                              {t('level')} {character.weapon.level}
                            </span>
                            {character.weapon.resonanceLevel !== undefined && (
                              <span className="wuwa-character-weapon-rank" data-rank={character.weapon.resonanceLevel}>
                                {t('weaponRank')} {character.weapon.resonanceLevel}
                              </span>
                            )}
                            <span>{character.weapon.starLevel}★</span>
                          </p>
                        </div>
                      </div>
                      {weaponStats.length > 0 && (
                        <ul className="wuwa-panel-weapon-stats">
                          {weaponStats.map((stat, index) => (
                            <li key={`${stat.name}-${index}`}>
                              <span className="wuwa-panel-stat-label">
                                {stat.iconUrl && <EquipmentIcon source={stat.iconUrl} />}
                                <span className="wuwa-panel-stat-name" title={stat.name}>
                                  {stat.name}
                                </span>
                              </span>
                              <span className="wuwa-panel-stat-value">{stat.value}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  ) : (
                    <p className="wuwa-secondary">{t('weaponUnequipped')}</p>
                  )}
                </div>
              </>
            )}
            {!character && <p className="wuwa-secondary">{t('not-loaded')}</p>}
          </div>
        </section>
        {character && (
          <>
            {character.chains.length > 0 && (
              <section className="wuwa-panel-section" aria-label={t('chains')}>
                <ul className="wuwa-panel-chains" style={chainAccent}>
                  {character.chains.map(chain => (
                    <li key={chain.order} data-unlocked={chain.unlocked}>
                      <span className="wuwa-panel-chain-icon">
                        <EquipmentIcon source={chain.iconUrl} />
                      </span>
                      <span className="wuwa-panel-chain-state">
                        {chain.name} {chain.unlocked ? t('chainUnlocked') : t('chainLocked')}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {coreSkills.length > 0 && (
              <section className="wuwa-panel-section" aria-label={t('characterSkills')}>
                <ul className="wuwa-panel-skills">
                  {coreSkills.map((skill, index) => {
                    const label = t(coreSkillTypes[skill.type]);
                    return (
                      <li key={skill.id ?? `${skill.type}-${index}`} title={label}>
                        <span className="wuwa-panel-skill-name">{label}</span>
                        <span className="wuwa-character-skill-level" data-level={skill.level}>
                          {t('level')} {skill.level}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <section className="wuwa-panel-section" aria-labelledby="wuwa-panel-echoes">
              <div className="wuwa-panel-echo-heading">
                <h3 id="wuwa-panel-echoes">{t('echoesSection')}</h3>
                {scoring && scoring.count > 0 && (
                  <span className="wuwa-panel-score wuwa-panel-score-total">
                    {scoring.grade
                      ? t('echoTotal')
                      : `${t('echoSubtotal')} (${scoring.count}/${scoring.scores.length})`}
                    <strong>
                      {scoring.total.toFixed(2)}
                      {t('echoScoreSuffix')}
                    </strong>
                    {scoring.grade && <b data-echo-grade={scoring.grade}>{scoring.grade.toUpperCase()}</b>}
                  </span>
                )}
              </div>
              {character.echoes.items.length === 0 ? (
                <p className="wuwa-secondary">{t('echoesEmpty')}</p>
              ) : (
                <ul className="wuwa-panel-echoes">
                  {character.echoes.items.map((echo, index) => {
                    const stats = [...echo.mainStats, ...echo.subStats];
                    const result = scoring?.scores[index];
                    return (
                      // `echo.id` is the echo's type id, so two equipped echoes can share it; the
                      // slot keeps each card its own state when an update replaces the list.
                      <li key={`${index}:${echo.id}`} className="wuwa-panel-echo">
                        <div className="wuwa-panel-echo-head">
                          <EquipmentIcon source={echo.iconUrl} />
                          <div className="wuwa-panel-item-text">
                            <p className="wuwa-panel-item-name">{echo.name}</p>
                            <p className="wuwa-panel-meta">
                              <span>
                                {t('level')} {echo.level}
                              </span>
                              <span>
                                {t('echoCost')} {echo.cost}
                              </span>
                              {result && (
                                <span className="wuwa-panel-score">
                                  {result.score.toFixed(2)}
                                  {t('echoScoreSuffix')}{' '}
                                  <b data-echo-grade={result.level}>{result.level.toUpperCase()}</b>
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <ul className="wuwa-panel-echo-stats">
                          {stats.map((stat, statIndex) => {
                            const icon = echoStatIcon(stat.name, echoElement, stat.iconUrl);
                            const elementIcon = isElementEchoStat(stat.name);
                            // WWUID colors substats only; the two main stats keep the default text color.
                            const colors =
                              calcMap && statIndex >= 2 ? echoStatColors(stat.name, stat.value, calcMap) : undefined;
                            return (
                              <li key={`${stat.name}-${statIndex}`}>
                                <span className="wuwa-panel-stat-label">
                                  {icon && (
                                    <img
                                      className={`wuwa-panel-echo-stat-icon${
                                        elementIcon ? ' wuwa-panel-echo-stat-element-icon' : ''
                                      }`}
                                      src={icon}
                                      alt=""
                                      loading="lazy"
                                    />
                                  )}
                                  <span
                                    className="wuwa-panel-stat-name"
                                    data-stat-color={colors?.name}
                                    title={stat.name}
                                  >
                                    {stat.name}
                                  </span>
                                </span>
                                <span className="wuwa-panel-stat-value" data-stat-color={colors?.value}>
                                  {stat.value}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    );
  };
}
