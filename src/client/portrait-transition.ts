/**
 * The shared-element transition between a list avatar and the panel portrait.
 *
 * Both ends show the same Nanoka art. The overlay is a clipping frame with the whole image inside
 * it: the frame travels from the avatar's square to the portrait's box while the image under it
 * grows from the avatar's crop to the portrait's size. Both ends are measured from what the list
 * and the panel draw, so the first and last frames match them exactly.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The visible frame and the whole image under it, in one coordinate space. */
export interface PortraitPose {
  frame: Box;
  image: Box;
}

/** One transition to play: which art moves, and where it leaves from in the viewport. */
export interface MotionRequest {
  id: number;
  source: string;
  from: PortraitPose;
}

export interface PortraitMotion {
  /** The resonator whose art is moving. */
  id: number;
  /** The art the overlay shows. */
  source: string;
  /** Where the overlay stands now, in the viewport. */
  current(): PortraitPose;
  /** Stop at once: remove the overlay and show the hidden end again. */
  cancel(): void;
}

const duration = 300;
const easing = 'cubic-bezier(0.2, 0, 0, 1)';

/** A plain copy of a measured rectangle. */
export function rectBox({ left, top, width, height }: Box): Box {
  return { left, top, width, height };
}

/** A pose measured in the viewport, moved into a layer whose top-left corner sits at `origin`. */
export function relativePose({ frame, image }: PortraitPose, origin: Pick<Box, 'left' | 'top'>): PortraitPose {
  const move = (box: Box): Box => ({ ...box, left: box.left - origin.left, top: box.top - origin.top });
  return { frame: move(frame), image: move(image) };
}

function px({ left, top, width, height }: Box): Keyframe {
  return { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` };
}

/**
 * Keyframes for the frame, in layer coordinates, and for the image, relative to the frame.
 * Both run on the same timing, so at every step the image sits where a straight interpolation
 * of its own pose would put it, and the face never drifts out of the crop.
 */
export function motionKeyframes(from: PortraitPose, to: PortraitPose): { frame: Keyframe[]; image: Keyframe[] } {
  const inner = ({ frame, image }: PortraitPose): Box => ({
    left: image.left - frame.left,
    top: image.top - frame.top,
    width: image.width,
    height: image.height,
  });
  return { frame: [px(from.frame), px(to.frame)], image: [px(inner(from)), px(inner(to))] };
}

/** Whether any part of `box` shows inside `view`. */
export function overlaps(box: Box, view: Box): boolean {
  return (
    box.left < view.left + view.width &&
    box.left + box.width > view.left &&
    box.top < view.top + view.height &&
    box.top + box.height > view.top
  );
}

/** Motion is skipped when the system asks for reduced motion. */
export function motionAllowed(): boolean {
  return !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Fly the art from `request.from` to `to`, both measured in the viewport, inside `layer`.
 * `hide` is the real end of the transition; it stays hidden until the overlay is gone. `fade`
 * fades in alongside. `onEnd` runs once, when the transition finishes or is cancelled.
 */
export function playPortraitMotion(
  layer: HTMLElement,
  request: MotionRequest,
  to: PortraitPose,
  hide: HTMLElement,
  fade: readonly Element[],
  onEnd: () => void,
): PortraitMotion {
  const origin = layer.getBoundingClientRect();
  const keys = motionKeyframes(relativePose(request.from, origin), relativePose(to, origin));
  const frame = document.createElement('div');
  frame.className = 'wuwa-portrait-motion-frame';
  const image = document.createElement('img');
  image.alt = '';
  image.src = request.source;
  frame.append(image);
  layer.append(frame);
  hide.style.visibility = 'hidden';

  const timing: KeyframeAnimationOptions = { duration, easing, fill: 'both' };
  const travel = frame.animate(keys.frame, timing);
  const animations = [
    travel,
    image.animate(keys.image, timing),
    ...fade.map(element => element.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing })),
  ];
  let ended = false;
  function end() {
    if (ended) return;
    ended = true;
    for (const animation of animations) animation.cancel();
    frame.remove();
    hide.style.visibility = '';
    onEnd();
  }
  // Cancelling rejects `finished`; `end` has already run by then.
  travel.finished.then(end, () => {});

  return {
    id: request.id,
    source: request.source,
    current: () => ({ frame: rectBox(frame.getBoundingClientRect()), image: rectBox(image.getBoundingClientRect()) }),
    cancel: end,
  };
}
