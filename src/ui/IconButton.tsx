import type { Ref } from 'react';
import { View } from 'react-native';
import type { SpatialNavigationNodeRef } from 'react-tv-space-navigation';
import { Focusable } from './Focusable';
import { Icon, type IconName } from './Icon';
import { radius } from './tokens';
import { themed, useColors } from './theme';

/** Round icon-only button (remote, mouse and touch). */
export function IconButton({
  icon,
  label,
  onPress,
  disabled,
  active,
  focusRef,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
  /** Lets the screen move the remote focus here. */
  focusRef?: Ref<SpatialNavigationNodeRef>;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Focusable accessibilityLabel={label} onSelect={disabled ? undefined : onPress} focusRef={focusRef}>
      {({ isFocused }) => (
        <View style={[styles.button, active && styles.active, isFocused && styles.focused, disabled && styles.disabled]}>
          <Icon name={icon} size={18} color={active ? colors.accentLight : colors.text} />
        </View>
      )}
    </Focusable>
  );
}

const useStyles = themed((colors) => ({
  button: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: colors.glassStrong,
  },
  active: { backgroundColor: colors.accentSoft },
  focused: { borderColor: colors.focusRing },
  disabled: { opacity: 0.35 },
}));
