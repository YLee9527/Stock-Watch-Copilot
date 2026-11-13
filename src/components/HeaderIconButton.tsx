type HeaderIcon = "refresh" | "settings" | "floating" | "market";
const paths: Record<HeaderIcon, string> = {
  refresh: "M20 7v5h-5 M4 17v-5h5 M6.1 7a7 7 0 0 1 11.6-1L20 9 M4 15l2.3 3A7 7 0 0 0 17.9 17",
  settings: "M9.5 3h5l.6 2.4 2.1 1.2 2.4-.7 2.5 4.3-1.8 1.7v2.4l1.8 1.7-2.5 4.3-2.4-.7-2.1 1.2-.6 2.4h-5l-.6-2.4-2.1-1.2-2.4.7L1.9 16l1.8-1.7v-2.4L1.9 10.2l2.5-4.3 2.4.7 2.1-1.2L9.5 3 M15.5 13.1a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0",
  floating: "M3 4h18v16H3z M13 10h8v10h-8z M3 8h18",
  market: "M4 4v16h17 M8 15l4-5 4 2 4-7",
};
export function HeaderIconButton({ icon, label, onClick }: { icon: HeaderIcon; label: string; onClick: () => void }) {
  return <button className="header-icon-button" type="button" aria-label={label} title={label} onClick={onClick}>
    <svg viewBox={icon === "settings" ? "0 0 24 26" : "0 0 24 24"} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[icon]} /></svg>
  </button>;
}
