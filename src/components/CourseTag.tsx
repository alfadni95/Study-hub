import { courseChannels } from "@/lib/services/courseCards";

/** A course's code on the course's colour. */
export async function CourseTag({ courseId, code, className = "" }: { courseId: string; code: string; className?: string }) {
  return (
    <span className={`tag ${className}`} data-ch={(await courseChannels())[courseId]} dir="ltr">
      {code}
    </span>
  );
}
