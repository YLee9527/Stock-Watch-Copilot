import { useId, type ReactNode } from "react";
import { useI18n } from "../services/i18n/useI18n";
import type { NormalizedQuote, StockCard } from "../types/domain";
import { HeaderIconButton } from "./HeaderIconButton";

export function StockPage({ card, quote, title, actions, className, onBack, backLabel, children }: {
  card: StockCard;
  quote?: NormalizedQuote;
  title: string;
  actions?: ReactNode;
  className: string;
  onBack: () => void;
  backLabel?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const headingId = useId();
  const code = `${card.market} ${card.symbol}`;
  const name = quote?.name && quote.name !== code ? quote.name : card.name;
  return (
    <section className={`stock-page ${className}`} aria-labelledby={headingId}>
      <header className="stock-page-header">
        <HeaderIconButton icon="back" label={backLabel ?? t("calendar.back")} onClick={onBack} autoFocus />
        <div className="stock-page-heading">
          <h1 id={headingId}>{name || code}</h1>
          <span>{name && name !== code ? `${code} · ${title}` : title}</span>
        </div>
        {actions}
      </header>
      {children}
    </section>
  );
}
