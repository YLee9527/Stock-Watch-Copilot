import { Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import "./select.css";

export interface SelectOption { value: string; label: string; disabled: boolean; group?: string }
function text(node: ReactNode): string {
  return Children.toArray(node).map(n => isValidElement<{ children?: ReactNode }>(n) ? text(n.props.children) : String(n)).join("");
}
export function selectOptions(children: ReactNode, group?: string, inheritedDisabled = false): SelectOption[] {
  return Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; label?: string; disabled?: boolean }>(child)) return [];
    if (child.type === Fragment) return selectOptions(child.props.children, group, inheritedDisabled);
    if (child.type === "optgroup") return selectOptions(child.props.children, child.props.label, inheritedDisabled || !!child.props.disabled);
    if (child.type !== "option") return [];
    const label = child.props.label ?? text(child.props.children);
    return [{ value: String(child.props.value ?? label), label, disabled: inheritedDisabled || !!child.props.disabled, group }];
  });
}

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "multiple"> & {
  selectedValues?: readonly string[];
  onValuesChange?: (values: string[]) => void;
  emptyLabel?: string;
  optionIcon?: (value: string) => string | undefined;
};

export function Select({
  children, value, defaultValue, onChange, disabled, id, className, style, title,
  selectedValues, onValuesChange, emptyLabel, optionIcon,
  "aria-label": ariaLabel, "aria-labelledby": labelledBy, "aria-describedby": describedBy, ...nativeProps
}: SelectProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const trigger = useRef<HTMLButtonElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const options = useMemo(() => selectOptions(children), [children]);
  const [internal, setInternal] = useState(String(defaultValue ?? options[0]?.value ?? ""));
  const selected = String(value ?? internal);
  const chosen = selectedValues ?? [selected];
  const selectedIndex = options.findIndex(option => option.value === chosen[0]);
  const displayed = options[selectedIndex] ?? (selectedValues === undefined ? options[0] : undefined);
  const summary = displayed?.label ?? emptyLabel ?? "—";
  const fullSummary = selectedValues?.map(id => options.find(option => option.value === id)?.label).filter(Boolean).join("、");
  const displayIcon = displayed && optionIcon?.(displayed.value);
  const [open, setOpen] = useState(false);
  const [labelText, setLabelText] = useState("");
  useEffect(() => {
    const label = trigger.current?.closest("label");
    if (label) setLabelText(Array.from(label.childNodes).filter(node => !node.contains(trigger.current)).map(node => node.textContent ?? "").join(" ").trim());
  }, [children]);
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 280 });
  const search = useRef({ value: "", time: 0 });
  const locate = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 8, gap = 6;
    const width = Math.min(Math.max(rect.width, 180), window.innerWidth - margin * 2);
    const below = window.innerHeight - rect.bottom - gap - margin;
    const above = rect.top - gap - margin;
    const desired = Math.min(280, options.length * 36 + 12);
    const upwards = below < desired && above > below;
    const maxHeight = Math.max(36, Math.min(280, upwards ? above : below));
    setPosition({ width, maxHeight, left: Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)), top: upwards ? Math.max(margin, rect.top - gap - Math.min(desired, maxHeight)) : rect.bottom + gap });
  }, [options.length]);
  useLayoutEffect(() => { if (open) locate(); }, [open, locate]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !trigger.current?.contains(e.target) && !panel.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", locate);
    window.addEventListener("scroll", locate, true);
    return () => { document.removeEventListener("pointerdown", outside, true); window.removeEventListener("resize", locate); window.removeEventListener("scroll", locate, true); };
  }, [open, locate]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  useEffect(() => {
    if (open) panel.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);
  function move(direction: number) {
    const enabled = options.map((o, i) => o.disabled ? -1 : i).filter(i => i >= 0);
    if (!enabled.length) return;
    const current = enabled.indexOf(active);
    setActive(current < 0 ? (direction > 0 ? enabled[0] : enabled[enabled.length - 1]) : enabled[(current + direction + enabled.length) % enabled.length]);
  }
  function show() {
    if (disabled || !options.some(o => !o.disabled)) return;
    setActive(selectedIndex >= 0 && !options[selectedIndex].disabled ? selectedIndex : options.findIndex(o => !o.disabled));
    search.current = { value: "", time: 0 };
    setOpen(true);
  }
  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled || disabled) return;
    if (selectedValues !== undefined) {
      onValuesChange?.(selectedValues.includes(option.value)
        ? selectedValues.filter(value => value !== option.value)
        : [...selectedValues, option.value]);
      return;
    }
    if (option.value !== selected && native.current) {
      setInternal(option.value);
      native.current.value = option.value;
      native.current.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
    trigger.current?.focus();
  }
  return <span className={`app-select ${className ?? ""}`} style={style}>
    <select {...nativeProps} ref={native} tabIndex={-1} aria-hidden="true" hidden multiple={selectedValues !== undefined} value={selectedValues ?? value ?? internal} disabled={disabled} onChange={onChange}>{children}</select>
    <button ref={trigger} id={id} type="button" className="app-select-trigger" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-activedescendant={open && active >= 0 ? `${uid}-${active}` : undefined} aria-label={ariaLabel || labelText || undefined} aria-labelledby={labelledBy} aria-describedby={describedBy} aria-required={nativeProps.required} aria-invalid={nativeProps["aria-invalid"]} disabled={disabled} title={title ?? (fullSummary || summary)} onClick={() => open ? setOpen(false) : show()} onKeyDown={e => {
      if (e.key === "Tab") { setOpen(false); return; }
      if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) show(); else move(e.key === "ArrowDown" ? 1 : -1); return; }
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); if (!open) show(); const enabled = options.map((o,i)=>o.disabled?-1:i).filter(i=>i>=0); setActive(e.key === "Home" ? enabled[0] ?? -1 : enabled.at(-1) ?? -1); return; }
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (open) choose(active); else show(); return; }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const now=Date.now(); const prefix=(now-search.current.time>700 ? "" : search.current.value)+e.key.toLocaleLowerCase(); search.current={value:prefix,time:now};
        const index=options.findIndex(o=>!o.disabled && o.label.toLocaleLowerCase().startsWith(prefix));
        if(index>=0){ e.preventDefault(); if(!open)show(); setActive(index); }
      }
    }}>
      <span className="app-select-value">
        {displayIcon && <img className="app-select-icon" src={displayIcon} alt="" />}
        <span>{summary}</span>
        {selectedValues && selectedValues.length > 1 && <small>+{selectedValues.length - 1}</small>}
      </span>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="m4 6 4 4 4-4" /></svg></button>
    {open && typeof document !== "undefined" && createPortal(<div ref={panel} id={listId} role="listbox" aria-multiselectable={selectedValues !== undefined || undefined} aria-label={ariaLabel || labelText || undefined} aria-labelledby={labelledBy ?? id} className="app-select-menu" style={position} onPointerDown={e=>e.preventDefault()}>
      {options.map((option,index)=><Fragment key={`${option.value}-${index}`}>
        {option.group && (index===0 || option.group!==options[index-1].group) && <div className="app-select-group">{option.group}</div>}
        <div id={`${uid}-${index}`} role="option" aria-selected={chosen.includes(option.value)} aria-disabled={option.disabled || undefined} className={`app-select-option${active===index ? " focused" : ""}`} data-index={index} onPointerMove={()=>{if(!option.disabled)setActive(index);}} onClick={()=>choose(index)}><span className="app-select-value">
          {optionIcon?.(option.value) && <img className="app-select-icon" src={optionIcon(option.value)} alt="" />}
          <span>{option.label}</span>
        </span>{chosen.includes(option.value) && <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m3 8 3 3 7-7"/></svg>}</div>
      </Fragment>)}
    </div>,trigger.current?.closest("dialog") ?? document.body)}
  </span>;
}
