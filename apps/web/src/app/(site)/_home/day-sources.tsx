"use client";

import {
  BatteryFull,
  CalendarDays,
  Check,
  Circle,
  Signal,
  Wifi,
} from "lucide-react";
import { useState } from "react";

const calendars = ["Work", "Personal", "Tasks"];
const program = [
  ["8:15", "Drop off the bike", 2],
  ["9:00", "Studio visit", 0],
  ["11:30", "Send the first draft", 2],
  ["1:00", "Lunch with Dad", 1],
  ["3:00", "Budget review", 0],
  ["6:30", "Pottery class", 1],
] as const;

const dayTasks = program
  .filter(([, , source]) => source === 2)
  .map(([, title]) => title);

export function DaySources() {
  const [hidden, setHidden] = useState<number[]>([]);
  const [done, setDone] = useState<string[]>([]);
  function taskButton(title: string) {
    const finished = done.includes(title);
    return (
      <button
        aria-pressed={finished}
        onClick={() =>
          setDone(
            finished ? done.filter((item) => item !== title) : [...done, title]
          )
        }
        type="button"
      >
        {finished ? <Check size={18} /> : <Circle size={18} />}
        <span>{title}</span>
      </button>
    );
  }
  const agenda = (
    <div className="paper-day app-frame">
      <div>
        <span className="weekday">Thursday</span>May 14
      </div>
      <ul aria-live="polite">
        {program
          .filter(([, , i]) => !hidden.includes(i))
          .map(([time, title, i]) => (
            <li key={title}>
              <time>{time}</time>
              {i === 2 ? (
                taskButton(title)
              ) : (
                <span data-source={i}>{title}</span>
              )}
            </li>
          ))}
        {hidden.length === calendars.length && (
          <li>No calendars or tasks selected.</li>
        )}
      </ul>
    </div>
  );
  return (
    <>
      <div className="day-intro">
        <h2>Work and home, side by side.</h2>
        <p>
          You choose which Google calendars appear alongside your tasks. Changes
          sync across devices in real time.
        </p>
        <div className="source-keys">
          {calendars.map((name, i) => (
            <button
              aria-pressed={!hidden.includes(i)}
              key={name}
              onClick={() =>
                setHidden(
                  hidden.includes(i)
                    ? hidden.filter((x) => x !== i)
                    : [...hidden, i]
                )
              }
              type="button"
            >
              <span data-source={i}>
                <Check size={14} />
              </span>
              {name}
            </button>
          ))}
        </div>
      </div>

      <div className="paired-day">
        {agenda}
        <div className="example-art">
          <div className="on-phone app-frame">
            <div aria-hidden="true" className="phone-status">
              9:41
              <span />
              <Signal size={16} />
              <Wifi size={16} />
              <BatteryFull size={19} />
            </div>
            <div className="phone-widget">
              <strong>
                Today <CalendarDays size={18} />
              </strong>
              <ul>
                {dayTasks.map((title) => (
                  <li key={title}>{taskButton(title)}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
