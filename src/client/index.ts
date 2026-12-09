import type * as React from 'react';
import { createPane } from './pane.tsx';
import { words } from './locales.ts';
import type { Translate } from './locales.ts';
import { createThemeStore } from './theme-store.ts';
import type { ThemeService } from './theme-store.ts';
import { createThemeViews } from './theme-ui.tsx';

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
      guide: { id: string; order: number; title: () => string; description: () => string }[];
    }): Dispose;
  };
  slots: {
    inject(name: string, register: () => Dispose): void;
    register<Props>(
      options: { name: string; key?: string; id?: string; locale?: string; order?: number },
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
const id = '@local/ww-plugin/daily';
const shellSlot = 'shell.overlay';
const appearanceSlot = 'settings.general.item';

window.__ModuleLoader__.load({
  id: '@local/ww-plugin',
  factory(require) {
    const React = require('react');
    const Pane = createPane(React);
    return {
      inject: ['slots', 'sidebarRightTabs', 'locale', 'theme'],
      apply(ctx) {
        const theme = createThemeStore(ctx.theme);
        ctx.effect(() => theme.dispose);
        const views = createThemeViews(React, theme);
        ctx.effect(() => ctx.locale.register(namespace, words));
        const t = ctx.locale.bind(namespace);
        const title = () => t('title');
        ctx.effect(() =>
          ctx.sidebarRightTabs.register({
            id,
            kind: 'wuthering-waves',
            title,
            guide: [{ id, order: 50, title, description: () => t('daily') }],
          }),
        );
        ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, key: id, locale: namespace }, Pane));
        ctx.slots.inject(shellSlot, () => ctx.slots.register({ name: shellSlot, id: namespace }, views.ShellWallpaper));
        ctx.slots.inject(appearanceSlot, () =>
          ctx.slots.register(
            { name: appearanceSlot, id: namespace, order: 10.5, locale: namespace },
            views.ThemeControls,
          ),
        );
      },
    };
  },
});
