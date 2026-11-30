import { View } from 'react-native';
import { SpatialNavigationView } from 'react-tv-space-navigation';
import { Focusable } from './Focusable';
import { Text } from './Text';
import { radius } from './tokens';
import { themed, useColors } from './theme';

type Props<T extends string> = {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Smaller, for the narrow TV side column. */
  compact?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  /** Greyed out and left out of the remote's focus (its parent setting is off). */
  disabled?: boolean;
};

/** A row of exclusive choices (Xtream / M3U link / M3U file). */
export function Segmented<T extends string>({ options, value, onChange, compact, onFocus, onBlur, disabled }: Props<T>) {
  const colors = useColors();
  const styles = useStyles();
  if (disabled) {
    return (
      <View style={[compact ? { ...styles.row, ...styles.rowCompact } : styles.row, styles.disabled]} accessibilityState={{ disabled: true }}>
        {options.map((option) => (
          <View key={option.value} style={[styles.item, compact && styles.itemCompact, option.value === value && styles.selected]}>
            <Text weight="semibold" size={compact ? 12 : 14} color={colors.textMuted}>{option.label}</Text>
          </View>
        ))}
      </View>
    );
  }
  return (
    <SpatialNavigationView direction="horizontal" style={compact ? { ...styles.row, ...styles.rowCompact } : styles.row}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Focusable key={option.value} accessibilityLabel={option.label} onSelect={() => onChange(option.value)} onFocus={onFocus} onBlur={onBlur}>
            {({ isFocused }) => (
              <View style={[styles.item, compact && styles.itemCompact, selected && styles.selected, isFocused && styles.focused]}>
                <Text weight="semibold" size={compact ? 12 : 14} color={selected ? colors.text : colors.textMuted}>
                  {option.label}
                </Text>
              </View>
            )}
          </Focusable>
        );
      })}
    </SpatialNavigationView>
  );
}

const useStyles = themed((colors) => ({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 4, alignSelf: 'flex-start', borderRadius: radius.pill, backgroundColor: colors.glass },
  item: { height: 38, paddingHorizontal: 16, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 2, borderColor: 'transparent' },
  rowCompact: { gap: 2, padding: 3 },
  itemCompact: { height: 30, paddingHorizontal: 10 },
  selected: { backgroundColor: colors.accentSoft },
  focused: { borderColor: colors.focusRing },
  disabled: { opacity: 0.4 },
}));
