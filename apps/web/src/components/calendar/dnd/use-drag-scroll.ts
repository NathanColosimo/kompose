import { useDndMonitor } from "@dnd-kit/core";
import { edgeScrollSpeed, isHeadedTo } from "@kompose/state/edge-scroll";
import type { RefObject } from "react";
import { useRef } from "react";
import { getDropSlot } from "./day-column-slots";

interface Drag {
  bottom: number;
  frame: number | null;
  speed: number;
  top: number;
}

export function useDragScroll(scrollRef: RefObject<HTMLDivElement | null>) {
  const drag = useRef<Drag | null>(null);
  function stop() {
    const current = drag.current;
    if (current && current.frame !== null) {
      cancelAnimationFrame(current.frame);
    }
    drag.current = null;
  }
  useDndMonitor({
    onDragStart({ activatorEvent }) {
      if (activatorEvent instanceof PointerEvent) {
        const y = activatorEvent.clientY;
        drag.current = { top: y, bottom: y, speed: 0, frame: null };
      }
    },
    onDragCancel: stop,
    onDragEnd: stop,
    onDragMove({ collisions }) {
      const current = drag.current;
      const grid = scrollRef.current;
      if (!(current && grid)) {
        return;
      }
      current.speed = 0;
      const pointer = getDropSlot(collisions)?.pointer;
      if (!pointer) {
        return;
      }
      const { x, y } = pointer;
      const { left, right, top, bottom } = grid.getBoundingClientRect();
      if (x < left || x > right) {
        return;
      }
      current.top = Math.min(current.top, y);
      current.bottom = Math.max(current.bottom, y);
      const speed = edgeScrollSpeed({ top, bottom, y });
      if (!isHeadedTo(speed, y - (speed < 0 ? current.bottom : current.top))) {
        return;
      }
      current.speed = speed;
      if (current.frame !== null) {
        return;
      }
      let last = performance.now();
      // scrollTop rounds to pixels. Keep the remainder even on fast displays.
      let remainder = 0;
      const scroll = (now: number) => {
        current.frame = null;
        if (!(grid.isConnected && current.speed)) {
          return;
        }
        const before = grid.scrollTop;
        const elapsed = Math.max(0, Math.min(50, now - last));
        last = now;
        const target = before + remainder + (current.speed * elapsed) / 1000;
        grid.scrollTop = target;
        remainder = target - grid.scrollTop;
        if (Math.abs(remainder) < 1) {
          current.frame = requestAnimationFrame(scroll);
        }
      };
      current.frame = requestAnimationFrame(scroll);
    },
  });
}
