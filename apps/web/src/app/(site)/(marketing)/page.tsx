import { ArrowUpRight, GitFork, Plug } from "lucide-react";
import type { Metadata } from "next";
import { getDownloads } from "./download/downloads";
import { DownloadActions } from "./download/installers";
import { repositoryUrl } from "./download/platform";
import HomePageClient from "./home-page-client";
import { Screenshot } from "./screenshot";
import "./home.css";

export const metadata: Metadata = {
  description:
    "Kompose brings your to-dos, deadlines, and Google Calendar events together in one desktop app.",
  title: "Kompose – Calendar and Tasks",
};

export const revalidate = 900;

export default async function HomePage() {
  const { links } = await getDownloads();
  return (
    <HomePageClient>
      <main id="top">
        <section className="hero">
          <div className="hero-copy">
            <h1>
              Your whole week,
              <br />
              in one place.
            </h1>
            <p>{metadata.description}</p>
            <DownloadActions links={links} />
          </div>
          <Screenshot
            alt="Kompose’s week view with the task inbox beside seven days of calendar events, scheduled tasks and WHOOP activities."
            screen="week"
          />
        </section>
        <div className="wrap" id="features">
          <section className="command">
            <div>
              <h2>Add a task in one line.</h2>
              <p>
                Type the task, date and duration together. Kompose picks out the
                details and puts it on your calendar.
              </p>
            </div>
            <Screenshot
              alt="Kompose turns “Guitar lesson tomorrow at 6pm for 1 hour” into a one-hour task on Thursday at 6 PM."
              screen="add"
            />
          </section>

          <section aria-label="Tasks and events" className="editors">
            <div>
              <h2>Time blocks and deadlines.</h2>
              <p>
                Set aside Wednesday morning for a task due Friday. Move the work
                without changing the deadline.
              </p>
              <Screenshot
                alt="Prepare lookbook starts Wednesday at 9 AM, is due Friday and has two of four steps checked off."
                screen="task"
              />
            </div>
            <div>
              <h2>Two-way Google Calendar sync.</h2>
              <p>
                Edit events, invite guests and add Google Meet links across your
                work and personal calendars.
              </p>
              <Screenshot
                alt="The Design review event in Kompose with its time, location, guest list and Google Meet option."
                screen="event"
              />
            </div>
          </section>

          <section className="mobile">
            <div className="mobile-head">
              <h2>Kompose for iPhone.</h2>
              <p>
                Your tasks and calendar stay in sync across devices. Drag a task
                onto your calendar or check it off from a Home Screen widget.
              </p>
            </div>
            <div className="ios">
              <Screenshot
                alt="The iPhone Inbox with task durations, tags and due dates."
                screen="inbox"
              />
              <Screenshot
                alt="The iPhone three-day calendar with unscheduled tasks in the tray below."
                screen="calendar"
              />
              <Screenshot
                alt="Kompose’s Up Next, Today, To Plan and Quick Add widgets on the iPhone Home Screen."
                screen="widgets"
              />
            </div>
          </section>

          <section className="training">
            <div>
              <h2>WHOOP on your calendar.</h2>
              <p>
                See sleep, recovery and strain alongside your plans. Open a
                workout for distance, calories and time in each heart rate zone.
              </p>
            </div>
            <Screenshot
              alt="Wednesday’s recovery and sleep scores above a run recorded by WHOOP, with strain, distance and heart rate zones."
              screen="running"
            />
          </section>

          <section className="command">
            <div>
              <h2>Search from the keyboard.</h2>
              <p>
                Press ⌘K, or Ctrl+K on Windows and Linux, to find a task by
                title, note, checklist item or tag. Open it right from the
                results.
              </p>
            </div>
            <Screenshot
              alt="The command bar finds “book” in tasks on the calendar, in Today and in the Inbox."
              screen="search"
            />
          </section>

          <section className="source-row">
            <Plug size={26} />
            <div>
              <h2>ChatGPT and Claude.</h2>
              <p>Check what’s due or reschedule a task from a conversation.</p>
            </div>
            <a className="textlink" href="/docs/mcp">
              Connect an assistant <ArrowUpRight size={16} />
            </a>
          </section>

          <section className="source-row">
            <GitFork size={26} />
            <div>
              <h2>Open source.</h2>
              <p>Read the source, report an issue or build your own version.</p>
            </div>
            <a className="textlink" href={repositoryUrl}>
              View on GitHub <ArrowUpRight size={16} />
            </a>
          </section>
        </div>
        <section className="get-app">
          <h2>Get Kompose.</h2>
          <DownloadActions links={links} />
        </section>
      </main>
    </HomePageClient>
  );
}
