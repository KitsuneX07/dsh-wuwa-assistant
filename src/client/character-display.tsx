import type * as React from 'react';
import type { Character } from '../shared/protocol.ts';
import aeroIcon from './artwork/elements/aero.webp';
import electroIcon from './artwork/elements/electro.webp';
import fusionIcon from './artwork/elements/fusion.webp';
import glacioIcon from './artwork/elements/glacio.webp';
import havocIcon from './artwork/elements/havoc.webp';
import spectroIcon from './artwork/elements/spectro.webp';
import { avatarSource } from './character-list-state.ts';
import { cachedImage, peekCachedImage } from './image-cache.ts';
import type { TextKey } from './locales.ts';
import { portraitFocus } from './portrait-focus.ts';
import { PORTRAIT_HEIGHT, PORTRAIT_WIDTH, type PortraitFace, portraitWindow } from './portrait-crops.ts';

type ReactRuntime = typeof React;

// KuroBBS uses mainland Chinese names for element and skill categories.
export const elements: Record<string, { icon: string; label: TextKey }> = {
  冷凝: { icon: glacioIcon, label: 'elementGlacio' },
  热熔: { icon: fusionIcon, label: 'elementFusion' },
  导电: { icon: electroIcon, label: 'elementElectro' },
  气动: { icon: aeroIcon, label: 'elementAero' },
  衍射: { icon: spectroIcon, label: 'elementSpectro' },
  湮灭: { icon: havocIcon, label: 'elementHavoc' },
};

export const coreSkillTypes: Record<string, TextKey> = {
  常态攻击: 'skillBasicAttack',
  共鸣技能: 'skillResonance',
  共鸣回路: 'skillForteCircuit',
  共鸣解放: 'skillLiberation',
  变奏技能: 'skillIntro',
};

function initial(name: string): string {
  return String.fromCodePoint(name.codePointAt(0) ?? 0x003f);
}

/** One resonator's avatar: the calibrated Nanoka crop, the legacy team portrait, or the initial. */
export function createCharacterAvatar(React: ReactRuntime) {
  const { useState } = React;

  return function CharacterAvatar({
    character,
    portrait,
    face,
  }: {
    character: Pick<Character, 'id' | 'name' | 'portraitUrl'>;
    /** Nanoka portrait URL; when present, `face` selects the calibrated crop. */
    portrait?: string;
    face?: PortraitFace;
  }) {
    // Only the URL that failed falls back, so a portrait that changes on refresh is tried again.
    const [failed, setFailed] = useState<string>();

    if (portrait && face && portrait !== failed) {
      const frame = 40;
      const view = portraitWindow(face);
      const scale = frame / view.window;
      return (
        <span className="wuwa-character-avatar wuwa-character-avatar--portrait">
          <img
            src={portrait}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            style={{
              width: `${PORTRAIT_WIDTH * scale}px`,
              height: `${PORTRAIT_HEIGHT * scale}px`,
              left: `${frame / 2 - view.x * PORTRAIT_WIDTH * scale}px`,
              top: `${frame / 2 - view.y * PORTRAIT_HEIGHT * scale}px`,
            }}
            onError={() => setFailed(portrait)}
          />
        </span>
      );
    }

    const source = avatarSource(character.portraitUrl, failed);

    if (source === undefined) {
      return (
        <span className="wuwa-character-avatar" aria-hidden="true">
          {initial(character.name)}
        </span>
      );
    }

    // The frame shows the portrait's focus point in its middle, magnified from `object-fit: cover`.
    const focus = portraitFocus(character.id);
    const x = focus.x * 100;
    const y = focus.y * 100;
    return (
      <span className="wuwa-character-avatar">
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

/**
 * The panel's portrait: the index art shown at its own crop and proportions, with no focus,
 * second crop, or filter. Without art, or when the art fails to load, the name's first
 * character stands in; the KuroBBS portrait is never used here. The box takes the art's
 * proportions before it decodes, so the opening transition can measure it at once.
 */
export function createCharacterPortrait(React: ReactRuntime) {
  const { useEffect, useState } = React;

  return function CharacterPortrait({ source, name, version }: { source?: string; name: string; version?: string }) {
    const [failed, setFailed] = useState<string>();
    const [loaded, setLoaded] = useState<{ source: string; url: string }>();
    const memory = peekCachedImage(source, version);
    const image = loaded && loaded.source === source ? loaded.url : memory;

    useEffect(() => {
      if (!source) return;
      let active = true;
      void cachedImage(source, version).then(url => {
        if (active) setLoaded({ source, url });
      });
      return () => {
        active = false;
      };
    }, [source, version]);

    if (!source || source === failed || !image) {
      return (
        <span className="wuwa-character-portrait" aria-hidden="true">
          {initial(name)}
        </span>
      );
    }
    return (
      <img
        className="wuwa-character-portrait"
        src={image}
        alt=""
        width={PORTRAIT_WIDTH}
        height={PORTRAIT_HEIGHT}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(source)}
      />
    );
  };
}

/** A game icon that falls back to a neutral tile when it has no URL or fails to load. */
export function createEquipmentIcon(React: ReactRuntime) {
  const { useState } = React;

  return function EquipmentIcon({ source, label }: { source?: string; label?: string }) {
    const [failed, setFailed] = useState<string>();
    if (!source || source === failed) {
      return (
        <span className="wuwa-character-item-icon" role="img" aria-label={label} aria-hidden={!label}>
          –
        </span>
      );
    }
    return (
      <img
        className="wuwa-character-item-icon"
        src={source}
        alt={label ?? ''}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(source)}
      />
    );
  };
}
