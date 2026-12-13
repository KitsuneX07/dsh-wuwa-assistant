import type * as React from 'react';
import { createCharacterList } from './character-list.tsx';
import { CHARACTERS_TAB_ID, CHARACTERS_TAB_KIND, createCharacters } from './characters.ts';
import { createConnection } from './connection.ts';
import { disposeImageCache } from './image-cache.ts';
import { createPane } from './pane.tsx';
import { COMBAT_TAB } from '../shared/combat/editor.ts';
import { createCombatPanel } from './combat/panel.tsx';
import { createPortraitIndex } from './portrait-index.ts';
import { words } from './locales.ts';
import type { Translate } from './locales.ts';
import { createSettings } from './settings.tsx';
import { createThemeStore } from './theme-store.ts';
import type { ThemeService } from './theme-store.ts';
import { createShellWallpaper } from './theme-ui.tsx';

type Dispose = () => void;

interface ClientContext {
  effect(setup: () => Dispose): void;
  theme: ThemeService;
  locale: {
    register(namespace: string, dictionaries: typeof words): Dispose;
    bind(namespace: string): Translate;
  };
  sidebarRightTabs: {
    register(definition: {
      id: string;
      kind: string;
      title: () => string;
      guide?: { id: string; order: number; title: () => string; description: () => string }[];
    }): Dispose;
  };
  slots: {
    inject(name: string, register: () => Dispose): void;
    register<Props>(
      options: {
        name: string;
        key?: string;
        id?: string;
        locale?: string;
        order?: number;
        label?: () => string;
      },
      component: React.ComponentType<Props>,
    ): Dispose;
  };
}

interface ClientModule {
  inject: string[];
  apply(ctx: ClientContext): void;
}

declare global {
  interface Window {
    __ModuleLoader__: {
      load(module: { id: string; factory(require: (name: 'react') => typeof React): ClientModule }): void;
    };
  }
}

const namespace = 'wutheringWaves';
const slot = 'sidebar.right.pane.tab';
const id = '@kitsunex07/dsh-wuwa-assistant/daily';
const shellSlot = 'shell.overlay';
const settingsSlot = 'settings.section';

window.__ModuleLoader__.load({
  id: '@kitsunex07/dsh-wuwa-assistant',
  factory(require) {
    const React = require('react');
    const connection = createConnection();
    const Pane = createPane(React, connection);
    return {
      inject: ['slots', 'sidebarRightTabs', 'locale', 'theme'],
      apply(ctx) {
        const theme = createThemeStore(ctx.theme);
        const characters = createCharacters(connection);
        const portraits = createPortraitIndex();
        const CharacterList = createCharacterList(React, characters, theme, portraits);
        const CombatPanel = createCombatPanel(React, portraits, connection);
        ctx.effect(() => theme.dispose);
        ctx.effect(() => connection.dispose);
        ctx.effect(() => characters.dispose);
        ctx.effect(() => portraits.dispose);
        ctx.effect(() => disposeImageCache);
        const ShellWallpaper = createShellWallpaper(React, theme);
        const Settings = createSettings(React, connection, theme);
        ctx.effect(() => ctx.locale.register(namespace, words));
        const t = ctx.locale.bind(namespace);
        const title = () => t('title');
        ctx.effect(() =>
          ctx.sidebarRightTabs.register({
            id,
            kind: 'wuthering-waves',
            title,
            guide: [{ id, order: 50, title, description: () => t('panelDescription') }],
          }),
        );
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, key: id, locale: namespace }, Pane));
        ctx.slots.inject('sidebar.right.pane.tab.title', () =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: id, locale: namespace }, () => t('title')),
        );
        // The resonator list opens from the daily pane; it stays off the guide so no guide description is lost.
        ctx.effect(() =>
          ctx.sidebarRightTabs.register({
            id: CHARACTERS_TAB_ID,
            kind: CHARACTERS_TAB_KIND,
            title: () => t('charactersTitle'),
          }),
        );
        ctx.slots.inject(slot, () =>
          ctx.slots.register({ name: slot, key: CHARACTERS_TAB_ID, locale: namespace }, CharacterList),
        );
        ctx.slots.inject('sidebar.right.pane.tab.title', () =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: CHARACTERS_TAB_ID, locale: namespace }, () =>
            t('charactersTitle'),
          ),
        );
        const combatId = '@kitsunex07/dsh-wuwa-assistant/combat';
        const combatTitle = () => t('combatTitle');
        ctx.effect(() => ctx.sidebarRightTabs.register({ id: combatId, kind: COMBAT_TAB, title: combatTitle }));
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, key: combatId, locale: namespace }, CombatPanel));
        ctx.slots.inject('sidebar.right.pane.tab.title', () =>
          ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: combatId, locale: namespace }, combatTitle),
        );
        ctx.slots.inject(shellSlot, () => ctx.slots.register({ name: shellSlot, id: namespace }, ShellWallpaper));
        ctx.slots.inject(settingsSlot, () =>
          ctx.slots.register(
            { name: settingsSlot, id: 'wuthering-waves', order: 40, label: title, locale: namespace },
            Settings,
          ),
        );
      },
    };
  },
});
