import { Dialog } from '../ui/Dialog';
import { useI18n } from '../ui/i18n';
import { Text } from '../ui/Text';
import { useColors } from '../ui/theme';

/** "Remove every channel from …?" before Clear all (it has no Undo). */
export function ClearAllDialog({ listName, onCancel, onClear }: { listName: string; onCancel: () => void; onClear: () => void }) {
  const colors = useColors();
  const { t } = useI18n();
  return (
    <Dialog
      onClose={onCancel}
      actions={[
        { label: t('common.cancel'), onPress: onCancel },
        { label: t('live.clearAll'), icon: 'trash', onPress: onClear },
      ]}
    >
      <Text weight="semibold" size={18}>{t('live.clearConfirm', { list: listName })}</Text>
      <Text size={14} color={colors.textSoft}>{t('live.clearConfirmNote')}</Text>
    </Dialog>
  );
}
