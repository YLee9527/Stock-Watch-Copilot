import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { researchReportTitle } from "./ResearchMarkdown";

type Props = {
  runs: { id: string; question: string; report: string }[];
  scrollRef: RefObject<HTMLDivElement | null>;
  label: string;
  untitled: string;
};

export function ResearchOutline({ runs, scrollRef, label, untitled }: Props) {
  const railRef = useRef<HTMLElement>(null);
  const jumpPosition = useRef<number | null>(null);
  const [active, setActive] = useState(runs[0]?.id);
  const entries = useMemo(() => runs.map(({ id, question, report }) => ({
    id, title: researchReportTitle(report) || question.trim() || untitled
  })), [runs, untitled]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const sections = Array.from(scroll.querySelectorAll<HTMLElement>(".research-run"));
    function update() {
      if (!scroll || scroll.clientHeight === 0) return;
      // Keep an explicit selection if a short report cannot align to the top.
      if (jumpPosition.current === scroll.scrollTop) return;
      jumpPosition.current = null;

      const readingLine = scroll.getBoundingClientRect().top + 48;
      const atBottom = scroll.scrollTop > 0 && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 1;
      let current = 0;
      if (atBottom) {
        current = sections.length - 1;
      } else {
        for (let index = 1; index < sections.length; index++) {
          if (sections[index].getBoundingClientRect().top > readingLine) break;
          current = index;
        }
      }
      setActive(runs[current]?.id);
    }

    update();
    scroll.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(scroll);
    sections.forEach(section => observer.observe(section));
    return () => {
      scroll.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [runs, scrollRef]);

  useLayoutEffect(() => {
    const rail = railRef.current;
    const current = rail?.querySelector<HTMLElement>("[aria-current]");
    if (!rail || !current || rail.matches(":hover, :focus-within")) return;
    if (current.offsetTop < rail.scrollTop) rail.scrollTop = current.offsetTop;
    const below = current.offsetTop + current.offsetHeight - rail.clientHeight;
    if (below > rail.scrollTop) rail.scrollTop = below;
  }, [active]);

  function jumpTo(id: string) {
    const scroll = scrollRef.current;
    const section = document.getElementById("research-run-" + id);
    if (!scroll || !section || !scroll.contains(section)) return;
    const offset = section.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
    scroll.scrollTop += offset - 16;
    jumpPosition.current = scroll.scrollTop;
    setActive(id);
  }

  return (
    <nav ref={railRef} className="research-outline" aria-label={label}>
      {entries.map(({ id, title }) => (
        <button key={id} type="button" aria-label={title} aria-current={active === id ? "location" : undefined} onClick={() => jumpTo(id)}>
          <span className="research-outline-title" title={title}>{title}</span>
          <span className="research-outline-mark" aria-hidden="true" />
        </button>
      ))}
    </nav>
  );
}
