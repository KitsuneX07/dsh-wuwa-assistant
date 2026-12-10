import type * as React from 'react';
import type { Character } from '../shared/protocol.ts';
import aeroIcon from './artwork/elements/aero.webp';
import electroIcon from './artwork/elements/electro.webp';
import fusionIcon from './artwork/elements/fusion.webp';
import glacioIcon from './artwork/elements/glacio.webp';
import havocIcon from './artwork/elements/havoc.webp';
import spectroIcon from './artwork/elements/spectro.webp';
import { avatarSource, listView } from './character-list-state.ts';
import type { CharactersStore } from './characters.ts';
import type { TextKey, Translate } from './locales.ts';
import { portraitFocus } from './portrait-focus.ts';
import css from './character-list.css';

type ReactRuntime = typeof React;

export interface CharacterListProps {
  t: Translate;
}

// KuroBBS uses mainland Chinese names for element and skill categories.
const elements: Record<string, { icon: string; label: TextKey }> = {
  冷凝: { icon: glacioIcon, label: 'elementGlacio' },
  热熔: { icon: fusionIcon, label: 'elementFusion' },
  导电: { icon: electroIcon, label: 'elementElectro' },
  气动: { icon: aeroIcon, label: 'elementAero' },
  衍射: { icon: spectroIcon, label: 'elementSpectro' },
  湮灭: { icon: havocIcon, label: 'elementHavoc' },
};

const coreSkillTypes: Record<string, TextKey> = {
  常态攻击: 'skillBasicAttack',
  共鸣技能: 'skillResonance',
  共鸣回路: 'skillForteCircuit',
  共鸣解放: 'skillLiberation',
  变奏技能: 'skillIntro',
};

function initial(name: string): string {
  return String.fromCodePoint(name.codePointAt(0) ?? 0x003f);
}

/** One resonator's avatar: the team portrait cropped into the frame, or the name's first character. */
function createCharacterAvatar(React: ReactRuntime) {
  const { useState } = React;

  return function CharacterAvatar({ character }: { character: Pick<Character, 'id' | 'name' | 'portraitUrl'> }) {
    // Only the URL that failed falls back, so a portrait that changes on refresh is tried again.
    const [failed, setFailed] = useState<string>();
    const source = avatarSource(character.portraitUrl, failed);

    if (source === undefined) {
      return (
        <span className="ww-character-avatar" aria-hidden="true">
          {initial(character.name)}
        </span>
      );
    }

    // The frame shows the portrait's focus point in its middle, magnified from `object-fit: cover`.
    const focus = portraitFocus(character.id);
    const x = focus.x * 100;
    const y = focus.y * 100;
    return (
      <span className="ww-character-avatar">
        <img
          src={source}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          style={{
            objectPosition: `${x}% ${y}%`,
            transformOrigin: `${x}% ${y}%`,
            transform: `translate(${50 - x}%, ${50 - y}%) scale(${focus.zoom})`,
          }}
          onError={() => setFailed(source)}
        />
      </span>
    );
  };
}

function createEquipmentIcon(React: ReactRuntime) {
  const { useState } = React;

  return function EquipmentIcon({ source, label }: { source?: string; label?: string }) {
    const [failed, setFailed] = useState<string>();
    if (!source || source === failed) {
      return (
        <span className="ww-character-item-icon" role="img" aria-label={label} aria-hidden={!label}>
          –
        </span>
      );
    }
    return (
      <img
        className="ww-character-item-icon"
        src={source}
        alt={label ?? ''}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(source)}
      />
    );
  };
}

/**
 * Resonator list for the bound game role.
 *
 * Opening the tab never requests character details: rows without saved details read as not
 * fetched until the user runs "update all" or a single row's update action.
 */
export function createCharacterList(
  React: ReactRuntime,
  characters: CharactersStore,
): React.ComponentType<CharacterListProps> {
  const { useEffect, useSyncExternalStore } = React;
  const CharacterAvatar = createCharacterAvatar(React);
  const EquipmentIcon = createEquipmentIcon(React);

  return function CharacterList({ t }: CharacterListProps) {
    const state = useSyncExternalStore(characters.subscribe, characters.getSnapshot);
    const { role, rows, hint, status, upstreamCode, retry } = listView(state);
    const updateOne = t('updateOne');

    useEffect(() => {
      characters.ensure();
    }, []);

    return (
      <div className="ww-characters" aria-busy={state.busy}>
        <style>{css}</style>
        {role && (
          <div className="ww-characters-scope">
            <p className="ww-secondary">
              {role.roleName} · {t('uid')} <bdi>{role.roleId}</bdi>
            </p>
            <button type="button" disabled={state.busy} onClick={() => characters.updateAll()}>
              {t('updateAll')}
            </button>
          </div>
        )}
        {hint && <p className="ww-secondary">{t(hint)}</p>}
        {status && (
          <p className="ww-alert" role="alert">
            {t(status)}
            {status !== 'charactersVerification' && upstreamCode != null && ` (${upstreamCode})`}
          </p>
        )}
        {state.cachedAt !== undefined && <p className="ww-secondary">{t('charactersCached')}</p>}
        {rows.length > 0 && (
          <ul className="ww-character-list">
            {rows.map(({ id, character, failure }) => {
              const name = character?.name ?? failure?.name;
              const update = (
                <button
                  type="button"
                  className="ww-character-action"
                  aria-label={name ? `${updateOne} · ${name}` : updateOne}
                  disabled={state.busy}
                  onClick={() => characters.updateOne(id)}
                >
                  {updateOne}
                </button>
              );
              if (character) {
                const { element, weapon } = character;
                const elementDisplay = Object.hasOwn(elements, element.name) ? elements[element.name] : undefined;
                const elementLabel = elementDisplay ? t(elementDisplay.label) : element.name;
                const skills = character.skills.filter(skill => Object.hasOwn(coreSkillTypes, skill.type));
                return (
                  <li key={character.id} className="ww-character-row ww-character-row--summary">
                    <div className="ww-character-identity">
                      <CharacterAvatar character={character} />
                      <div className="ww-character-text">
                        <p className="ww-character-name">
                          <span title={character.name}>{character.name}</span>
                          {elementDisplay && (
                            <img
                              className="ww-character-element"
                              src={elementDisplay.icon}
                              alt={elementLabel}
                              title={elementLabel}
                            />
                          )}
                        </p>
                        <p className="ww-character-meta">
                          {!elementDisplay && <span>{elementLabel}</span>}
                          <span>
                            {t('level')} {character.level}
                          </span>
                          {update}
                        </p>
                      </div>
                    </div>
                    {skills.length > 0 && (
                      <ul className="ww-character-skills" aria-label={t('characterSkills')}>
                        {skills.map(skill => {
                          const label = t(coreSkillTypes[skill.type]);
                          return (
                            <li key={skill.type} title={`${label} · ${skill.name}`}>
                              <EquipmentIcon source={skill.iconUrl} label={label} />
                              <span className="ww-character-skill-level" data-level={skill.level}>
                                {skill.level}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {weapon && (
                      <div className="ww-character-weapon">
                        <EquipmentIcon source={weapon.iconUrl} />
                        <div className="ww-character-text">
                          <p className="ww-character-name">{weapon.name}</p>
                          <p className="ww-character-meta">
                            <span className="ww-character-weapon-level">
                              {t('level')} {weapon.level}
                            </span>
                            {weapon.resonanceLevel !== undefined && (
                              <span className="ww-character-weapon-rank" data-rank={weapon.resonanceLevel}>
                                {t('weaponRank')} {weapon.resonanceLevel}
                              </span>
                            )}
                            <span>{weapon.starLevel}★</span>
                          </p>
                        </div>
                      </div>
                    )}
                  </li>
                );
              }
              if (!failure) return null;
              return (
                <li key={`failed-${failure.id}`} className="ww-character-row ww-character-row--summary">
                  <div className="ww-character-identity">
                    <CharacterAvatar character={failure} />
                    <div className="ww-character-text">
                      <p className="ww-character-name">
                        <span>{failure.name}</span>
                      </p>
                      <p className="ww-character-meta">
                        {failure.level !== undefined && (
                          <span>
                            {t('level')} {failure.level}
                          </span>
                        )}
                        {update}
                      </p>
                      {failure.error.code !== 'upstream-verification' && failure.error.code !== 'not-loaded' && (
                        <p className="ww-alert">{t(failure.error.code)}</p>
                      )}
                    </div>
                  </div>
                  <p className="ww-character-missing">{t('not-loaded')}</p>
                </li>
              );
            })}
          </ul>
        )}
        {state.busy && (
          <p role="status" className="ww-secondary">
            {t('loading')}
          </p>
        )}
        {retry && (
          <button type="button" onClick={() => characters.updateAll()}>
            {t('retry')}
          </button>
        )}
      </div>
    );
  };
}
