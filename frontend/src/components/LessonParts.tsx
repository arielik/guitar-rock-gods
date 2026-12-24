import { useText } from '../i18n';
import { tips } from '../i18n/tips';
import { nextLesson, siteLesson, type Lesson } from '../lib/lessons';
import { go } from '../lib/router';
import { markDone } from '../lib/store';
import { Button } from './ui';

/** What a tool shows on top when it is opened as a lesson. */
export function LessonIntro({ lesson }: { lesson: Lesson | null }) {
  const { t, lang, pick } = useText();
  if (!lesson) return null;
  return (
    <div className="mb-6">
      <p className="text-lg text-soft">{pick(lesson.goal)}</p>
      <ul className="mt-3 space-y-2">
        {tips[lesson.id]?.map((a) => (
          <li key={a.en} className="flex gap-3 leading-relaxed"><span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-amber" />{pick(a)}</li>
        ))}
      </ul>
      <a className="mt-3 inline-block font-semibold text-mint underline underline-offset-4" href={siteLesson(lesson.id, lang)} target="_blank" rel="noreferrer">{t('lesson.explain')}</a>
    </div>
  );
}

export function LessonEnd({ lesson, ready = true }: { lesson: Lesson | null; ready?: boolean }) {
  const { t } = useText();
  if (!lesson) return null;
  const next = nextLesson(lesson.id);
  return (
    <Button
      look={ready ? 'main' : 'plain'} className="mt-8 flex"
      onClick={() => {
        markDone(lesson.id);
        go(next ? `/lesson/${next.id}` : '/');
      }}
    >
      {t('lesson.markDone')}{next && ` · ${t('lesson.nextLesson')}`}
    </Button>
  );
}
