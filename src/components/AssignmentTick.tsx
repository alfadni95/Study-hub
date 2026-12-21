import { getTranslations } from "next-intl/server";
import { toggleAssignmentDone } from "@/lib/actions/manage";
import { Icon } from "./Icon";

/** The "done" tick of an assignment: a small box inside a finger-sized button. */
export async function AssignmentTick({ assignment }: { assignment: { id: string; title: string; isDone: boolean } }) {
  const t = await getTranslations("common");
  return (
    <form action={toggleAssignmentDone} className="-me-2 -mt-2 shrink-0">
      <input type="hidden" name="assignmentId" value={assignment.id} />
      <button type="submit" role="checkbox" aria-checked={assignment.isDone} aria-label={`${t("markDone")}: ${assignment.title}`} className="group flex size-11 cursor-pointer items-center justify-center rounded-xl">
        <span className={`flex size-7 items-center justify-center rounded-lg border-2 ${assignment.isDone ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-surface text-transparent group-hover:border-accent"}`}>
          <Icon name="check" className="size-4.5" />
        </span>
      </button>
    </form>
  );
}
