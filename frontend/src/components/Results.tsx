import { useText } from '../i18n';
import type { Summary } from '../game/summary';
import { describeJudgement } from '../game/words';
import type { Lesson } from '../lib/lessons';
import type { RunOptions } from '../game/session';
import { Button, Dialog, Stars } from './ui';

export function Results({ summary: s, options, lesson, newBest, hasReplay, onAgain, onLoop, onReplay, onNext, onClose }: {
  summary: Summary;
  options: RunOptions;
  lesson: Lesson | null;
  newBest: boolean;
  hasReplay: boolean;
  onAgain: (change: Partial<RunOptions>) => void;
  onLoop: (bar: number) => void;
  onReplay: () => void;
  onNext: (() => void) | null;
  onClose: () => void;
}) {
  const { t, lang } = useText();
  const waited = options.mode === 'wait';
  const speed = Math.round(options.speed * 100);
  const need = lesson?.pass;
  const enough = need ? s.accuracy >= need.accuracy : s.accuracy >= 0.8;
  const passed = !waited && !options.range && enough && (!need || options.speed >= need.speed - 0.001);
  const ms = Math.round(Math.abs(s.offset ?? 0) * 100) * 10;
  const title = waited ? t('app.done') : passed ? t('result.passed') : enough ? t('app.done') : s.accuracy >= 0.5 ? t('result.almost') : t('result.keep');
  const faster = Math.min(100, speed + 10);
  const slower = Math.max(40, speed - 10);

  return (
    <Dialog title={t('result.title')} onClose={onClose}>
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-3xl font-extrabold tracking-tight">{title}</h2>
        {!waited && <span className="text-2xl"><Stars n={s.stars} /></span>}
      </div>
      {newBest && <p className="mt-1 font-bold text-amber">{t('result.newBest')}</p>}
      {waited ? (
        <p className="mt-3 text-lg text-soft">{t('result.waitDone', { right: s.right, total: s.total })}</p>
      ) : (
        <>
          <dl className="mt-5 grid grid-cols-3 gap-3">
            {[
              [t('result.accuracy'), `${Math.round(s.accuracy * 100)}%`],
              [t('result.streak'), String(s.bestStreak)],
              [t('lesson.speed'), `${speed}%`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-raised p-3">
                <dt className="text-xs font-medium text-soft">{k}</dt>
                <dd className="mt-1 font-mono text-2xl font-bold">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-soft">
            {t('result.counts', { right: s.right, off: s.counts.early + s.counts.late, wrong: s.counts.wrong, missed: s.counts.missed })}
            {s.counts.extra > 0 && ` · ${t('result.extra', { n: s.counts.extra })}`}
          </p>
          <div className="mt-4 space-y-3 rounded-xl border border-edge p-4 text-[15px] leading-relaxed">
            <p><strong>{t('result.timing')}:</strong> {s.tendency === null ? t('result.unknown') : s.tendency === 'steady' ? t('result.steady') : t(`result.${s.tendency}`, { ms })}</p>
            <p><strong>{t('result.fix')}:</strong> {s.main ? describeJudgement(s.main, t, lang) : t(speed < 100 ? 'result.clean' : 'result.cleanTop')}</p>
            {s.worstBar !== null && <p>{t('result.worst', { bar: s.worstBar + 1 })}</p>}
            {enough && !passed && need && !options.range && <p className="text-amber">{t('result.speedLow', { speed: Math.round(need.speed * 100) })}</p>}
          </div>
        </>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        {waited && <Button look="main" onClick={() => onAgain({ mode: 'play' })}>{t('result.inTime')}</Button>}
        {passed && onNext && <Button look="main" onClick={onNext}>{t('lesson.nextLesson')}</Button>}
        {!waited && s.worstBar !== null && !options.range && <Button look={passed ? 'plain' : 'main'} onClick={() => onLoop(s.worstBar!)}>{t('result.loopIt')}</Button>}
        <Button onClick={() => onAgain({})}>{t('result.again')}</Button>
        {!waited && enough && speed < 100 && <Button onClick={() => onAgain({ speed: faster / 100 })}>{t('result.faster', { speed: faster })}</Button>}
        {!waited && !enough && speed > 40 && <Button onClick={() => onAgain({ speed: slower / 100 })}>{t('result.slower', { speed: slower })}</Button>}
        {hasReplay && <Button onClick={onReplay}>{t('result.replay')}</Button>}
        <Button look="quiet" onClick={onClose}>{t('app.close')}</Button>
      </div>
    </Dialog>
  );
}
