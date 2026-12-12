import type { Character, CharacterFailure, Role } from '../shared/protocol.ts';
import { characterScores } from './character-scores.ts';
import { characterThemes } from './character-themes.ts';
import type { CharactersState } from './characters.ts';
import { words } from './locales.ts';
import type { TextKey } from './locales.ts';
import type { PortraitCatalog } from './portrait-index.ts';

/** One roster row: its details when they loaded, otherwise what the roster returned. */
export interface CharacterRow {
  id: number;
  character?: Character;
  failure?: CharacterFailure;
}

/** What the list shows for one store state, decided without React so it can be checked directly. */
export interface ListView {
  /** The bound game role the rows belong to; its line also carries the update-all action. */
  role?: Role;
  /** Rows in roster order, whether or not their details loaded. */
  rows: CharacterRow[];
  /** The one line that stands in for the rows, when there are none to show. */
  hint?: TextKey;
  /** An overall failure, shown beside whatever is still usable. */
  status?: TextKey;
  /** The upstream code behind `status`, when the host reported one. */
  upstreamCode?: number;
  /** Show the retry action; the scope line's refresh is the only other one. */
  retry: boolean;
}

/**
 * Decide what the list shows.
 *
 * Rows keep the roster's order: a character whose details were never requested stays where the
 * roster put it and reads as not fetched, instead of collecting at the end after an update.
 * A real empty roster and an overall failure stay apart: a failed request never reads as
 * "no resonators", and while it is unresolved it shows its own status and retry instead of a
 * binding or empty hint that would explain the state away.
 * @param state - the roster store's state.
 * @returns the ordered rows, the one hint, the failure to report, and whether to offer retry.
 */
export function listView({ view, busy, error }: CharactersState): ListView {
  const connected = view?.connected ? view : undefined;
  const role = connected?.roles.find(item => item.id === connected.selected);
  const characters = connected?.characters ?? [];
  const failures = connected?.failures ?? [];

  const byId = new Map<number, Character>();
  for (const character of characters) byId.set(character.id, character);
  const failureById = new Map<number, CharacterFailure>();
  for (const failure of failures) failureById.set(failure.id, failure);

  const rows: CharacterRow[] = [];
  const seen = new Set<number>();
  for (const id of connected?.order ?? []) {
    if (seen.has(id)) continue;
    const character = byId.get(id);
    const failure = failureById.get(id);
    if (character) rows.push({ id, character });
    else if (failure) rows.push({ id, failure });
    else continue;
    seen.add(id);
  }
  // Rows the roster order does not know, such as a character added since the saved roster.
  for (const character of characters) if (!seen.has(character.id)) rows.push({ id: character.id, character });
  for (const failure of failures) if (!seen.has(failure.id)) rows.push({ id: failure.id, failure });

  const verification = failures.find(failure => failure.error.code === 'upstream-verification')?.error;
  const issue = view?.error ?? verification;
  const status = error ?? issue?.code;
  const failed = status !== undefined;

  let hint: TextKey | undefined;
  if (view && !view.connected) hint = 'connectHint';
  else if (!failed && connected && !role) hint = connected.roles.length ? 'bindHint' : 'empty';
  else if (!failed && role && rows.length === 0 && !busy) hint = 'charactersEmpty';

  return {
    role,
    rows,
    hint,
    status: status === 'upstream-verification' ? 'charactersVerification' : status === 'cancelled' ? undefined : status,
    upstreamCode: error === undefined ? issue?.upstreamCode : undefined,
    retry: !busy && failed && role === undefined,
  };
}

export type CharacterSort = 'name' | 'score' | 'element';

const elementOrder = ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭'];

const englishNames = new Map(characterThemes.map(({ label }) => [words.zh[label], words.en[label]]));
// Use the character's reading where the default pinyin collation picks another pronunciation.
const readings: Record<string, string> = { 长离: '常离', 仇远: '求远' };
const collators = {
  zh: new Intl.Collator('zh-CN-u-co-pinyin'),
  en: new Intl.Collator('en', { sensitivity: 'base' }),
};

export function sortedCharacters(
  rows: CharacterRow[],
  sort: CharacterSort,
  descending: boolean,
  language: string,
  catalog?: PortraitCatalog,
) {
  const locale = language === 'en' ? 'en' : 'zh';
  const compare = collators[locale].compare;
  const direction = descending ? -1 : 1;
  const entries = rows.map(row => {
    const { character, failure, id } = row;
    const original = character?.name ?? failure?.name ?? '';
    const name = catalog?.names.get(id)?.[locale] || (locale === 'en' && englishNames.get(original)) || original;
    let value: number | undefined;
    if (sort === 'element' && character) {
      const index = elementOrder.indexOf(character.element.name);
      if (index >= 0) value = index;
    }
    if (sort === 'score' && character?.echoes.items.length) {
      const scoring = characterScores(character);
      if (scoring.grade) value = scoring.total;
    }
    const sortName = locale === 'zh' && Object.hasOwn(readings, name) ? readings[name] : name;
    return { row, name, sortName, value };
  });
  return entries.sort((a, b) => {
    if (a.value !== b.value) {
      if (a.value === undefined) return 1;
      if (b.value === undefined) return -1;
      return direction * (a.value - b.value);
    }
    return compare(a.sortName, b.sortName) * (sort === 'name' ? direction : 1);
  });
}

/** The roster row the panel was opened for, and the binding change it was opened before. */
export interface PanelSelection {
  /** The store's `bindingEpoch` when the row was opened; any later change closes the panel. */
  epoch: number;
  id: number;
}

/**
 * The row the panel shows, or `undefined` for the list.
 *
 * The selection belongs to the binding it was made in. Every binding change counts, so another
 * account or bound game role never reopens a panel on a resonator that happens to share an id,
 * and switching away and back to the original binding does not reopen it either.
 * @param rows - the rows currently on screen.
 * @param selection - the row the user opened, if any.
 * @param epoch - the store's current binding epoch.
 * @returns the selected row while it still belongs to the roster on screen.
 */
export function panelRow(
  rows: CharacterRow[],
  selection: PanelSelection | undefined,
  epoch: number,
): CharacterRow | undefined {
  if (!selection || selection.epoch !== epoch) return undefined;
  return rows.find(row => row.id === selection.id);
}

/**
 * The avatar image to show, or `undefined` for the name's first character.
 * @param portrait - the character's team portrait.
 * @param failed - the URL that failed to load, if any; only that URL falls back.
 * @returns the portrait to load, or `undefined`.
 */
export function avatarSource(portrait: string | undefined, failed?: string): string | undefined {
  return portrait !== undefined && portrait !== failed ? portrait : undefined;
}
