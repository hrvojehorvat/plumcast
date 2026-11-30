import { Text as RNText, type TextProps } from 'react-native';
import { useColors } from './theme';
import { font, type FontWeight } from './tokens';

type Props = TextProps & { weight?: FontWeight; size?: number; color?: string };

/** Inter text. Android ignores fontWeight on custom fonts, so each weight is its own family. */
export function Text({ weight = 'regular', size = 15, color, style, ...rest }: Props) {
  const colors = useColors();
  return <RNText {...rest} style={[{ fontFamily: font[weight], fontSize: size, color: color ?? colors.text }, style]} />;
}
