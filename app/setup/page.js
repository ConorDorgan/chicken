'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Check, Copy, KeyRound, MapPin, Minus, Plus, Search, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import Map from '@/components/Map';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Empty, ErrorNote, Hero, Panel, Row, Rows, Screen } from '@/components/game-ui';
import { ensureSession, rpc, select, supabase } from '@/lib/supabase';
import { distM, rememberGame } from '@/lib/util';
import { CORK_PUBS } from '@/lib/osm';
import { cn } from '@/lib/utils';

// The chicken's setup link: /setup?code=HATCH-XXXXXX (first time), or /setup?game=<id> (change things later).
// Walks the chicken through the pubs and rules, then has them make a username and password for the day.

const sameSpot = (a, b) => distM(a, b) < 35 || (a.name.toLowerCase() === b.name.toLowerCase() && distM(a, b) < 200);

const STEPS = [
  { key: 'welcome', label: 'Welcome' },
  { key: 'pubs', label: 'Pubs' },
  { key: 'timing', label: 'Timings' },
  { key: 'zone', label: 'Zone' },
  { key: 'alerts', label: 'Alerts' },
  { key: 'finish', label: 'Login' },
];

export default function Setup() {
  const router = useRouter();
  const [phase, setPhase] = useState('loading'); // loading | error | wizard | done
  const [error, setError] = useState(null);
  const [gameId, setGameId] = useState(null);
  const [mode, setMode] = useState('setup'); // setup (first time) | edit (already set up, before the start)
  const [step, setStep] = useState(0);
  const [masterPubs, setMasterPubs] = useState([]);
  const [chosen, setChosen] = useState(() => new globalThis.Map()); // key -> { name, lat, lng, street }
  const [settings, setSettings] = useState(null);
  const [teamCode, setTeamCode] = useState(null);
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [stepError, setStepError] = useState(null);
  const [setupCode, setSetupCode] = useState(null);

  // Run a setup call as the chicken. If this phone had to sign in again (a new identity),
  // reopen the setup link behind the scenes so it's the chicken again, then retry.
  async function asChicken(fn, args) {
    try {
      return await rpc(fn, args);
    } catch (e) {
      if (!setupCode || !/only the chicken/i.test(e.message)) throw e;
      await rpc('setup_open', { code: setupCode });
      return rpc(fn, args);
    }
  }

  useEffect(() => {
    (async () => {
      try {
        await ensureSession();
        const params = new URLSearchParams(window.location.search);
        const code = params.get('code');
        let g = params.get('game');
        if (code) {
          g = await rpc('setup_open', { code });
          setSetupCode(code);
        }
        if (!g) throw new Error('This link is missing its setup code. Ask whoever sent it for a new one.');
        const sb = supabase();
        const [game, gp, master, codes] = await Promise.all([
          select(sb.from('games').select('id, status, settings').eq('id', g).single()),
          select(sb.from('game_pubs').select('pubs(*)').eq('game_id', g)),
          select(sb.from('pubs').select('*').order('name')),
          rpc('chicken_codes', { g }),
        ]);
        if (!codes?.length) throw new Error('This phone isn’t the chicken for this game. Open your setup link, or log in as the chicken.');
        if (game.status === 'live') return router.replace(`/game/${g}/chicken`);
        if (game.status === 'ended') return router.replace(`/game/${g}/recap`);
        setGameId(g);
        setMode(game.status === 'setup' ? 'setup' : 'edit');
        setStep(game.status === 'setup' ? 0 : 1);
        setSettings(game.settings);
        setMasterPubs(master);
        setTeamCode(codes[0].team_code);
        setUsername(codes[0].username || '');
        rememberGame(g, 'chicken');

        // tick the pubs already in this game, matching them to the Cork list where we can
        const picked = new globalThis.Map();
        for (const { pubs: p } of gp) {
          if (!p) continue;
          const osm = CORK_PUBS.find((c) => sameSpot(c, p));
          picked.set(osm ? osm.osmId : `db:${p.id}`, { name: p.name, lat: p.lat, lng: p.lng, street: osm?.street || '' });
        }
        setChosen(picked);
        setPhase('wizard');
      } catch (e) {
        setError(e.message);
        setPhase('error');
      }
    })();
  }, [router]);

  const pubList = [...chosen.values()];

  async function savePubs() {
    await asChicken('setup_save', { g: gameId, pubs: pubList.map(({ name, lat, lng }) => ({ name, lat, lng })), settings: null });
  }
  async function saveSettings() {
    await asChicken('setup_save', { g: gameId, pubs: null, settings });
  }

  async function next() {
    setStepError(null);
    setBusy(true);
    try {
      const key = STEPS[step].key;
      if (key === 'pubs') {
        if (pubList.length < 2) throw new Error('Pick at least 2 pubs.');
        await savePubs();
      }
      if (key === 'timing' || key === 'zone' || key === 'alerts') await saveSettings();
      setStep(step + 1);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setStepError(e.message);
    }
    setBusy(false);
  }

  function back() {
    setStepError(null);
    setStep(Math.max(mode === 'edit' ? 1 : 0, step - 1));
    window.scrollTo({ top: 0 });
  }

  if (phase === 'loading') return <Screen><p className="pt-10 text-center font-bold text-muted-foreground">Loading…</p></Screen>;
  if (phase === 'error') {
    return (
      <Screen>
        <Hero tone="plain" emoji="🥚" title="Can’t open setup" className="mt-8">
          <p className="font-semibold">{error}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="chicken" asChild><a href="/login"><KeyRound aria-hidden /> Chicken login</a></Button>
            <Button variant="secondary" asChild><a href="/">Home</a></Button>
          </div>
        </Hero>
      </Screen>
    );
  }
  if (phase === 'done') return <Done gameId={gameId} teamCode={teamCode} username={username} />;

  const key = STEPS[step].key;
  const visibleSteps = mode === 'edit' ? STEPS.slice(1) : STEPS;
  const current = visibleSteps.findIndex((s) => s.key === key);

  return (
    <Screen>
      <header className="mb-4">
        <div className="mb-2 flex items-center gap-3">
          <span className="sticker grid size-12 shrink-0 place-items-center rounded-2xl border-2 border-chick-edge bg-chick text-2xl [--sticker-edge:var(--chick-edge)]">🐔</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-extrabold">{mode === 'edit' ? 'Change the game' : 'Set up your game'}</h1>
            <p className="truncate text-sm font-semibold text-muted-foreground">
              Step {current + 1} of {visibleSteps.length} · {mode === 'edit' && key === 'finish' ? 'Review' : STEPS[step].label}
            </p>
          </div>
          {mode === 'edit' && (
            <Button size="icon" variant="ghost" aria-label="Close" onClick={() => router.push(`/game/${gameId}/chicken`)}><X aria-hidden /></Button>
          )}
        </div>
        <ol className="flex gap-1.5" aria-label="Progress">
          {visibleSteps.map((s, i) => (
            <li
              key={s.key}
              aria-current={i === current ? 'step' : undefined}
              className={cn('h-2 flex-1 rounded-full transition-colors', i <= current ? 'bg-chick' : 'bg-card-2')}
            >
              <span className="sr-only">{mode === 'edit' && s.key === 'finish' ? 'Review' : s.label}</span>
            </li>
          ))}
        </ol>
      </header>

      {key === 'welcome' && <Welcome />}
      {key === 'pubs' && <PubsStep master={masterPubs} chosen={chosen} setChosen={setChosen} />}
      {key === 'timing' && <TimingStep s={settings} set={setSettings} />}
      {key === 'zone' && <ZoneStep s={settings} set={setSettings} pubs={pubList} />}
      {key === 'alerts' && <AlertsStep s={settings} set={setSettings} />}
      {key === 'finish' && (
        mode === 'setup' ? (
          <FinishStep
            gameId={gameId}
            call={asChicken}
            pubs={pubList}
            s={settings}
            username={username}
            setUsername={setUsername}
            onDone={(tc) => {
              setTeamCode(tc);
              setPhase('done');
              window.scrollTo({ top: 0 });
            }}
            onBack={back}
          />
        ) : (
          <>
            <Summary pubs={pubList} s={settings} />
            <Button size="lg" block variant="chicken" onClick={() => router.push(`/game/${gameId}/chicken`)}>
              <Check aria-hidden /> All saved, back to my game
            </Button>
            <Button block variant="ghost" className="mt-2" onClick={back}><ArrowLeft aria-hidden /> Back</Button>
          </>
        )
      )}

      <ErrorNote>{stepError}</ErrorNote>

      {key !== 'finish' && (
        <div className="sticky bottom-0 -mx-4 mt-4 flex gap-2 bg-background/90 px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur">
          {step > (mode === 'edit' ? 1 : 0) && (
            <Button size="lg" variant="secondary" onClick={back} aria-label="Back"><ArrowLeft aria-hidden /></Button>
          )}
          <Button size="lg" variant="chicken" className="flex-1" disabled={busy || (key === 'pubs' && pubList.length < 2)} onClick={next}>
            {key === 'welcome' ? 'Let’s go' : key === 'pubs' && pubList.length < 2 ? `Pick ${2 - pubList.length} more` : busy ? 'Saving…' : 'Next'}
            <ArrowRight aria-hidden />
          </Button>
        </div>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- step 0: welcome
function Welcome() {
  return (
    <>
      <Hero tone="chicken" emoji="🐔" kicker="You’re the chicken" title="Let’s set up the hunt">
        <p className="font-semibold">
          On the night you hide in a pub. Everyone else hunts you in teams, and every wrong pub costs them a pint.
          The last team to find you loses.
        </p>
      </Hero>
      <Panel title="This takes about 3 minutes">
        <Rows>
          <Row lead="🍺"><p className="font-bold">Pick the pubs</p><p className="text-sm font-semibold text-muted-foreground">Where you might hide, and where they’ll search.</p></Row>
          <Row lead="⏱️"><p className="font-bold">Set the timings</p><p className="text-sm font-semibold text-muted-foreground">Your head start, and how long teams must stay in a wrong pub.</p></Row>
          <Row lead="🔴"><p className="font-bold">Set the zone</p><p className="text-sm font-semibold text-muted-foreground">How often the search area shrinks, and how small it gets.</p></Row>
          <Row lead="🚨"><p className="font-bold">Set your alerts</p><p className="text-sm font-semibold text-muted-foreground">When you get warned that a team is close.</p></Row>
          <Row lead="🔑"><p className="font-bold">Make your login</p><p className="text-sm font-semibold text-muted-foreground">A username and password to start the game on the day.</p></Row>
        </Rows>
      </Panel>
      <p className="px-1 text-sm font-semibold text-muted-foreground">
        You don’t pick your hiding pub now. You do that on the day, just before you start, so nobody can peek.
        Everything is saved as you go, so you can close this and come back to the same link.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- step 1: pubs
function PubsStep({ master, chosen, setChosen }) {
  const [filter, setFilter] = useState('');
  const [onlyChosen, setOnlyChosen] = useState(false);
  const [pinMode, setPinMode] = useState(false);
  const [draft, setDraft] = useState(null);
  const [name, setName] = useState('');

  // Every pub in Cork, plus any pubs on the organiser's list that aren't in it (by-hand pins)
  const all = useMemo(() => {
    const extra = master
      .filter((p) => !CORK_PUBS.some((c) => sameSpot(c, p)))
      .map((p) => ({ key: `db:${p.id}`, name: p.name, lat: p.lat, lng: p.lng, street: '' }));
    const custom = [...chosen.entries()]
      .filter(([k]) => k.startsWith('pin:'))
      .map(([key, p]) => ({ key, ...p }));
    return [...CORK_PUBS.map((c) => ({ key: c.osmId, name: c.name, lat: c.lat, lng: c.lng, street: c.street })), ...extra, ...custom].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }, [master, chosen]);

  function toggle(p) {
    const n = new globalThis.Map(chosen);
    if (n.has(p.key)) n.delete(p.key);
    else n.set(p.key, { name: p.name, lat: p.lat, lng: p.lng, street: p.street });
    setChosen(n);
  }

  function addPin() {
    const n = new globalThis.Map(chosen);
    n.set(`pin:${Date.now()}`, { name: name.trim(), lat: draft.lat, lng: draft.lng, street: '' });
    setChosen(n);
    setDraft(null);
    setName('');
    setPinMode(false);
  }

  const q = filter.trim().toLowerCase();
  const shown = all.filter(
    (p) => (!onlyChosen || chosen.has(p.key)) && (!q || p.name.toLowerCase().includes(q) || p.street.toLowerCase().includes(q))
  );

  const mapPubs = all.map((p) =>
    chosen.has(p.key)
      ? { id: p.key, key: p.key, name: p.name, lat: p.lat, lng: p.lng, icon: '🍺', tone: 'checked' }
      : { id: p.key, key: p.key, name: p.name, lat: p.lat, lng: p.lng, small: true, noFit: chosen.size > 0 }
  );
  if (draft) mapPubs.push({ id: 'draft', name: name || 'New pub', ...draft, icon: '📍', highlight: true });

  return (
    <>
      <h2 className="text-3xl font-extrabold">Which pubs are in play?</h2>
      <p className="mb-3 font-semibold text-muted-foreground">
        Tap grey dots on the map, or tick pubs in the list. 🍺 pins are in. Pick pubs within walking distance of
        each other; <strong className="text-foreground">8 to 15</strong> makes a good night.
      </p>
      <Map
        height="45vh"
        pubs={mapPubs}
        fitKey={chosen.size ? 'chosen' : 'all'}
        onPubClick={(p) => {
          if (p.id === 'draft') return;
          const hit = all.find((x) => x.key === p.key);
          if (hit) toggle(hit);
        }}
        onMapClick={(ll) => pinMode && setDraft(ll)}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Badge variant={chosen.size >= 2 ? 'found' : 'hunt'}>{chosen.size} picked</Badge>
        <Button size="sm" variant={pinMode ? 'chicken' : 'ghost'} onClick={() => { setPinMode(!pinMode); setDraft(null); }}>
          <MapPin aria-hidden /> {pinMode ? 'Tap the map to drop a pin' : 'Pub missing? Drop a pin'}
        </Button>
        {chosen.size > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setChosen(new globalThis.Map())}>Clear all</Button>
        )}
      </div>

      {draft && (
        <Panel className="pop-in mt-4 border-chick-edge">
          <div className="space-y-3">
            <Label htmlFor="pubname" className="text-base font-extrabold">Name this pub</Label>
            <Input id="pubname" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. The Corner House" />
            <div className="flex gap-2">
              <Button className="flex-1" variant="found" disabled={!name.trim()} onClick={addPin}><Plus aria-hidden /> Add pub</Button>
              <Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
            </div>
          </div>
        </Panel>
      )}

      <Panel className="mt-4">
        <div className="relative mb-2">
          <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="pl-11" placeholder="Search by name or street…" aria-label="Search pubs" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <div className="mb-1 flex gap-2">
          <Button size="sm" variant={onlyChosen ? 'secondary' : 'ghost'} onClick={() => setOnlyChosen(false)}>All pubs</Button>
          <Button size="sm" variant={onlyChosen ? 'ghost' : 'secondary'} className={cn(!onlyChosen && 'opacity-80')} onClick={() => setOnlyChosen(true)}>
            Picked ({chosen.size})
          </Button>
        </div>
        {shown.length ? (
          <Rows>
            {shown.slice(0, 150).map((p) => (
              <Row key={p.key}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3">
                  <Checkbox checked={chosen.has(p.key)} onCheckedChange={() => toggle(p)} />
                  <span className="min-w-0">
                    <span className="block font-bold">{p.name}</span>
                    {p.street && <span className="block text-sm font-semibold text-muted-foreground">{p.street}</span>}
                  </span>
                </label>
              </Row>
            ))}
          </Rows>
        ) : (
          <Empty emoji="🔍">{onlyChosen ? 'Nothing picked yet.' : `No pubs match “${filter}”. Missing one? Drop a pin.`}</Empty>
        )}
        {shown.length > 150 && (
          <p className="pt-2 text-center text-sm font-semibold text-muted-foreground">Showing 150 of {shown.length}. Search to narrow it down.</p>
        )}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- number picker
function Stepper({ id, label, help, value, onChange, min, max, step = 1, unit, presets = [], format = (v) => v }) {
  const n = Number(value);
  const clamp = (v) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const set = (v) => onChange(Number(clamp(v).toFixed(2)));
  return (
    <Panel>
      <Label htmlFor={id} className="text-lg font-extrabold">{label}</Label>
      {help && <p className="mt-0.5 text-sm font-semibold text-muted-foreground">{help}</p>}
      <div className="mt-3 flex items-center gap-3">
        <Button size="icon" variant="secondary" aria-label={`Less ${label}`} disabled={n <= min} onClick={() => set(n - step)}><Minus aria-hidden /></Button>
        <div className="flex-1 text-center">
          <output id={id} aria-live="polite" className="font-display text-5xl leading-none font-extrabold tabular-nums">{format(n)}</output>
          <p className="text-sm font-bold text-muted-foreground">{unit}</p>
        </div>
        <Button size="icon" variant="secondary" aria-label={`More ${label}`} disabled={n >= max} onClick={() => set(n + step)}><Plus aria-hidden /></Button>
      </div>
      {presets.length > 0 && (
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {presets.map((p) => (
            <Button key={p} size="sm" variant={Math.abs(p - n) < 1e-9 ? 'chicken' : 'ghost'} onClick={() => set(p)}>{format(p)}</Button>
          ))}
        </div>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- step 2: timings
function TimingStep({ s, set }) {
  const upd = (k) => (v) => set({ ...s, [k]: v });
  return (
    <>
      <h2 className="text-3xl font-extrabold">Timings</h2>
      <p className="mb-3 font-semibold text-muted-foreground">How long you get to hide, and how long a wrong pub holds a team.</p>
      <Stepper
        id="head_start_min"
        label="🏃 Your head start"
        help="After you tap Start, teams wait this long before they can check in anywhere. Long enough to walk to your pub."
        value={s.head_start_min}
        onChange={upd('head_start_min')}
        min={0}
        max={120}
        step={5}
        unit="minutes"
        presets={[10, 15, 20, 30]}
      />
      <Stepper
        id="pint_min"
        label="🍺 Minimum time in a wrong pub"
        help="A team that checks into a pub without you must stay at least this long (and photograph their empty pints) before they can leave."
        value={s.pint_min}
        onChange={upd('pint_min')}
        min={0}
        max={120}
        step={5}
        unit="minutes"
        presets={[10, 15, 20, 30]}
      />
    </>
  );
}

// ---------------------------------------------------------------- step 3: zone
const fmtDist = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);

function startZone(pubs) {
  if (pubs.length < 1) return null;
  const lat = pubs.reduce((a, p) => a + p.lat, 0) / pubs.length;
  const lng = pubs.reduce((a, p) => a + p.lng, 0) / pubs.length;
  const r = Math.max(...pubs.map((p) => distM(p, { lat, lng }))) * 1.15 + 150; // same as the server
  return { center_lat: lat, center_lng: lng, radius_m: r };
}

function ZoneStep({ s, set, pubs }) {
  const upd = (k) => (v) => set({ ...s, [k]: v });
  const zone = startZone(pubs);
  // the zone has to leave at least one pub out, or it could never shrink
  const maxFloor = Math.max(1, Math.min(10, pubs.length - 1));
  useEffect(() => {
    if (s.zone_floor_pubs > maxFloor) set({ ...s, zone_floor_pubs: maxFloor });
  }, [maxFloor, s, set]);
  const floor = Math.min(s.zone_floor_pubs, maxFloor);
  const stages = zone
    ? Array.from({ length: 5 }, (_, i) => ({
        at: s.head_start_min + s.shrink_interval_min * i,
        width: 2 * zone.radius_m * s.shrink_factor ** i,
      }))
    : [];

  return (
    <>
      <h2 className="text-3xl font-extrabold">The zone</h2>
      <p className="mb-3 font-semibold text-muted-foreground">
        A red circle on the teams’ map. It starts around all your pubs, then keeps shrinking. You’re always inside it,
        but never in the middle. Pubs outside it are greyed out, so the hunt closes in on you.
      </p>
      <Map height="34vh" fitZone fitKey={`zone-${pubs.length}`} zone={zone} pubs={pubs.map((p, i) => ({ id: i, ...p, icon: '🍺' }))} />

      <Stepper
        id="shrink_interval_min"
        label="⏲️ Shrinks every"
        help="The first shrink happens this long after the head start ends. You can also shrink it yourself any time during the game."
        value={s.shrink_interval_min}
        onChange={upd('shrink_interval_min')}
        min={5}
        max={240}
        step={5}
        unit="minutes"
        presets={[20, 30, 45, 60]}
      />
      <Stepper
        id="shrink_factor"
        label="🎯 Each new zone is"
        help="Smaller means it closes in faster. 60% is a good middle."
        value={s.shrink_factor}
        onChange={upd('shrink_factor')}
        min={0.3}
        max={0.9}
        step={0.05}
        unit="the size of the last one"
        format={(v) => `${Math.round(v * 100)}%`}
        presets={[0.5, 0.6, 0.7, 0.8]}
      />
      <Stepper
        id="zone_floor_pubs"
        label="🛑 Stop shrinking at"
        help="The zone never gets so small that fewer than this many pubs are left inside it. Lower is harder for the teams."
        value={s.zone_floor_pubs}
        onChange={upd('zone_floor_pubs')}
        min={1}
        max={maxFloor}
        step={1}
        unit={s.zone_floor_pubs === 1 ? 'pub left' : 'pubs left'}
        presets={[2, 3, 4].filter((n) => n <= maxFloor)}
      />

      {zone && (
        <Panel title="How it plays out">
          <Rows>
            {stages.map((st, i) => (
              <Row key={i} lead={i === 0 ? '⭕' : '🔴'}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold">{i === 0 ? 'Hunt opens' : `${st.at} min in`}</span>
                  <span className="font-semibold text-muted-foreground">{fmtDist(st.width)} across</span>
                </div>
              </Row>
            ))}
          </Rows>
          <p className="pt-2 text-sm font-semibold text-muted-foreground">
            …until about {floor} {floor === 1 ? 'pub is' : 'pubs are'} left inside. The real zones drift off-centre around your pub, so the
            teams can’t just walk to the middle.
          </p>
        </Panel>
      )}
    </>
  );
}

// ---------------------------------------------------------------- step 4: alerts
function AlertsStep({ s, set }) {
  const upd = (k) => (v) => set({ ...s, [k]: v });
  return (
    <>
      <h2 className="text-3xl font-extrabold">Your alerts</h2>
      <p className="mb-3 font-semibold text-muted-foreground">
        Teams share their location while the app is open. You get a buzz when they come close, or cheat.
      </p>
      <Stepper
        id="nearby_m"
        label="🚨 “Team nearby” warning"
        help="You get warned when a team comes this close to your pub."
        value={s.nearby_m}
        onChange={upd('nearby_m')}
        min={25}
        max={500}
        step={25}
        unit="metres"
        presets={[50, 75, 100, 150]}
      />
      <Stepper
        id="left_early_m"
        label="🏃 “Left early” warning"
        help="You get told if a team wanders this far from a wrong pub before their time is up. It goes on their record in the recap."
        value={s.left_early_m}
        onChange={upd('left_early_m')}
        min={25}
        max={500}
        step={25}
        unit="metres"
        presets={[50, 100, 150, 200]}
      />
    </>
  );
}

// ---------------------------------------------------------------- summary
function Summary({ pubs, s }) {
  const rows = [
    ['🍺', 'Pubs', `${pubs.length} picked`],
    ['🏃', 'Your head start', `${s.head_start_min} min`],
    ['⏱️', 'Minimum time in a wrong pub', `${s.pint_min} min`],
    ['⏲️', 'Zone shrinks every', `${s.shrink_interval_min} min`],
    ['🎯', 'Each new zone', `${Math.round(s.shrink_factor * 100)}% of the last`],
    ['🛑', 'Stops shrinking at', `${s.zone_floor_pubs} pubs`],
    ['🚨', 'Nearby warning', `${s.nearby_m} m`],
    ['🏃', 'Left-early warning', `${s.left_early_m} m`],
  ];
  return (
    <Panel title="Your game">
      <Rows>
        {rows.map(([e, k, v]) => (
          <Row key={k} lead={e}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-bold">{k}</span>
              <span className="text-right font-extrabold whitespace-nowrap">{v}</span>
            </div>
          </Row>
        ))}
      </Rows>
    </Panel>
  );
}

// ---------------------------------------------------------------- step 5: login
function FinishStep({ gameId, call, pubs, s, username, setUsername, onDone, onBack }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const userOk = /^[A-Za-z0-9._-]{3,30}$/.test(username.trim());
  const problem = !username.trim()
    ? null
    : !userOk
      ? 'Usernames are 3 to 30 letters or numbers (dots, dashes and underscores are fine, no spaces).'
      : pw && pw.length < 6
        ? 'Password must be at least 6 characters.'
        : pw2 && pw !== pw2
          ? 'The passwords don’t match.'
          : null;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const tc = await call('setup_finish', { g: gameId, username: username.trim(), password: pw });
      onDone(tc);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <h2 className="text-3xl font-extrabold">Last thing: your login</h2>
      <p className="mb-3 font-semibold text-muted-foreground">
        On the day you log in with this on any phone to pick your pub and start the game. Nobody else can start it.
      </p>
      <Summary pubs={pubs} s={s} />
      <form onSubmit={submit} className="pop-in sticker space-y-4 rounded-3xl border-2 border-chick-edge bg-card p-5">
        <div className="space-y-2">
          <Label htmlFor="username" className="text-base font-extrabold">Username</Label>
          <Input id="username" autoCapitalize="none" autoComplete="username" autoCorrect="off" spellCheck={false} maxLength={30} placeholder="e.g. bigchicken" value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password" className="text-base font-extrabold">Password</Label>
          <Input id="password" type="password" autoComplete="new-password" placeholder="6+ characters" value={pw} onChange={(e) => setPw(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password2" className="text-base font-extrabold">Password again</Label>
          <Input id="password2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </div>
        <ErrorNote>{problem || error}</ErrorNote>
        <Button size="lg" block variant="chicken" disabled={busy || !!problem || !userOk || pw.length < 6 || pw !== pw2}>
          <Check aria-hidden /> {busy ? 'Saving…' : 'Finish setup'}
        </Button>
      </form>
      <Button block variant="ghost" className="mt-2" onClick={onBack}><ArrowLeft aria-hidden /> Back</Button>
    </>
  );
}

// ---------------------------------------------------------------- done
function Done({ gameId, teamCode, username }) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const loginLink = `${origin}/login`;
  const teamLink = `${origin}/?code=${teamCode}`;

  async function share(text, url, label) {
    try {
      if (navigator.share) {
        await navigator.share({ text, url });
        return;
      }
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
    navigator.clipboard?.writeText(`${text} ${url}`);
    toast.success(`${label} copied`);
  }

  return (
    <Screen>
      <Hero tone="found" emoji="🎉" kicker="All set" title="Your game is ready" className="mt-4">
        <p className="font-semibold">You’re logged in as <strong>{username}</strong>. Keep your password safe: you need it on the day.</p>
      </Hero>

      <Panel title="On the day">
        <Rows>
          <Row lead="1️⃣"><p className="font-bold">Open the chicken login</p><p className="text-sm font-semibold break-all text-muted-foreground">{loginLink}</p></Row>
          <Row lead="2️⃣"><p className="font-bold">Log in as {username}</p></Row>
          <Row lead="3️⃣"><p className="font-bold">Pick your hiding pub</p><p className="text-sm font-semibold text-muted-foreground">Only you ever see it.</p></Row>
          <Row lead="4️⃣"><p className="font-bold">Tap Start the hunt</p><p className="text-sm font-semibold text-muted-foreground">Your head start begins, then the teams come looking.</p></Row>
        </Rows>
        <Button block variant="secondary" className="mt-3" onClick={() => share('Find the Chicken 🐔 chicken login:', loginLink, 'Login link')}>
          <Copy aria-hidden /> Save the login link
        </Button>
      </Panel>

      <Panel title="Invite the teams" className="border-hunt-edge">
        <p className="mb-2 font-semibold text-muted-foreground">Send this link to everyone hunting you. They can join any time before you start.</p>
        <p className="font-display text-4xl font-extrabold tracking-widest">{teamCode}</p>
        <p className="mb-3 text-sm font-semibold break-all text-muted-foreground">{teamLink}</p>
        <Button block onClick={() => share('Find the Chicken 🐔 join the hunt here:', teamLink, 'Join link')}>
          <Share2 aria-hidden /> Share the team link
        </Button>
      </Panel>

      <Button size="lg" block variant="chicken" asChild>
        <a href={`/game/${gameId}/chicken`}>Go to my game <ArrowRight aria-hidden /></a>
      </Button>
    </Screen>
  );
}
