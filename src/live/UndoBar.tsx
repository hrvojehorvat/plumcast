import type { Ref } from 'react';
import { View } from 'react-native';
import { SpatialNavigationView, type SpatialNavigationNodeRef } from 'react-tv-space-navigation';
import { Button } from '../ui/Button';
import { useI18n } from '../ui/i18n';
import { Text } from '../ui/Text';
import { themed, useColors } from '../ui/theme';

/** One line under the edit buttons: the hint, or "<channel> removed" with Undo for a few seconds. */
export function UndoBar({
  removedName,
  hint,
  onUndo,
  focusRef,
  onFocus,
  onBlur,
}: {
  /** Null: shows the hint instead. */
  removedName: string | null;
  /** Shown when nothing was just removed. */
  hint: string;
  onUndo: () => void;
  focusRef?: Ref<SpatialNavigationNodeRef>;
  onFocus?: () => void;
  onBlur?: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    // Always mounted (the Undo button comes and goes inside it), so the remote's order keeps the bar
    // between the edit buttons and the list: a button mounted later would be registered after the list.
    <SpatialNavigationView direction="horizontal" style={styles.bar}>
      <View style={styles.inner} accessibilityLiveRegion="polite">
        {removedName ? (
          <>
            <Text size={12} color={colors.textSoft} numberOfLines={1} style={styles.text}>{t('live.removed', { name: removedName })}</Text>
            <Button compact icon="undo" label={t('common.undo')} focusRef={focusRef} onPress={onUndo} onFocus={onFocus} onBlur={onBlur} />
          </>
        ) : (
          <Text size={12} color={colors.textFaint} numberOfLines={1} style={styles.text}>{hint}</Text>
        )}
      </View>
    </SpatialNavigationView>
  );
}

const useStyles = themed(() => ({
  bar: { height: 40 },
  inner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { flex: 1, minWidth: 0 },
}));
