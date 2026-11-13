import { HeaderIconButton } from "./HeaderIconButton";
import { useI18n } from "../services/i18n/useI18n";

type ToolbarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  onCreateLane: () => void;
  onAddStock: () => void;
  onRefresh: () => void;
};

export function Toolbar({
  query,
  onQueryChange,
  onCreateLane,
  onAddStock,
  onRefresh
}: ToolbarProps) {
  const { t } = useI18n();

  return (
    <section className="toolbar" aria-label={t("toolbar.aria")}>
      <label className="search">
        <input
          value={query}
          type="search"
          placeholder={t("toolbar.searchPlaceholder")}
          autoComplete="off"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </label>
      <div className="toolbar-actions">
        <button className="secondary-btn" type="button" onClick={onCreateLane}>
          {t("toolbar.addLane")}
        </button>
        <button className="primary-btn" type="button" onClick={onAddStock}>
          {t("lane.addStock")}
        </button>
        <HeaderIconButton icon="refresh" label={t("titlebar.refresh")} onClick={onRefresh} />
      </div>
    </section>
  );
}
