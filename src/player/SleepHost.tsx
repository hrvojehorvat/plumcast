import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { formatCountdown, parseMinutes, SLEEP_PRESETS, sleepPhase, stepMinutes, typeDigit, type SleepTimer } from '../core/sleepTimer';
import { getPrefs, setPrefs, usePrefs } from '../data/prefs';
import { useI18n } from '../ui/i18n';
import { Icon } from '../ui/Icon';
import { Dialog } from '../ui/Dialog';
import { PickerDialog, type PickerOption } from '../ui/PickerDialog';
import { Text } from '../ui/Text';
import { colors, font, radius } from '../ui/tokens';
import { useTimeFormat } from '../ui/useTimeFormat';
import { playerStyles } from './parts';
import { screenOff } from './screenOff';
import { sleepTimer, sleepUi, useSleepTimer, useSleepUi, type SleepGuide } from './sleep';
import { livePlayer, moviePlayer } from './store';
import { usePlayerKeys } from './usePlayerKeys';

/** Touch phones (no remote, no keyboard): tap instead of "press any button", type minutes in a field. */
const TOUCH = Platform.OS !== 'web' && !Platform.isTV;

/**
 * The sleep timer over the open player (spec .ai/specs/sleep-timer.md): its picker, the custom minutes
 * dialog and, in the last minute, the "Still watching?" card. When the time is up the player closes.
 */
export function SleepHost() {
  const timer = useSleepTimer();
  const { menu, guide } = useSleepUi();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!timer) return;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      if (sleepPhase(timer, at) === 'done') timeUp();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timer]);

  const warning = timer && sleepPhase(timer, now) === 'warning';
  if (menu === 'none' && !warning) return null;
  return (
    <View style={styles.layer} pointerEvents="box-none">
      {menu === 'picker' ? <SleepPicker timer={timer} guide={guide} now={now} /> : null}
      {menu === 'custom' ? <CustomMinutes /> : null}
      {menu === 'permission' ? <AskPermission /> : null}
      {warning ? <StillWatching timer={timer} guide={guide} now={now} /> : null}
    </View>
  );
}

/** How long the player gets to close (and let go of the stream) before the screen goes off. */
const TURN_OFF_AFTER_MS = 800;

/**
 * Time is up: the player closes (a movie keeps its position, as with Back), then the screen turns off (the box
 * goes to standby; with HDMI-CEC the TV follows). Without the permission only the player closes.
 */
function timeUp() {
  sleepTimer.clear();
  sleepUi.close();
  livePlayer.close();
  moviePlayer.close();
  setTimeout(() => screenOff.turnOff(), TURN_OFF_AFTER_MS);
}

/**
 * A timer was just set: the first time, ask whether it may turn the TV off too (only where Android has that
 * screen and the permission isn't on yet). Otherwise the dialogs close.
 */
function timerSet() {
  if (!getPrefs().sleepAdminAsked && screenOff.canAsk() && !screenOff.isAllowed()) sleepUi.open('permission');
  else sleepUi.close();
}

function choiceId(timer: SleepTimer | null): string {
  if (!timer) return 'off';
  if (timer.choice.kind === 'programme') return 'programme';
  return (SLEEP_PRESETS as readonly number[]).includes(timer.choice.minutes) ? String(timer.choice.minutes) : 'custom';
}

function SleepPicker({ timer, guide, now }: { timer: SleepTimer | null; guide: SleepGuide | null; now: number }) {
  const { t } = useI18n();
  const time = useTimeFormat();
  const { sleepCustomMinutes } = usePrefs();
  const options: PickerOption[] = [
    { id: 'off', label: t('sleep.off') },
    ...SLEEP_PRESETS.map((n) => ({ id: String(n), label: t('sleep.minutes', { n }) })),
    { id: 'custom', label: t('sleep.custom'), detail: t('sleep.minutes', { n: sleepCustomMinutes }) },
    ...(guide && guide.nowEnd > now ? [{ id: 'programme', label: t('sleep.programme'), detail: t('sleep.until', { time: time(guide.nowEnd) }) }] : []),
  ];
  const title = timer ? `${t('sleep.title')} · ${t('sleep.left', { time: formatCountdown(timer.endsAt - now) })}` : t('sleep.title');

  const pick = (id: string) => {
    if (id === 'custom') return sleepUi.open('custom');
    if (id === 'off') sleepTimer.clear();
    else if (id === 'programme') sleepTimer.start({ kind: 'programme' }, guide?.nowEnd ?? null);
    else sleepTimer.start({ kind: 'minutes', minutes: Number(id) });
    if (id === 'off') sleepUi.close();
    else timerSet();
  };

  return <PickerDialog title={title} options={options} value={choiceId(timer)} onPick={pick} onClose={sleepUi.close} />;
}

/** Custom minutes: ▲▼ step, digits type (remote or keyboard), OK starts; phones type into a field. */
function CustomMinutes() {
  const { t } = useI18n();
  const [minutes, setMinutes] = useState(() => getPrefs().sleepCustomMinutes);
  const [fresh, setFresh] = useState(true);
  const [focus, setFocus] = useState<'start' | 'cancel'>('start');

  const start = () => {
    void setPrefs({ sleepCustomMinutes: minutes });
    sleepTimer.start({ kind: 'minutes', minutes });
    timerSet();
  };
  const step = (direction: 'up' | 'down') => {
    setMinutes((m) => stepMinutes(m, direction));
    setFresh(true);
  };

  usePlayerKeys((key) => {
    if (key === 'back') sleepUi.close();
    else if (key === 'up' || key === 'down') step(key);
    else if (key === 'left') setFocus('start');
    else if (key === 'right') setFocus('cancel');
    else if (key === 'select') (focus === 'start' ? start : sleepUi.close)();
    else if (key.startsWith('digit')) {
      setMinutes((m) => typeDigit(m, fresh, key.slice(5)));
      setFresh(false);
    }
  });

  return (
    <View style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={sleepUi.close} accessibilityLabel={t('common.cancel')} />
      <View style={styles.card} accessibilityViewIsModal>
        <Text size={20} weight="bold">{t('sleep.customTitle')}</Text>
        <View style={styles.stepper}>
          <Pressable accessibilityLabel="−" onPress={() => step('down')} style={styles.round} focusable={false}>
            <Icon name="minus" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.value}>
            {TOUCH ? (
              <TextInput
                value={String(minutes)}
                onChangeText={(text) => {
                  const n = parseMinutes(text);
                  if (n !== null) setMinutes(n);
                }}
                keyboardType="number-pad"
                maxLength={3}
                selectTextOnFocus
                style={styles.input}
              />
            ) : (
              <Text size={44} weight="bold">{minutes}</Text>
            )}
            <Text size={14} color={colors.textMuted}>{t('sleep.minutesUnit')}</Text>
          </View>
          <Pressable accessibilityLabel="+" onPress={() => step('up')} style={styles.round} focusable={false}>
            <Icon name="plus" size={22} color={colors.text} />
          </Pressable>
        </View>
        <View style={styles.buttons}>
          <Pressable focusable={false} onPress={start} style={[styles.button, styles.primary, !TOUCH && focus === 'start' && styles.focused]}>
            <Icon name="moon" size={18} color="#ffffff" />
            <Text weight="semibold" size={15} color="#ffffff">{t('sleep.start')}</Text>
          </Pressable>
          <Pressable focusable={false} onPress={sleepUi.close} style={[styles.button, styles.secondary, !TOUCH && focus === 'cancel' && styles.focused]}>
            <Text weight="semibold" size={15}>{t('common.cancel')}</Text>
          </Pressable>
        </View>
        {TOUCH ? null : <Text size={12} color={colors.textFaint}>{t('sleep.customKeys')}</Text>}
      </View>
    </View>
  );
}

/** Asked once, after the first timer: Android's own permission screen follows "Allow". */
function AskPermission() {
  const { t } = useI18n();
  const answer = (allow: boolean) => {
    void setPrefs({ sleepAdminAsked: true });
    sleepUi.close();
    if (allow) screenOff.askToAllow();
  };
  return (
    <Dialog
      onClose={() => answer(false)}
      actions={[
        { label: t('sleep.allow'), icon: 'moon', primary: true, onPress: () => answer(true) },
        { label: t('sleep.notNow'), onPress: () => answer(false) },
      ]}
    >
      <Text size={20} weight="bold">{t('sleep.permissionTitle')}</Text>
      <Text size={15} color={colors.textSoft} style={styles.text}>{t('sleep.permissionText')}</Text>
    </Dialog>
  );
}

/** The last minute: any key (Back too) or a tap keeps watching for the same period again, and does nothing else. */
function StillWatching({ timer, guide, now }: { timer: SleepTimer; guide: SleepGuide | null; now: number }) {
  const { t } = useI18n();
  const next = timer.choice.kind === 'programme' ? guide?.next ?? null : null;
  const keep = () => sleepTimer.extend(next?.end ?? null);
  usePlayerKeys(keep);

  const minutes = timer.choice.kind === 'minutes' ? timer.choice.minutes : 30;
  const hint = next
    ? t(TOUCH ? 'sleep.keepProgrammeTouch' : 'sleep.keepProgramme', { title: next.title })
    : t(TOUCH ? 'sleep.keepMinutesTouch' : 'sleep.keepMinutes', { n: minutes });

  return (
    <Pressable style={[playerStyles.center, styles.dim]} onPress={keep} focusable={false} accessibilityRole="button" accessibilityLabel={hint}>
      <View style={[playerStyles.errorCard, styles.solid]}>
        <Icon name="moon" size={28} color={colors.accentLight} />
        <Text weight="semibold" size={16} color={colors.textMuted} style={playerStyles.centerText}>{t('sleep.stillWatching')}</Text>
        <Text weight="bold" size={24} style={[playerStyles.centerText, styles.countdown]}>{t('sleep.turnsOffIn', { time: formatCountdown(timer.endsAt - now) })}</Text>
        <Text size={15} color={colors.textSoft} style={playerStyles.centerText}>{hint}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  text: { lineHeight: 22 },
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 120 },
  dim: { backgroundColor: 'rgba(6,4,10,0.72)' },
  solid: { backgroundColor: colors.bgRaised },
  countdown: { fontVariant: ['tabular-nums'], lineHeight: 32 },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(6,4,10,0.72)' },
  card: { width: '100%', maxWidth: 460, padding: 24, gap: 14, alignItems: 'center', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bgRaised },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.glassStrong },
  value: { minWidth: 120, alignItems: 'center' },
  input: { minWidth: 100, textAlign: 'center', color: colors.text, fontFamily: font.bold, fontSize: 40, padding: 0 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  button: { height: 46, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.pill, borderWidth: 2, borderColor: 'transparent' },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.glassStrong },
  focused: { borderColor: colors.focusRing },
});
