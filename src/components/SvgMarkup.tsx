import type { DimensionValue } from 'react-native';
import { SvgXml } from 'react-native-svg';

interface Props {
  /** An SVG document. */
  readonly xml: string;
  /** Its width and height. */
  readonly size: DimensionValue;
}

/**
 * Draws `xml`. Without `override`, `SvgXml` passes on all its props, and the
 * web writes the whole markup into the page a second time, as an attribute.
 */
export const SvgMarkup = ({ xml, size }: Props) => (
  <SvgXml xml={xml} override={{ width: size, height: size }} />
);
