import type * as React from 'react';
import { createPane } from './pane.tsx';
import type { PaneProps } from './pane.tsx';
import { words } from './locales.ts';
import type { Translate } from './locales.ts';

type Dispose = () => void;

interface ClientContext {
  effect(setup: () => Dispose): void;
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
    register(options: { name: string; key: string; locale: string }, pane: React.ComponentType<PaneProps>): Dispose;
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

window.__ModuleLoader__.load({
  id: '@local/ww-plugin',
  factory(require) {
    const Pane = createPane(require('react'));
    return {
      inject: ['slots', 'sidebarRightTabs', 'locale'],
      apply(ctx) {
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
      },
    };
  },
});
