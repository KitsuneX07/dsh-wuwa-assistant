import type * as React from 'react';
import { coreSkillTypes, createCharacterAvatar, createEquipmentIcon, elements } from './character-display.tsx';
import { listView, panelRow, sortedCharacters } from './character-list-state.ts';
import type { CharacterSort, PanelSelection } from './character-list-state.ts';
import { createCharacterPanel } from './character-panel.tsx';
import { characterScores } from './character-scores.ts';
import type { CharactersStore } from './characters.ts';
import { peekCachedImage, warmImage } from './image-cache.ts';
import type { Translate } from './locales.ts';
import { portraitFace } from './portrait-crops.ts';
import { portraitUrl } from './portrait-index.ts';
import type { PortraitIndexStore } from './portrait-index.ts';
import { motionAllowed, overlaps, playPortraitMotion, rectBox } from './portrait-transition.ts';
import type { MotionRequest, PortraitMotion, PortraitPose } from './portrait-transition.ts';
import type { ThemeStore } from './theme-store.ts';
import controls from './controls.css';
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
    const { showEchoScores } = useSyncExternalStore(preferences.subscribe, preferences.getSnapshot);
    const portraitIndex = useSyncExternalStore(portraits.subscribe, portraits.getSnapshot);
    const { role, rows, hint, status, upstreamCode, retry } = listView(state);
    const [selection, setSelection] = useState<PanelSelection>();
    const [manualSort, setManualSort] = useState<{
      showEchoScores: boolean;
      sort: CharacterSort;
      descending: boolean;
    }>();
    if (manualSort && manualSort.showEchoScores !== showEchoScores) setManualSort(undefined);
    const sort = manualSort?.sort ?? (showEchoScores ? 'score' : 'element');
    const descending = manualSort?.descending ?? sort === 'score';
    const scroller = useRef<HTMLDivElement>(null);
    /** Where the list stood, and which binding it stood in, when the panel took over the scroller. */
    const listPlace = useRef<{ epoch: number; top: number; left: number; id: number } | undefined>(undefined);
    /** The overlay layer at the scroller's top-left corner; the portrait transition draws into it. */
    const layer = useRef<HTMLDivElement>(null);
    /** The running portrait transition; there is never more than one. */
    const motion = useRef<PortraitMotion | undefined>(undefined);
    /** The transition the next layout of the other view plays, measured before the views swap. */
    const pendingMotion = useRef<{ toPanel: boolean; request: MotionRequest } | undefined>(undefined);
    const open = panelRow(rows, selection, state.bindingEpoch);
    const panelOpen = open !== undefined;
    const entries = panelOpen ? [] : sortedCharacters(rows, sort, descending, t('sortLanguage'), portraitIndex.catalog);
    const directionLabel = t(descending ? 'sortAscending' : 'sortDescending');
    const updateOne = t('updateOne');
    const openPanel = t('openCharacterPanel');

    useEffect(() => {
      characters.ensure();
      portraits.ensure();
    }, []);

    // Leaving the tab mid-transition removes the overlay with the view it belonged to.
    useEffect(() => () => motion.current?.cancel(), []);

    /** Start the panel portrait before the row is clicked, so the cache is already warm. */
    function prefetchPortrait(id: number, name: string | undefined): void {
      if (!name || !portraitIndex.catalog || !portraitIndex.version) return;
      const url = portraitUrl(portraitIndex.catalog, id, name);
      if (url) warmImage(url, portraitIndex.version);
    }

    /** The row's avatar and where its crop is drawn, when the row shows the Nanoka art. */
    function avatarOf(id: number): { avatar: HTMLElement; pose: PortraitPose } | undefined {
      const avatar = scroller.current?.querySelector<HTMLElement>(
        `[data-character-id="${id}"] .wuwa-character-avatar--portrait`,
      );
      const image = avatar?.querySelector('img');
      if (!avatar || !image) return undefined;
      return {
        avatar,
        pose: { frame: rectBox(avatar.getBoundingClientRect()), image: rectBox(image.getBoundingClientRect()) },
      };
    }

    /** Stop the running transition, and report where its art stood for the one that takes over. */
    function stopMotion(): { id: number; source: string; pose: PortraitPose } | undefined {
      const running = motion.current;
      if (!running) return undefined;
      const stopped = { id: running.id, source: running.source, pose: running.current() };
      running.cancel();
      return stopped;
    }

    function play(request: MotionRequest, to: PortraitPose, hide: HTMLElement, fade: readonly Element[]) {
      const host = layer.current;
      if (!host) return;
      const running = playPortraitMotion(host, request, to, hide, fade, () => {
        if (motion.current === running) motion.current = undefined;
      });
      motion.current = running;
    }

    // The panel replaces the list in the same scroller: the panel starts at its top, and the
    // list comes back where it stood, in both directions, with focus on the row that opened it.
    // Once the new view is laid out, the art travels between the row's crop and the portrait.
    useLayoutEffect(() => {
      const element = scroller.current;
      if (!element) return;
      const pending = pendingMotion.current;
      pendingMotion.current = undefined;
      // A swap nobody asked for, such as a binding change, ends a running transition at once.
      motion.current?.cancel();
      if (panelOpen) {
        element.scrollTop = 0;
        const portrait = element.querySelector<HTMLImageElement>('img.wuwa-character-portrait');
        const panel = element.querySelector('.wuwa-character-panel');
        if (pending?.toPanel && portrait && panel) {
          const box = rectBox(portrait.getBoundingClientRect());
          play(pending.request, { frame: box, image: box }, portrait, [panel]);
        }
        return;
      }
      const place = listPlace.current;
      listPlace.current = undefined;
      // A roster from another binding keeps its own place, so nothing is restored for it.
      if (!place || place.epoch !== state.bindingEpoch) return;
      element.scrollTop = place.top;
      element.scrollLeft = place.left;
      const opener = element.querySelector<HTMLButtonElement>(`[data-character-id="${place.id}"] .wuwa-character-open`);
      // `preventScroll`: focusing must not scroll the list away from the restored place.
      (opener ?? element.querySelector<HTMLButtonElement>('.wuwa-character-open'))?.focus({ preventScroll: true });
      // The art returns only to a crop the user can see; the rest of the list fades in around it.
      if (!pending || pending.toPanel || pending.request.id !== place.id) return;
      const target = avatarOf(place.id);
      if (!target || !overlaps(target.pose.frame, rectBox(element.getBoundingClientRect()))) return;
      const fade = Array.from(element.children).filter(child => child !== layer.current && child.localName !== 'style');
      play(pending.request, target.pose, target.avatar, fade);
    }, [panelOpen]);

    function show(id: number, portrait: string | undefined) {
      const stopped = stopMotion();
      // Only art already in memory travels, so the panel draws it on its first layout. It leaves
      // from the row's crop, or from wherever a return to this row stopped.
      const source = peekCachedImage(portrait, portraitIndex.version);
      const from = stopped?.id === id ? stopped.pose : avatarOf(id)?.pose;
      pendingMotion.current =
        source && from && motionAllowed() ? { toPanel: true, request: { id, source, from } } : undefined;
      const element = scroller.current;
      listPlace.current = {
        epoch: state.bindingEpoch,
        top: element?.scrollTop ?? 0,
        left: element?.scrollLeft ?? 0,
        id,
      };
      setSelection({ epoch: state.bindingEpoch, id });
    }

    function close() {
      const stopped = stopMotion();
      const element = scroller.current;
      const portrait = element?.querySelector<HTMLImageElement>('img.wuwa-character-portrait');
      const box = portrait ? rectBox(portrait.getBoundingClientRect()) : undefined;
      // The art leaves from wherever an opening stopped, or from the portrait while it is in view.
      const visible = element && box && overlaps(box, rectBox(element.getBoundingClientRect()));
      const from = stopped?.pose ?? (box && visible ? { frame: box, image: box } : undefined);
      const source = stopped?.source ?? portrait?.src;
      pendingMotion.current =
        open && source && from && motionAllowed()
          ? { toPanel: false, request: { id: open.id, source, from } }
          : undefined;
      setSelection(undefined);
    }

    return (
      <div
        className={open ? 'wuwa-characters wuwa-characters--panel' : 'wuwa-characters'}
        aria-busy={state.busy}
        ref={scroller}
      >
        <style>{controls}</style>
        <style>{css}</style>
        <div className="wuwa-portrait-motion" ref={layer} aria-hidden="true" />
        {open ? (
          <CharacterPanel t={t} row={open} back={close} />
        ) : (
          <>
            {role && (
              <div className="wuwa-characters-scope">
                <p className="wuwa-secondary">
                  {role.roleName} · {t('uid')} <bdi>{role.roleId}</bdi>
                </p>
                {rows.length > 0 && (
                  <div className="wuwa-character-sort">
                    <select
                      className="wuwa-picker"
                      aria-label={t('sortCharacters')}
                      value={sort}
                      onChange={event => {
                        const next = event.target.value as CharacterSort;
                        setManualSort({ showEchoScores, sort: next, descending: next === 'score' });
                      }}
                    >
                      <option value="name">{t('sortName')}</option>
                      {showEchoScores && <option value="score">{t('sortScore')}</option>}
                      <option value="element">{t('sortElement')}</option>
                    </select>
                    <button
                      type="button"
                      title={directionLabel}
                      aria-label={directionLabel}
                      onClick={() => setManualSort({ showEchoScores, sort, descending: !descending })}
                    >
                      {descending ? '↓' : '↑'}
                    </button>
                  </div>
                )}
                <button type="button" disabled={state.busy} onClick={() => characters.updateAll()}>
                  {t('updateAll')}
                </button>
              </div>
            )}
            {hint && <p className="wuwa-secondary">{t(hint)}</p>}
            {status && (
              <p className="wuwa-alert" role="alert">
                {t(status)}
                {status !== 'charactersVerification' && upstreamCode != null && ` (${upstreamCode})`}
              </p>
            )}
            {state.cachedAt !== undefined && <p className="wuwa-secondary">{t('charactersCached')}</p>}
            {rows.length > 0 && (
              <ul className="wuwa-character-list">
                {entries.map(({ row: { id, character, failure }, name: displayName }) => {
                  const name = character?.name ?? failure?.name;
                  const portrait =
                    portraitIndex.catalog && name ? portraitUrl(portraitIndex.catalog, id, name) : undefined;
                  const face = portraitFace(id);
                  const update = (
                    <button
                      type="button"
                      className="wuwa-character-action"
                      aria-label={displayName ? `${updateOne} · ${displayName}` : updateOne}
                      disabled={state.busy}
                      onClick={() => characters.updateOne(id)}
                    >
                      {updateOne}
                    </button>
                  );
                  if (character) {
                    const { element, weapon } = character;
                    const scoring =
                      showEchoScores && character.echoes.items.length ? characterScores(character) : undefined;
                    const elementDisplay = Object.hasOwn(elements, element.name) ? elements[element.name] : undefined;
                    const elementLabel = elementDisplay ? t(elementDisplay.label) : element.name;
                    const skills = character.skills.filter(skill => Object.hasOwn(coreSkillTypes, skill.type));
                    return (
                      <li
                        key={character.id}
                        className="wuwa-character-row wuwa-character-row--summary"
                        data-character-id={id}
                        onPointerEnter={() => prefetchPortrait(id, name)}
                        onFocus={() => prefetchPortrait(id, name)}
                      >
                        <div className="wuwa-character-identity">
                          <CharacterAvatar character={character} portrait={portrait} face={face} />
                          <div className="wuwa-character-text">
                            <p className="wuwa-character-name">
                              <button
                                type="button"
                                className="wuwa-character-open"
                                aria-label={`${openPanel} · ${displayName}`}
                                onClick={() => show(id, portrait)}
                              >
                                <span title={displayName}>{displayName}</span>
                              </button>
                              {elementDisplay && (
                                <img
                                  className="wuwa-character-element"
                                  src={elementDisplay.icon}
                                  alt={elementLabel}
                                  title={elementLabel}
                                />
                              )}
                            </p>
                            <p className="wuwa-character-meta">
                              {!elementDisplay && <span>{elementLabel}</span>}
                              <span>
                                {t('level')} {character.level}
                              </span>
                              {update}
                            </p>
                          </div>
                          {scoring && scoring.count > 0 && (
                            <span
                              className="wuwa-character-score"
                              title={`${t('echoesSection')} · ${scoring.grade ? t('echoTotal') : t('echoSubtotal')}`}
                            >
                              {scoring.grade ? (
                                <b data-echo-grade={scoring.grade}>{scoring.grade.toUpperCase()}</b>
                              ) : (
                                <span>{t('echoSubtotal')}</span>
                              )}
                              <strong>{scoring.total.toFixed(2)}</strong>
                            </span>
                          )}
                        </div>
                        {skills.length > 0 && (
                          <ul className="wuwa-character-skills" aria-label={t('characterSkills')}>
                            {skills.map(skill => {
                              const label = t(coreSkillTypes[skill.type]);
                              return (
                                <li key={skill.type} title={`${label} · ${skill.name}`}>
                                  <EquipmentIcon source={skill.iconUrl} label={label} />
                                  <span className="wuwa-character-skill-level" data-level={skill.level}>
                                    {skill.level}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                        {weapon && (
                          <div className="wuwa-character-weapon">
                            <EquipmentIcon source={weapon.iconUrl} />
                            <div className="wuwa-character-text">
                              <p className="wuwa-character-name">{weapon.name}</p>
                              <p className="wuwa-character-meta">
                                <span className="wuwa-character-weapon-level">
                                  {t('level')} {weapon.level}
                                </span>
                                {weapon.resonanceLevel !== undefined && (
                                  <span className="wuwa-character-weapon-rank" data-rank={weapon.resonanceLevel}>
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
                      className="wuwa-character-row wuwa-character-row--summary"
                      data-character-id={id}
                      onPointerEnter={() => prefetchPortrait(id, name)}
                      onFocus={() => prefetchPortrait(id, name)}
                    >
                      <div className="wuwa-character-identity">
                        <CharacterAvatar character={failure} portrait={portrait} face={face} />
                        <div className="wuwa-character-text">
                          <p className="wuwa-character-name">
                            <button
                              type="button"
                              className="wuwa-character-open"
                              aria-label={`${openPanel} · ${displayName}`}
                              onClick={() => show(id, portrait)}
                            >
                              <span title={displayName}>{displayName}</span>
                            </button>
                          </p>
                          <p className="wuwa-character-meta">
                            {failure.level !== undefined && (
                              <span>
                                {t('level')} {failure.level}
                              </span>
                            )}
                            {update}
                          </p>
                          {failure.error.code !== 'upstream-verification' && failure.error.code !== 'not-loaded' && (
                            <p className="wuwa-alert">{t(failure.error.code)}</p>
                          )}
                        </div>
                      </div>
                      <p className="wuwa-character-missing">{t('not-loaded')}</p>
                    </li>
                  );
                })}
              </ul>
            )}
            {state.busy && (
              <p role="status" className="wuwa-secondary">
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
