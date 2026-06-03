import { useI18n } from "../services/i18n/useI18n";

type ToolbarProps = {
  query: string;
  onQueryChange: (value: string) => void;
  onCreateLane: () => void;
};

export function Toolbar({
  query,
  onQueryChange,
  onCreateLane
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
      <button className="primary-btn" type="button" onClick={onCreateLane}>
        {t("toolbar.addLane")}
      </button>
    </section>
  );
}
