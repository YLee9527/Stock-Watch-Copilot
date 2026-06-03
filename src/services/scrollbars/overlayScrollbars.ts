import type { PartialOptions } from "overlayscrollbars";
import type { OverlayScrollbarsComponentRef } from "overlayscrollbars-react";

const baseOverlayScrollbarOptions: PartialOptions = {
  scrollbars: {
    theme: "os-theme-stock-watch",
    visibility: "auto",
    autoHide: "leave",
    autoHideDelay: 500,
    dragScroll: true,
    clickScroll: true
  }
};

export const horizontalOverlayScrollbarOptions = mergeOverlayScrollbarOptions({
  overflow: {
    x: "scroll",
    y: "hidden"
  }
});

export const verticalOverlayScrollbarOptions = mergeOverlayScrollbarOptions({
  overflow: {
    x: "hidden",
    y: "scroll"
  }
});

export function getOverlayComponentScrollElement(
  ref: OverlayScrollbarsComponentRef<"div"> | null
): HTMLElement | null {
  return ref?.osInstance()?.elements().scrollOffsetElement ?? getOverlayScrollElement(ref?.getElement() ?? null);
}

export function getOverlayScrollElement(element: HTMLElement | null): HTMLElement | null {
  return element?.querySelector<HTMLElement>("[data-overlayscrollbars-viewport]") ?? element;
}

function mergeOverlayScrollbarOptions(options: PartialOptions): PartialOptions {
  return {
    ...baseOverlayScrollbarOptions,
    ...options,
    overflow: {
      ...baseOverlayScrollbarOptions.overflow,
      ...options.overflow
    },
    scrollbars: {
      ...baseOverlayScrollbarOptions.scrollbars,
      ...options.scrollbars
    }
  };
}
