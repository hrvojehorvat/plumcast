import { useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { SpatialNavigationRoot } from 'react-tv-space-navigation';
import { proxyAccess } from '../data/net';
import { Button } from './Button';
import { useI18n } from './i18n';
import { LogoMark } from './Logo';
import { Text } from './Text';
import { TextField } from './TextField';
import { themed, useColors } from './theme';

/** Web app: true until this browser has a working access code for the proxy (src/data/net.ts). */
export function useNeedsProxyCode(): boolean {
  return useSyncExternalStore(proxyAccess.subscribe, proxyAccess.needsCode, proxyAccess.needsCode);
}

/** Asks once for the proxy's access code; the app opens as soon as the proxy accepts it. */
export function ProxyCodeScreen() {
  const { t } = useI18n();
  const colors = useColors();
  const styles = useStyles();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'wrong' | 'offline' | null>(null);

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    const result = await proxyAccess.tryCode(code);
    setBusy(false);
    if (result !== 'ok') setProblem(result);
  };

  return (
    <SpatialNavigationRoot>
      <View style={styles.page}>
        <View style={styles.card}>
          <LogoMark size={48} />
          <Text weight="bold" size={24}>
            {t('proxy.title')}
          </Text>
          <Text color={colors.textMuted}>{t('proxy.text')}</Text>
          <TextField
            label={t('proxy.code')}
            secureTextEntry
            value={code}
            onChangeText={setCode}
            error={problem ? t(problem === 'wrong' ? 'proxy.wrong' : 'proxy.offline') : null}
          />
          <Button variant="primary" icon="check" label={t('proxy.continue')} onPress={() => void submit()} busy={busy} disabled={!code.trim()} />
        </View>
      </View>
    </SpatialNavigationRoot>
  );
}

const useStyles = themed((colors) => ({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg },
  card: { width: '100%', maxWidth: 420, gap: 16 },
}));
