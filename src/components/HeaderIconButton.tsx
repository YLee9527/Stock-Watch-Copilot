type HeaderIcon = "back" | "calendar" | "previous" | "next" | "tasks" | "refresh" | "settings" | "market" | "eye" | "eyeOff" | "expand" | "split" | "ai";
const paths: Record<HeaderIcon, string> = {
  calendar: "M4 5h16v16H4z M8 3v4 M16 3v4 M4 10h16 M8 14h1 M12 14h1 M16 14h1 M8 17h1 M12 17h1",
  previous: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  back: "M19 12H5 M12 5l-7 7 7 7",
  tasks: "M3 6l2 2 3-3 M11 7h10 M3 12l2 2 3-3 M11 13h10 M3 18l2 2 3-3 M11 19h10",
  expand: "M8 3H3v5 M16 3h5v5 M3 16v5h5 M21 16v5h-5",
  split: "M4 4h16v16H4z M12 4v16",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  eyeOff: "M3 3l18 18 M10.5 5.1A12 12 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-3 3.8 M6 6.5A17 17 0 0 0 2 12s3.5 7 10 7a11 11 0 0 0 5.5-1.5 M9.9 9.9a3 3 0 0 0 4.2 4.2",
  refresh: "M20 7v5h-5 M4 17v-5h5 M6.1 7a7 7 0 0 1 11.6-1L20 9 M4 15l2.3 3A7 7 0 0 0 17.9 17",
  settings: "M9.5 3h5l.6 2.4 2.1 1.2 2.4-.7 2.5 4.3-1.8 1.7v2.4l1.8 1.7-2.5 4.3-2.4-.7-2.1 1.2-.6 2.4h-5l-.6-2.4-2.1-1.2-2.4.7L1.9 16l1.8-1.7v-2.4L1.9 10.2l2.5-4.3 2.4.7 2.1-1.2L9.5 3 M15.5 13.1a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0",
  market: "M4 4v16h17 M8 15l4-5 4 2 4-7",
  ai: "M2 19 9.4 5h1l2 14 M4.8 13.8h6.7 M14 19h4.5 M16.2 19 19 5 M16.8 5h4.4 M21.3 10.3v3.4 M19.6 12H23",
};
export function HeaderIconButton({ icon, label, title = label, className, onClick, pressed, autoFocus, disabled }: { icon: HeaderIcon; label: string; title?: string; className?: string; onClick: () => void; pressed?: boolean; autoFocus?: boolean; disabled?: boolean }) {
  return <button className={className ? `header-icon-button ${className}` : "header-icon-button"} type="button" aria-label={label} title={title} aria-pressed={pressed} onClick={onClick} autoFocus={autoFocus} disabled={disabled}>
    <svg viewBox={icon === "settings" ? "0 0 24 26" : "0 0 24 24"} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[icon]} /></svg>
  </button>;
}
