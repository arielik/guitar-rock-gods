import { LessonEnd } from '../components/LessonParts';
import { Page } from '../components/ui';
import { useText } from '../i18n';
import { siteLesson, type Lesson } from '../lib/lessons';

/** A lesson with nothing to play: it points to the site. */
export function SiteLesson({ lesson }: { lesson: Lesson }) {
  const { t, lang, pick } = useText();
  return (
    <Page title={pick(lesson.title)}>
      <p className="text-lg text-soft">{pick(lesson.goal)}</p>
      <p className="mt-6 leading-relaxed">{t('lesson.siteOnly')}</p>
      <a href={siteLesson(lesson.id, lang)} target="_blank" rel="noreferrer" className="mt-4 inline-flex rounded-xl border border-edge bg-raised px-4 py-2.5 font-semibold hover:border-soft">{t('lesson.goSite')}</a>
      <div><LessonEnd lesson={lesson} /></div>
    </Page>
  );
}
