import { canUseTauriTransport } from "../services/market/marketTransport";

export function XueqiuLink({ href, label, onOpenUrl }: {
  href: string;
  label: string;
  onOpenUrl: (url: string) => void;
}) {
  return (
    <a className="ghost-btn xueqiu-link" href={href} target="_blank" rel="noopener noreferrer" onClick={event => {
      if (canUseTauriTransport()) {
        event.preventDefault();
        onOpenUrl(href);
      }
    }}>
      {label} <span aria-hidden="true">↗</span>
    </a>
  );
}
