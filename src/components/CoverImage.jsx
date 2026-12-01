import { useCoverSrc } from '../hooks/useCoverSrc';

/**
 * An entry's cover as an <img> (web cover or stored custom cover), or
 * `fallback` while it loads / when there is none. Extra props go to the <img>.
 */
export default function CoverImage({ item, active = true, fallback = null, ...imgProps }) {
  const src = useCoverSrc(item, active);
  return src ? <img src={src} alt="" {...imgProps} /> : fallback;
}
