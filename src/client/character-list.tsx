import type * as React from 'react';
import { coreSkillTypes, createCharacterAvatar, createEquipmentIcon, elements } from './character-display.tsx';
import { listView, panelRow } from './character-list-state.ts';
import type { PanelSelection } from './character-list-state.ts';
import { createCharacterPanel } from './character-panel.tsx';
import type { CharactersStore } from './characters.ts';
import { warmImage } from './image-cache.ts';
import type { Translate } from './locales.ts';
import { portraitFace } from './portrait-crops.ts';
import { portraitUrl } from './portrait-index.ts';
import type { PortraitIndexStore } from './portrait-index.ts';
import type { ThemeStore } from './theme-store.ts';
import css from './character-list.css';

type ReactRuntime = typeof React;

export interface CharacterListProps {
  t: Translate;
}

/**
 * Resonator list for the bound game role, and the panel of the resonator the user opens from it.
 *
 * Opening the tab never requests character details: rows without saved details read as not
 * fetched until the user runs "update all" or a single row's update action. The panel reads the
 * same state, so entering it and going back request nothing either.
 */
export function createCharacterList(
  React: ReactRuntime,
  characters: CharactersStore,
  preferences: ThemeStore,
  portraits: PortraitIndexStore,
): React.ComponentType<CharacterListProps> {
  const { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } = React;
  const CharacterAvatar = createCharacterAvatar(React);
  const EquipmentIcon = createEquipmentIcon(React);
  const CharacterPanel = createCharacterPanel(React, characters, preferences, portraits);

  return function CharacterList({ t }: CharacterListProps) {
    const state = useSyncExternalStore(characters.subscribe, characters.getSnapshot);
    const portraitIndex = useSyncExternalStore(portraits.subscribe, portraits.getSnapshot);
    const { role, rows, hint, status, upstreamCode, retry } = listView(state);
    const [selection, setSelection] = useState<PanelSelection>();
    const scroller = useRef<HTMLDivElement>(null);
    /** Where the list stood, and which binding it stood in, when the panel took over the scroller. */
    const listPlace = useRef<{ epoch: number; top: number; left: number; id: number } | undefined>(undefined);
    const open = panelRow(rows, selection, state.bindingEpoch);
    const panelOpen = open !== undefined;
    const updateOne = t('updateOne');
    const openPanel = t('openCharacterPanel');

    useEffect(() => {
      characters.ensure();
      portraits.ensure();
    }, []);

    /** Start the panel portrait before the row is clicked, so the cache is already warm. */
    function prefetchPortrait(id: number, name: string | undefined): void {
      if (!name || !portraitIndex.catalog || !portraitIndex.version) return;
      const url = portraitUrl(portraitIndex.catalog, id, name);
      if (url) warmImage(url, portraitIndex.version);
    }

    // The panel replaces the list in the same scroller: the panel starts at its top, and the
    // list comes back where it stood, in both directions, with focus on the row that opened it.
    useLayoutEffect(() => {
      const element = scroller.current;
      if (!element) return;
      if (panelOpen) {
        element.scrollTop = 0;
        return;
      }
      const place = listPlace.current;
      listPlace.current = undefined;
      // A roster from another binding keeps its own place, so nothing is restored for it.
      if (!place || place.epoch !== state.bindingEpoch) return;
      element.scrollTop = place.top;
      element.scrollLeft = place.left;
      const opener = element.querySelector<HTMLButtonElement>(`[data-character-id="${place.id}"] .ww-character-open`);
      // `preventScroll`: focusing must not scroll the list away from the restored place.
      (opener ?? element.querySelector<HTMLButtonElement>('.ww-character-open'))?.focus({ preventScroll: true });
    }, [panelOpen]);

    function show(id: number) {
      const element = scroller.current;
      listPlace.current = {
        epoch: state.bindingEpoch,
        top: element?.scrollTop ?? 0,
        left: element?.scrollLeft ?? 0,
        id,
      };
      setSelection({ epoch: state.bindingEpoch, id });
    }

    return (
      <div
        className={open ? 'ww-characters ww-characters--panel' : 'ww-characters'}
        aria-busy={state.busy}
        ref={scroller}
      >
        <style>{css}</style>
        {open ? (
          <CharacterPanel t={t} row={open} back={() => setSelection(undefined)} />
        ) : (
          <>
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
                  const portrait =
                    portraitIndex.catalog && name ? portraitUrl(portraitIndex.catalog, id, name) : undefined;
                  const face = portraitFace(id);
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
                      <li
                        key={character.id}
                        className="ww-character-row ww-character-row--summary"
                        data-character-id={id}
                        onPointerEnter={() => prefetchPortrait(id, name)}
                        onFocus={() => prefetchPortrait(id, name)}
                      >
                        <div className="ww-character-identity">
                          <CharacterAvatar character={character} portrait={portrait} face={face} />
                          <div className="ww-character-text">
                            <p className="ww-character-name">
                              <button
                                type="button"
                                className="ww-character-open"
                                aria-label={`${openPanel} · ${character.name}`}
                                onClick={() => show(id)}
                              >
                                <span title={character.name}>{character.name}</span>
                              </button>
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
                    <li
                      key={`failed-${failure.id}`}
                      className="ww-character-row ww-character-row--summary"
                      data-character-id={id}
                      onPointerEnter={() => prefetchPortrait(id, name)}
                      onFocus={() => prefetchPortrait(id, name)}
                    >
                      <div className="ww-character-identity">
                        <CharacterAvatar character={failure} portrait={portrait} face={face} />
                        <div className="ww-character-text">
                          <p className="ww-character-name">
                            <button
                              type="button"
                              className="ww-character-open"
                              aria-label={`${openPanel} · ${failure.name}`}
                              onClick={() => show(id)}
                            >
                              <span title={failure.name}>{failure.name}</span>
                            </button>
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
          </>
        )}
      </div>
    );
  };
}
