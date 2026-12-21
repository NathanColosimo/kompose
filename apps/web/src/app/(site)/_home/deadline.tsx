"use client";
import { ArrowRight, Flag, Plus } from "lucide-react";
import { useRef, useState } from "react";

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const proofType = "application/x-kompose-proof";
export function Deadline() {
  const [day, setDay] = useState(1);
  const proof = useRef<HTMLSpanElement | null>(null);
  const origin = useRef<DOMRect | null>(null);
  function move(next: number) {
    if (next === day) {
      return;
    }
    origin.current = proof.current?.getBoundingClientRect() ?? null;
    setDay(next);
  }
  function placeProof(node: HTMLSpanElement | null) {
    proof.current = node;
    const from = origin.current;
    if (!(node && from)) {
      return;
    }
    origin.current = null;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const to = node.getBoundingClientRect();
    node.animate(
      [
        {
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`,
        },
        { transform: "none" },
      ],
      { duration: 380, easing: "cubic-bezier(.2,.75,.25,1)" }
    );
  }
  return (
    <section className="chapter workweek" id="week">
      <div className="wrap">
        <div className="week-lead">
          <h2>Plan around deadlines.</h2>
          <div>
            <p>Rescheduling a task leaves its due date unchanged.</p>
            <button
              className="move-proof"
              onClick={() => move(day === 2 ? 1 : 2)}
              type="button"
            >
              {day === 2 ? "Back to Tuesday" : "Move to Wednesday"}{" "}
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
        <div className="dates app-frame">
          {days.map((label, i) => (
            <button
              aria-pressed={i === day}
              key={label}
              onClick={() => move(i)}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(proofType)) {
                  event.preventDefault();
                }
              }}
              onDragStart={
                day === i
                  ? (event) => {
                      event.dataTransfer.setData(proofType, "review");
                      event.dataTransfer.effectAllowed = "move";
                    }
                  : undefined
              }
              onDrop={(event) => {
                if (event.dataTransfer.getData(proofType) === "review") {
                  event.preventDefault();
                  move(i);
                }
              }}
              type="button"
            >
              <span>{label}</span>
              <strong>{11 + i}</strong>
              {day === i ? (
                <span className="proof" draggable ref={placeProof}>
                  Review draft <small>9 – 10 AM</small>
                </span>
              ) : (
                <Plus size={18} />
              )}
              {i === 4 && (
                <span className="due">
                  <Flag size={15} /> Draft due
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
