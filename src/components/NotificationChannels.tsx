import { useId, useRef, useState, type ReactNode } from "react";
import "./notificationSettings.css";

export function NotificationIcon({ channel }: { channel: "system" | "wechat" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {channel === "system"
        ? <path d="M5 17h14l-2-4V9a5 5 0 0 0-10 0v4l-2 4Zm5 3h4" />
        : <path d="M13.5 5.2a7 7 0 0 0-3.4-.8C6.2 4.4 3 6.9 3 10c0 1.5.7 2.8 1.9 3.8L4.4 16l2.6-1.2c.6.2 1.2.4 1.8.4M15.5 8C12.5 8 10 10 10 12.5s2.5 4.5 5.5 4.5c.7 0 1.3-.1 1.9-.3l2.2 1-.4-1.8c1.1-.8 1.8-2 1.8-3.4C21 10 18.5 8 15.5 8ZM8 8.9h.1m3.8 0h.1m1.6 3.2h.1m3.5 0h.1" />}
    </svg>
  );
}

export function NotificationChannels({
  label, systemLabel, wechatLabel, system, wechat,
}: {
  label: string;
  systemLabel: string;
  wechatLabel: string;
  system: ReactNode;
  wechat: ReactNode;
}) {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const channels = [
    { icon: "system", title: systemLabel, content: system },
    { icon: "wechat", title: wechatLabel, content: wechat },
  ] as const;

  return (
    <div className="notification-channels">
      <div className="notification-tabs" role="tablist" aria-label={label}>
        {channels.map(({ icon, title }, index) => (
          <button key={icon} type="button" role="tab" id={`${id}-tab-${index}`}
            ref={(button) => { tabs.current[index] = button; }}
            aria-controls={`${id}-panel-${index}`} aria-selected={selected === index}
            tabIndex={selected === index ? 0 : -1}
            onClick={() => setSelected(index)}
            onKeyDown={(event) => {
              const next = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 }[event.key];
              if (next === undefined) return;
              event.preventDefault();
              setSelected(next);
              tabs.current[next]?.focus();
            }}>
            <NotificationIcon channel={icon} />
            {title}
          </button>
        ))}
      </div>
      {channels.map(({ icon, content }, index) => (
        <div key={icon} role="tabpanel" id={`${id}-panel-${index}`}
          aria-labelledby={`${id}-tab-${index}`} hidden={selected !== index}>
          <div className="notification-stack">{content}</div>
        </div>
      ))}
    </div>
  );
}
