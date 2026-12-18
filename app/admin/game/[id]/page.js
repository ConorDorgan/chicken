'use client';
import { use, useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Flag, Map as MapIcon, MessageCircle, Pencil, Plus, Siren, Trash2, Trophy, Users } from 'lucide-react';
import { toast } from 'sonner';
import Map from '@/components/Map';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BigNumber, Empty, ErrorNote, Hero, Panel, PlayerList, PlayersEditor, Row, Rows, Screen, TabBar, TeamPlayersEditor, TopBar, useConfirm } from '@/components/game-ui';
import { useLiveData, useNow } from '@/lib/hooks';
import { ensureSession, rpc, select, supabase } from '@/lib/supabase';
import { fmtAgo, fmtCountdown, fmtTime, inZone, TEAM_COLORS } from '@/lib/util';

// Admin monitor for one game. Spoiler-free by default, because the admin often plays too:
// the chicken's pub, team positions, find status and the alert feed only show after "Show everything".

const STALE_MS = 3 * 60 * 1000;
const revealKey = (id) => `ftc-admin-reveal-${id}`;

export default function AdminMonitor({ params }) {
  const { id } = use(params);
  const ask = useConfirm();
  const now = useNow(1000);
  const [auth, setAuth] = useState('loading'); // loading | ok | no
  const [reveal, setReveal] = useState(false);
  const [tab, setTab] = useState('teams');
  const [actionError, setActionError] = useState(null);

  useEffect(() => {
    try {
      setReveal(sessionStorage.getItem(revealKey(id)) === '1');
    } catch {}
    (async () => {
      try {
        await ensureSession();
        const me = await select(supabase().from('admins').select('uid'));
        setAuth(me.length ? 'ok' : 'no');
      } catch {
        setAuth('no');
      }
    })();
  }, [id]);

  // Admins can't subscribe to the secret tables, so besides game changes this polls every 10 s
  const { data, error, refresh } = useLiveData(auth === 'ok' ? id : null, ['games'], () => rpc('admin_monitor', { g: id, reveal }), 10000);
  useEffect(() => {
    if (auth === 'ok') refresh();
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  async function setRevealed(on) {
    if (on) {
      const ok = await ask({
        title: 'Show everything?',
        body: 'This shows where the chicken is hiding, where every team is, and who has found the chicken. Don’t do it if you’re playing!',
        action: 'Show everything',
        variant: 'alert',
      });
      if (!ok) return;
    }
    try {
      on ? sessionStorage.setItem(revealKey(id), '1') : sessionStorage.removeItem(revealKey(id));
    } catch {}
    setReveal(on);
    if (!on && tab === 'activity') setTab('teams');
  }

  async function act(fn, args, confirmOpts, success) {
    if (confirmOpts && !(await ask(confirmOpts))) return false;
    setActionError(null);
    try {
      await rpc(fn, args);
      if (success) toast.success(success);
      refresh();
      return true;
    } catch (e) {
      setActionError(e.message);
      throw e;
    }
  }

  if (auth === 'no') {
    return (
      <Screen>
        <Hero tone="plain" emoji="🛠️" title="Admins only" className="mt-8">
          <p className="font-semibold">Log in to Admin first, then open the game from the Games tab.</p>
          <Button variant="secondary" asChild><a href="/admin">Go to Admin</a></Button>
        </Hero>
      </Screen>
    );
  }
  if (error && !data) {
    return (
      <Screen>
        <ErrorNote>{error}</ErrorNote>
        <Button variant="secondary" asChild><a href="/admin"><ArrowLeft aria-hidden /> Back to Admin</a></Button>
      </Screen>
    );
  }
  if (!data) return <Screen><p className="pt-10 text-center font-bold text-muted-foreground">Loading…</p></Screen>;

  const { game, codes, pubs, zone, clues, progress, teams, chicken_pub: chickenPub, alerts } = data;
  const ended = game.status === 'ended';
  const colorOf = Object.fromEntries(teams.map((t, i) => [t.id, TEAM_COLORS[i % TEAM_COLORS.length]]));
  const headStartLeft = game.hunt_starts_at ? new Date(game.hunt_starts_at) - now : 0;
  const shrinkLeft = game.next_shrink_at ? new Date(game.next_shrink_at) - now : null;
  const pubsInZone = zone ? pubs.filter((p) => inZone(p, zone)).length : pubs.length;
  const totalPints = teams.reduce((a, t) => a + t.pints * Math.max(1, t.players?.length || 0), 0);

  return (
    <Screen tabs>
      <TopBar
        emoji="📡"
        tone="plain"
        title="Game monitor"
        sub={`${new Date(game.created_at).toLocaleDateString()} · ${codes?.team_code || ''}${codes?.chicken_username ? ` · 🐔 ${codes.chicken_username}` : ''}`}
        right={
          <Button size="sm" variant="ghost" asChild>
            <a href="/admin"><ArrowLeft aria-hidden /> Admin</a>
          </Button>
        }
      />

      {/* ------------------------------------------------ where the game is up to */}
      {game.status === 'setup' && (
        <Hero tone="plain" emoji="🐣" kicker="Being set up" title="The chicken is setting up">
          <p className="font-semibold text-muted-foreground">They’re picking pubs and rules from their setup link. Teams can already join.</p>
        </Hero>
      )}
      {game.status === 'lobby' && (
        <Hero tone="plain" emoji="🥚" kicker="Waiting" title="Waiting for the chicken to start">
          <p className="font-semibold text-muted-foreground">
            {game.chicken_ready ? 'The chicken has picked a pub and can start any time.' : 'The chicken hasn’t picked a pub yet.'}
          </p>
        </Hero>
      )}
      {game.status === 'live' && headStartLeft > 0 && (
        <Hero tone="head" kicker="Head start" title="The chicken is running…">
          <BigNumber>{fmtCountdown(headStartLeft)}</BigNumber>
          <p className="font-bold">Hunt opens at {fmtTime(game.hunt_starts_at)}</p>
        </Hero>
      )}
      {game.status === 'live' && headStartLeft <= 0 && (
        <Hero tone="hunt" kicker={`Live since ${fmtTime(game.started_at)}`} title={`${progress.found} of ${progress.total} teams have found the chicken`}>
          {shrinkLeft !== null && (
            <p className="font-bold">🔴 Zone shrinks in {fmtCountdown(shrinkLeft)} · {pubsInZone} of {pubs.length} pubs inside</p>
          )}
        </Hero>
      )}
      {ended && (
        <Hero tone="found" emoji="🏁" kicker="Finished" title="This game is over">
          <Button variant="secondary" asChild><a href={`/game/${id}/recap`}><Trophy aria-hidden /> See the recap</a></Button>
        </Hero>
      )}

      <div className="mb-4 grid grid-cols-3 gap-2 text-center">
        <Stat n={teams.length} l="teams" />
        <Stat n={teams.reduce((a, t) => a + (t.players?.length || 0), 0)} l="players" />
        <Stat n={totalPints} l="pints so far" />
      </div>

      <Panel
        className={reveal ? 'border-alert-edge' : ''}
        title={reveal ? '👀 Showing everything' : '🙈 Spoilers hidden'}
        action={
          <Button size="sm" variant={reveal ? 'secondary' : 'alert'} onClick={() => setRevealed(!reveal)}>
            {reveal ? <><EyeOff aria-hidden /> Hide</> : <><Eye aria-hidden /> Show everything</>}
          </Button>
        }
      >
        <p className="text-sm font-semibold text-muted-foreground">
          {reveal
            ? `The chicken is at ${chickenPub ? chickenPub.name : '(no pub picked yet)'}. Team positions, status and alerts are shown.`
            : 'The chicken’s pub, team positions, who’s found the chicken and the alert feed are hidden, in case you’re playing.'}
        </p>
      </Panel>

      <ErrorNote>{actionError}</ErrorNote>

      {tab === 'teams' && (
        <>
          <Panel title={`Teams (${teams.length})`}>
            {teams.length ? (
              <Rows>
                {teams.map((t) => (
                  <TeamRow key={t.id} t={t} color={colorOf[t.id]} reveal={reveal} now={now} ended={ended} act={act} />
                ))}
              </Rows>
            ) : (
              <Empty emoji="👀">No teams yet. Share the team link: {codes?.team_code}</Empty>
            )}
          </Panel>
          {!ended && <AddTeam gameId={id} act={act} />}
        </>
      )}

      {tab === 'map' && (
        <>
          <Map
            height="58vh"
            zone={zone}
            fitKey={`${reveal}`}
            pubs={pubs.map((p) => ({
              ...p,
              icon: reveal && chickenPub?.id === p.id ? '🐔' : '🍺',
              tone: reveal && chickenPub?.id === p.id ? 'chicken' : '',
              dim: zone ? !inZone(p, zone) : false,
            }))}
            people={
              reveal
                ? teams.map((t) => ({
                    id: t.id,
                    lat: t.lat,
                    lng: t.lng,
                    color: colorOf[t.id],
                    label: `${t.name} · ${fmtAgo(t.last_active_at, now)}`,
                    stale: !t.last_active_at || now - new Date(t.last_active_at) > STALE_MS,
                  }))
                : []
            }
          />
          <p className="mt-2 text-sm font-semibold text-muted-foreground">
            {zone ? 'The red circle is the current zone; greyed pubs are outside it.' : 'The zone appears once the chicken starts the game.'}
            {!reveal && ' Tap “Show everything” to see teams and the chicken.'}
          </p>
        </>
      )}

      {tab === 'clues' && (
        <Panel title="Clues sent" className="border-clue-edge">
          {clues.length ? (
            <Rows>
              {clues.map((c) => (
                <Row key={c.id} lead="💬" trail={<span className="text-sm font-bold text-muted-foreground">{fmtTime(c.created_at)}</span>}>
                  <span className="font-bold">{c.text}</span>
                </Row>
              ))}
            </Rows>
          ) : (
            <Empty emoji="🤫">No clues yet.</Empty>
          )}
        </Panel>
      )}

      {tab === 'activity' && reveal && (
        <Panel title="Activity">
          {alerts?.length ? (
            <Rows>
              {alerts.map((a) => (
                <Row key={a.id} lead={{ nearby: '🚨', left_early: '🏃', claim: '🐔', checkin: '📍', joined: '👋' }[a.kind] || '•'} trail={<span className="text-sm font-bold text-muted-foreground">{fmtTime(a.created_at)}</span>}>
                  <span className="font-bold">{a.message}</span>
                </Row>
              ))}
            </Rows>
          ) : (
            <Empty emoji="😴">Nothing yet.</Empty>
          )}
        </Panel>
      )}

      {!ended && (
        <Button
          block
          variant="ghost"
          className="mt-2"
          onClick={() =>
            act('admin_force_end', { g: id }, {
              title: 'End this game now?',
              body: 'Everyone jumps to the recap, and the chicken’s pub is revealed.',
              action: 'End game',
              variant: 'alert',
            }, 'Game ended').catch(() => {})
          }
        >
          <Flag aria-hidden /> End the game now
        </Button>
      )}

      <TabBar
        value={tab}
        onChange={setTab}
        items={[
          { key: 'teams', label: 'Teams', icon: Users },
          { key: 'map', label: 'Map', icon: MapIcon },
          { key: 'clues', label: 'Clues', icon: MessageCircle, badge: clues.length || 0 },
          ...(reveal ? [{ key: 'activity', label: 'Activity', icon: Siren }] : []),
        ]}
      />
    </Screen>
  );
}

function Stat({ n, l }) {
  return (
    <div className="sticker rounded-2xl border-2 bg-card px-2 py-3">
      <div className="font-display text-3xl leading-none font-extrabold tabular-nums">{n}</div>
      <div className="text-xs font-bold text-muted-foreground">{l}</div>
    </div>
  );
}

const STATUS = {
  hunting: ['Hunting', 'hunt'],
  inside: ['Checked in', 'head'],
  locked: ['Drinking 🍺', 'chicken'],
  pending: ['Says found', 'alert'],
  found: ['Found', 'found'],
};

function TeamRow({ t, color, reveal, now, ended, act }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(t.name);
  useEffect(() => setName(t.name), [t.name]);
  const stale = !t.last_active_at || now - new Date(t.last_active_at) > STALE_MS;
  const [label, variant] = STATUS[t.status] || [];

  return (
    <Row lead={<span className="size-4 rounded-full" style={{ background: color }} />} className="items-start">
      <div className="flex items-center gap-2">
        <b className="min-w-0 flex-1 truncate text-lg">{t.name}</b>
        {reveal && label && <Badge variant={variant}>{t.status === 'found' ? `Found #${t.finish_position}` : label}</Badge>}
      </div>
      <PlayerList players={t.players} />
      <p className="text-sm font-semibold text-muted-foreground">
        {reveal && t.current_pub ? `At ${t.current_pub} · ` : ''}
        {t.pubs_visited} {t.pubs_visited === 1 ? 'pub' : 'pubs'} · {t.pints} 🍺 each
        {t.left_early > 0 && <span className="text-alert"> · left early ×{t.left_early}</span>}
        {' · '}
        <span className={stale ? 'text-alert' : ''}>active {fmtAgo(t.last_active_at, now)}</span>
        {t.phones === 0 && ' · no phones joined yet'}
      </p>
      {!ended && (
        <Button size="sm" variant="secondary" className="mt-2" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Pencil aria-hidden /> {open ? 'Close' : 'Edit team'}
        </Button>
      )}
      {open && !ended && (
        <div className="pop-in mt-3 space-y-4 rounded-2xl border-2 border-border bg-card-2 p-3">
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              act('admin_rename_team', { t: t.id, new_name: name }, null, 'Team renamed').catch(() => {});
            }}
          >
            <Label htmlFor={`name-${t.id}`} className="font-extrabold">Team name</Label>
            <div className="flex gap-2">
              <Input id={`name-${t.id}`} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
              <Button type="submit" variant="found" disabled={!name.trim() || name.trim() === t.name}>Rename</Button>
            </div>
            <p className="text-xs font-semibold text-muted-foreground">Phones joining this team later need to type the new name.</p>
          </form>
          <div>
            <p className="mb-2 font-extrabold">Players</p>
            <TeamPlayersEditor
              id={`players-${t.id}`}
              players={t.players || []}
              onSave={(list) => act('admin_set_players', { t: t.id, players: list }, null, `${t.name} updated`)}
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              act('admin_remove_team', { t: t.id }, {
                title: `Remove ${t.name}?`,
                body: 'They drop out of the game and the recap. Their phones stop working for this game.',
                action: 'Remove team',
                variant: 'alert',
              }, `${t.name} removed`).catch(() => {})
            }
          >
            <Trash2 aria-hidden /> Remove team
          </Button>
        </div>
      )}
    </Row>
  );
}

function AddTeam({ gameId, act }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [players, setPlayers] = useState([]);
  const [busy, setBusy] = useState(false);

  async function add(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await act('admin_add_team', { g: gameId, team_name: name, players }, null, `${name.trim()} added`);
      setName('');
      setPlayers([]);
      setOpen(false);
    } catch {}
    setBusy(false);
  }

  if (!open) {
    return (
      <Button block variant="secondary" onClick={() => setOpen(true)}>
        <Plus aria-hidden /> Add a team
      </Button>
    );
  }
  return (
    <Panel title="Add a team">
      <form className="space-y-3" onSubmit={add}>
        <div className="space-y-1.5">
          <Label htmlFor="new-team" className="font-extrabold">Team name</Label>
          <Input id="new-team" maxLength={40} placeholder="e.g. Night Owls" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-team-player" className="font-extrabold">Players</Label>
          <PlayersEditor id="new-team-player" value={players} onChange={setPlayers} />
        </div>
        <p className="text-sm font-semibold text-muted-foreground">
          Their phone joins it with the team code and this exact team name.
        </p>
        <div className="flex gap-2">
          <Button className="flex-1" variant="found" disabled={busy || !name.trim() || players.length === 0}><Plus aria-hidden /> Add team</Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
        </div>
      </form>
    </Panel>
  );
}
