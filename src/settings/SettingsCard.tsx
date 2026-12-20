import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon, type IconName } from '../ui/Icon';
import { Text } from '../ui/Text';
import { radius } from '../ui/tokens';
import { themed, useColors } from '../ui/theme';

/** One group of settings on the Settings page: a glass box with an icon and a heading. */
export function SettingsCard({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Icon name={icon} size={20} color={colors.accentLight} />
        <Text weight="bold" size={18} accessibilityRole="header">{title}</Text>
      </View>
      {children}
    </View>
  );
}

const useStyles = themed((colors) => ({
  card: { gap: 18, maxWidth: 760, padding: 20, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgRaised },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
}));
