import { ArrowRight, ArrowUpRight, Footprints, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DaySources } from "./_home/day-sources";
import { Deadline } from "./_home/deadline";
import { PublicHeader } from "./_home/header";
import { QuickEntry } from "./_home/quick-entry";
import HomePageClient from "./home-page-client";
import "./_home/home.css";

export const metadata: Metadata = {
  description:
    "Kompose brings your calendar and to-do list together, so you can see what’s due and when you’re free.",
  title: "Kompose – Calendar and Tasks",
};

function Start() {
  return (
    <Link className="btn" href="/login">
      Try Kompose <ArrowRight size={18} />
    </Link>
  );
}

const connections = [
  {
    name: "Google Calendar",
    text: "Two-way event sync across your Google accounts.",
  },
  {
    name: "WHOOP",
    text: "Sleep and workouts on your timeline, plus daily recovery and strain scores.",
  },
  {
    name: "Cronometer and Apple Health",
    text: "Daily totals for calories, protein, carbs and fat from your food log.",
  },
  {
    name: "ChatGPT and Claude",
    text: "Find, create and update tasks from a conversation.",
    link: "/docs/mcp",
  },
];

const workTasks = [
  { time: "9:00", title: "Review draft", done: true },
  { time: "10:00", title: "Add photos", done: true },
  { time: "11:00", title: "Send draft", done: false },
];

function MorningComparison() {
  const work = <span>Work block</span>;
  const lunch = <td data-source="1">Lunch with Dad</td>;
  return (
    <table
      aria-label="The same morning with and without Kompose"
      className="morning-comparison"
    >
      <thead>
        <tr>
          <th aria-label="Time" scope="col" />
          <th scope="col">Google Calendar</th>
          <th scope="col">With Kompose</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">8 AM</th>
          <td />
          <td>
            <div className="morning-run">
              <Footprints aria-hidden size={19} />
              Morning run
              <small>34 min · WHOOP</small>
            </div>
          </td>
        </tr>
        <tr>
          <th scope="row">9 AM</th>
          <td data-source="0">{work}</td>
          <td data-source="0">
            <div className="work-plan">
              {work}
              <ul>
                {workTasks.map(({ time, title, done }) => (
                  <li key={title}>
                    <label>
                      <input defaultChecked={done} type="checkbox" />
                      <span>{title}</span>
                      <time>{time}</time>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </td>
        </tr>
        <tr>
          <th scope="row">Noon</th>
          {lunch}
          {lunch}
        </tr>
      </tbody>
    </table>
  );
}

function Integrations() {
  return (
    <div className="connection-list">
      {connections.map(({ name, text, link }) => (
        <details key={name} name="connections">
          <summary>
            {name}
            <Plus aria-hidden size={20} />
          </summary>
          <p>{text}</p>
          {link && (
            <a href={link}>
              Setup guide <ArrowUpRight size={16} />
            </a>
          )}
        </details>
      ))}
    </div>
  );
}

function Night() {
  return (
    <footer className="day-end" id="start">
      <div className="wrap">
        <div>
          <h2>Start tomorrow with a plan.</h2>
          <p>
            Use Kompose on the web or{" "}
            <Link href="/download" prefetch={false}>
              download the app
            </Link>
            .
          </p>
          <Start />
        </div>
        <div className="legal">
          <span>© Kompose</span>
          <a href="/docs">Docs</a>
          <a href="/docs/mcp">AI integrations</a>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <a href="#top">Back to top</a>
        </div>
      </div>
    </footer>
  );
}

export default function HomePage() {
  return (
    <HomePageClient>
      <div className="daylight home">
        <PublicHeader />
        <main id="top">
          <section className="hero">
            <div className="wrap hero-inner">
              <div className="hero-text">
                <h1>Your day in one place.</h1>
                <p className="hero-lead">
                  Kompose brings your calendar and to‑do list together, so you
                  can see what’s due and when you’re free.
                </p>
                <Start />
              </div>
            </div>
          </section>
          <section className="scene" id="demo">
            <div className="wrap">
              <DaySources />
            </div>
          </section>
          <section className="chapter" id="capture">
            <div className="wrap">
              <QuickEntry />
            </div>
          </section>
          <Deadline />
          <section className="scene integrations" id="integrations">
            <div className="wrap">
              <div className="replay">
                <h2>See where your time goes.</h2>
                <p>
                  Your tasks and WHOOP workouts appear alongside your Google
                  Calendar events.
                </p>
              </div>
              <MorningComparison />
              <div className="connections">
                <h3>Integrations</h3>
                <Integrations />
              </div>
            </div>
          </section>
        </main>
        <Night />
      </div>
    </HomePageClient>
  );
}
