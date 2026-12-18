'use client';
import { useEffect, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

// The "i" button in the top bar of the chicken and team screens. It opens a plain-English guide
// to that screen. It also opens by itself the first time someone lands on the screen for a game.
export function InfoButton({ role, settings, gameId }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!gameId) return;
    const key = `ftc-guide-seen-${role}-${gameId}`;
    try {
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, '1');
        setOpen(true);
      }
    } catch {}
  }, [gameId, role]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={role === 'chicken' ? 'How being the chicken works' : 'How to play'}
          className="sticker press grid size-11 shrink-0 place-items-center rounded-full border-2 border-border bg-card-2 text-foreground"
        >
          <Info className="size-6" aria-hidden />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#070b20]/70 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content className="sticker fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-[560px] flex-col rounded-t-3xl border-2 bg-card pb-[env(safe-area-inset-bottom)] duration-200 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom">
          <div className="flex items-center gap-3 border-b-2 px-5 py-4">
            <span className="text-3xl" aria-hidden>{role === 'chicken' ? '🐔' : '🍻'}</span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-2xl font-extrabold">{role === 'chicken' ? 'How being the chicken works' : 'How to play'}</Dialog.Title>
              <Dialog.Description className="text-sm font-semibold text-muted-foreground">
                {role === 'chicken' ? 'You hide. They hunt. You’re the referee.' : 'Find the chicken. Every wrong pub costs a pint.'}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label="Close" className="grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground">
                <X className="size-6" aria-hidden />
              </button>
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto px-5 py-4">
            {role === 'chicken' ? <ChickenGuide s={settings || {}} /> : <TeamGuide s={settings || {}} />}
          </div>
          <div className="border-t-2 px-5 py-3">
            <Dialog.Close asChild>
              <button
                type="button"
                className="sticker press min-h-12 w-full rounded-2xl border-2 border-hunt-edge bg-hunt font-display text-lg font-bold text-hunt-ink [--sticker-edge:var(--hunt-edge)]"
              >
                Got it
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// ---------------------------------------------------------------- building blocks
function Section({ emoji, title, children, tone }) {
  return (
    <section className={cn('mb-4 rounded-2xl border-2 p-4', tone === 'warn' ? 'border-alert-edge bg-alert/10' : 'border-border bg-card-2')}>
      <h3 className="mb-2 flex items-center gap-2 text-lg font-extrabold">
        <span aria-hidden>{emoji}</span> {title}
      </h3>
      <div className="space-y-2 font-semibold text-foreground/90">{children}</div>
    </section>
  );
}

function Steps({ items }) {
  return (
    <ol className="space-y-2">
      {items.map((it, i) => (
        <li key={i} className="flex gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-hunt font-display text-sm font-extrabold text-hunt-ink">{i + 1}</span>
          <span className="pt-0.5">{it}</span>
        </li>
      ))}
    </ol>
  );
}

function Items({ items }) {
  return (
    <ul className="space-y-2">
      {items.map(([k, v]) => (
        <li key={k}>
          <b className="font-extrabold">{k}</b> {v}
        </li>
      ))}
    </ul>
  );
}

const min = (n, fallback) => `${n ?? fallback} min`;

// ---------------------------------------------------------------- the chicken
function ChickenGuide({ s }) {
  return (
    <>
      <Section emoji="🎯" title="Your job">
        <p>
          You hide in one pub. Teams hunt you down pub by pub, and every wrong pub costs them a pint. You also referee:
          when a team says they’ve found you, you confirm it. The last team to find you loses.
        </p>
      </Section>

      <Section emoji="🥚" title="Before the start">
        <Steps
          items={[
            <>Tap <b>Hide here</b> on your pub, or tap it on the map. Only you can ever see it. You can change your mind until you start.</>,
            <>Tap <b>Share the team link</b> and send it to everyone hunting. Teams show up under <b>Teams in</b> as they join.</>,
            <>Need to change the pubs or rules? Tap <b>Change</b> on <b>Tonight’s rules</b>.</>,
            <>When everyone’s in, tap <b>Start the hunt</b>. Allow notifications when asked so you hear alerts.</>,
          ]}
        />
      </Section>

      <Section emoji="🏃" title="Your head start">
        <p>
          After you start, you get <b>{min(s.head_start_min, 15)}</b> to get to your pub. A countdown shows at the top.
          Teams can’t check in anywhere until it ends.
        </p>
      </Section>

      <Section emoji="🐔" title="When a team says they’ve found you" tone="warn">
        <p>A big card pops up at the top of your screen with their photo from outside the pub.</p>
        <Items
          items={[
            ['Yes', 'if they really are with you. They get their finishing place.'],
            ['No', 'if they’re wrong. They owe a pint at that pub and keep hunting.'],
          ]}
        />
        <p>Nothing happens until you answer, so keep an eye on your phone.</p>
      </Section>

      <Section emoji="📱" title="Your tabs">
        <Items
          items={[
            ['🗺️ Map:', 'every team’s last position and how long ago it was. A faded team hasn’t had the app open for a few minutes. Shrink the zone from here.'],
            ['👥 Teams:', 'who’s where, their players, and how many pubs they’ve done. Fix mistakes here: Players to change who’s on a team, Undo find, Remove a team.'],
            ['🔔 Alerts:', '🚨 a team is close to your pub, 🏃 a team left a wrong pub before finishing their pint, 🐔 someone says they’ve found you, 📍 check-ins.'],
            ['📷 Photos:', 'every check-in photo and empty-pint photo.'],
            ['💬 Clues:', 'send a hint to every team at once, like “I can hear a river”. Use them when the hunt goes quiet.'],
          ]}
        />
      </Section>

      <Section emoji="🔴" title="The zone">
        <p>
          Teams see a red circle that shrinks every <b>{min(s.shrink_interval_min, 30)}</b>. It always contains your pub but
          is never centred on it. Pubs outside it are greyed out for them. Tap <b>Shrink the zone</b> on the Map tab to shrink
          it early; that also restarts the timer.
        </p>
      </Section>

      <Section emoji="🏁" title="The end">
        <p>
          The game ends by itself when the last team is confirmed. That team loses. Everyone then sees the recap, with your pub
          revealed. <b>End game</b> at the bottom stops it early for everyone.
        </p>
      </Section>

      <Section emoji="💡" title="Tips">
        <Items
          items={[
            ['Keep the app open', 'so alerts come through, and keep your phone charged.'],
            ['On iPhone,', 'add the site to your home screen (Share → Add to Home Screen) for notifications.'],
            ['Lost your screen?', 'Log in again with your chicken username and password on the home page.'],
          ]}
        />
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- the teams
function TeamGuide({ s }) {
  return (
    <>
      <Section emoji="🎯" title="The goal">
        <p>
          The chicken is hiding in one of tonight’s pubs. Find them before the other teams. Every wrong pub you walk into
          costs your whole team a pint. The last team to find the chicken loses.
        </p>
      </Section>

      <Section emoji="🥚" title="Before it starts">
        <p>
          You wait for the chicken to start. Then they get a <b>{min(s.head_start_min, 15)}</b> head start and a countdown
          shows here. You can’t check in anywhere until it hits zero, but you can start walking.
        </p>
        <p>Tap <b>Turn on alerts</b> so you hear clues and zone shrinks.</p>
      </Section>

      <Section emoji="🍺" title="Checking a pub">
        <Steps
          items={[
            <>Tap a pub on the map, or <b>Check in</b> on the Pubs tab.</>,
            <>Outside the pub, take a <b>photo of the pub from outside</b>. That checks you in.</>,
            <>Go inside and look around properly.</>,
            <>Chicken there? Tap <b>Found the chicken!</b> Not there? Tap <b>No chicken here</b>.</>,
          ]}
        />
      </Section>

      <Section emoji="🔒" title="Wrong pub: drink up" tone="warn">
        <p>
          Each of you has a pint, and you have to stay at least <b>{min(s.pint_min, 15)}</b>, counted from your outside photo.
          When the timer ends, take a <b>photo of your empty pints</b> to move on.
        </p>
        <p>Don’t sneak off early: the chicken gets told if you leave before you’re done, and it goes in the recap.</p>
      </Section>

      <Section emoji="🐔" title="Found them?">
        <p>
          After <b>Found the chicken!</b> the chicken gets a pop-up to confirm, so stay where you are. If they say yes, you’ve
          finished and get your place. If they say no, it counts as a wrong pub: drink up.
        </p>
      </Section>

      <Section emoji="🔴" title="The zone">
        <p>
          The red circle on the map is where the chicken is. It shrinks every <b>{min(s.shrink_interval_min, 30)}</b>, and the
          chicken can shrink it early too. Pubs outside the circle go grey: don’t bother with those.
        </p>
      </Section>

      <Section emoji="📱" title="Your tabs">
        <Items
          items={[
            ['🧭 Hunt:', 'the map and what to do right now.'],
            ['💬 Clues:', 'hints from the chicken. You get a buzz when a new one comes in.'],
            ['📋 Pubs:', 'every pub, the ones in the zone first and nearest first. ✅ you’ve checked it, ⛔ outside the zone.'],
            ['👥 Team:', 'add or remove players if someone joins late or heads home.'],
          ]}
        />
      </Section>

      <Section emoji="💡" title="Tips">
        <Items
          items={[
            ['Keep the app open.', 'The chicken sees where you are, but only while the app is open. Close it and you show as gone quiet.'],
            ['More than one phone?', 'Join with the same team code and the exact same team name.'],
            ['On iPhone,', 'add the site to your home screen (Share → Add to Home Screen) for notifications.'],
          ]}
        />
      </Section>
    </>
  );
}
