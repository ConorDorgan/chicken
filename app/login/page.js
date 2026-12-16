'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorNote, Screen } from '@/components/game-ui';
import { rpc } from '@/lib/supabase';
import { rememberGame } from '@/lib/util';

// The chicken logs in here on the day with the username and password they made in setup
export default function ChickenLogin() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [pw, setPw] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const g = await rpc('chicken_login', { username: username.trim(), password: pw });
      rememberGame(g, 'chicken');
      router.push(`/game/${g}/chicken`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <section className="pt-6 pb-6 text-center">
        <div className="bob mb-2 text-7xl" aria-hidden>🐔</div>
        <h1 className="text-4xl font-extrabold">Chicken login</h1>
        <p className="mx-auto mt-1 max-w-xs font-semibold text-muted-foreground">
          Log in with the username and password you made when you set up the game.
        </p>
      </section>
      <form onSubmit={submit} className="pop-in sticker space-y-4 rounded-3xl border-2 border-chick-edge bg-card p-5">
        <div className="space-y-2">
          <Label htmlFor="username" className="text-base font-extrabold">Username</Label>
          <Input id="username" autoCapitalize="none" autoComplete="username" autoCorrect="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password" className="text-base font-extrabold">Password</Label>
          <Input id="password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <Button size="lg" block variant="chicken" disabled={busy || !username.trim() || !pw}>
          <KeyRound aria-hidden /> {busy ? 'Logging in…' : 'Log in'}
        </Button>
        <p className="text-sm font-semibold text-muted-foreground">
          Forgotten it? Whoever organised the game can give you your chicken code (EGG-…) from the admin page. Enter it on the home page instead.
        </p>
      </form>
      <p className="mt-6 text-center">
        <a href="/" className="inline-flex min-h-11 items-center px-3 font-bold text-muted-foreground">← Home</a>
      </p>
    </Screen>
  );
}
