import { getTranslations } from "next-intl/server";
import { CourseTile, TILES } from "@/components/CourseTile";
import { Icon } from "@/components/Icon";
import { toggleMyCourse } from "@/lib/actions/manage";
import { requireUser } from "@/lib/auth";
import { courseCards } from "@/lib/services/courseCards";

export default async function CoursesPage() {
  const user = await requireUser();
  const t = await getTranslations();
  const courses = await courseCards(user);
  return (
    <div data-wide className="space-y-5">
      <div className="space-y-1.5">
        <h1 className="h1">{t("course.allCourses")}</h1>
        <p className="muted">{t("settings.myCoursesHint")}</p>
      </div>
      {courses.length === 0 && <p className="muted">{t("course.noCourses")}</p>}
      <ul className={TILES}>
        {courses.map((course) => {
          const label = course.mine ? t("course.inMyCourses") : t("course.addToMyCourses");
          return (
            <CourseTile
              key={course.id}
              course={course}
              action={
                <form action={toggleMyCourse}>
                  <input type="hidden" name="courseId" value={course.id} />
                  <button
                    type="submit"
                    aria-pressed={course.mine}
                    title={label}
                    aria-label={`${label}: ${course.title}`}
                    className={`flex size-11 cursor-pointer items-center justify-center rounded-2xl border-2 border-[#17162b] ${course.mine ? "bg-[#17162b] text-white" : "text-[#17162b]"}`}
                  >
                    <Icon name={course.mine ? "check" : "plus"} className="size-5" />
                  </button>
                </form>
              }
            />
          );
        })}
      </ul>
    </div>
  );
}
