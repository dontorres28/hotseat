import { useEffect, useRef, useState } from 'react';
import { socket } from './socket.js';
import { LangCtx, useT, LANGS } from './i18n.js';

const MODES = [
  { id: 'chill', emoji: '😎' },
  { id: 'roast', emoji: '🔥' },
  { id: 'spicy', emoji: '🌶️' },
  { id: 'chaos', emoji: '🎲' },
  { id: 'duel', emoji: '⚔️' },
  { id: 'sober', emoji: '🧃' },
];

const LS = 'hotseat.session';
const LS_LANG = 'hotseat.lang';
const LS_AGE = 'hotseat.age';

// Legal docs (English). Templates — have a lawyer review for your jurisdiction.
const OPERATOR = 'the HOT SEAT team'; // GDPR "data controller" — swap for a legal entity name once you form one
const CONTACT = 'hot-seat.game@proton.me'; // dedicated project inbox for legal / data-protection requests
const LEGAL = {
  updated: 'Last updated: November 2025',
  terms: {
    title: 'Terms of Use',
    body: [
      'HOT SEAT is a free social party game intended for adults of legal drinking age in their location (18+, or 21+ where that is the legal drinking age). By using it you confirm you meet that age.',
      'The game may suggest drinking as a light-hearted forfeit. Drinking is never required: every round offers a non-drinking dare instead, and you can choose Sober mode. You play entirely at your own choice and risk.',
      'Assumption of risk & limitation of liability: you are solely responsible for your own conduct and for deciding whether, what, and how much to drink. To the fullest extent permitted by law, the creators of HOT SEAT accept no liability for any injury, loss, or damage arising from use of the game, including anything related to alcohol consumption. Never drink and drive. Know your limit.',
      'User content: players may submit their own questions. You are responsible for what you submit; do not submit unlawful, hateful, or offensive content. Submissions are filtered automatically but we do not guarantee moderation and are not responsible for user-generated content.',
      'The game is provided "as is", without warranties of any kind. We may change or discontinue it at any time.',
      'Nothing in these terms limits any mandatory consumer or data-protection rights you have under the laws of your own country.',
      'Questions: ' + CONTACT,
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    body: [
      'HOT SEAT is run by ' + OPERATOR + ' (' + CONTACT + '), the data controller for this policy. This applies to everyone, everywhere, and reflects the GDPR (EU/UK), the CCPA (California) and similar laws. We built the game to collect as little as possible: there are no accounts and no sign-up.',
      'Personal data we process: (1) the display name you type and your in-game choices, kept only in the server’s memory while a room is live and deleted shortly after the room empties, and never written to a database; (2) basic technical data such as your IP address, used only to carry the real-time connection and not stored by us.',
      'Why we process it (lawful basis): to run the game session you chose to join (your request / our legitimate interest in providing the service). We ask for no more than a round needs, and we never use your data for advertising, profiling or marketing.',
      'On your device: we store your language, your age confirmation and your current room code so you can reconnect after a refresh. This is strictly necessary functionality, not tracking, so we set no advertising or analytics cookies and show no cookie banner. It stays on your device and is removed when you clear your browser storage.',
      'No selling, no sharing: we do not sell or share personal data, run no ads, and use no analytics or third-party trackers. (This also satisfies the CCPA “do not sell/share” right.)',
      'International use: our server may be hosted outside your country (for example in the United States), so your connection may be handled there. Only the transient, in-memory data described above is involved, and nothing is retained.',
      'Your rights: under the GDPR, UK GDPR, CCPA and comparable laws you may have the right to access, correct, delete, restrict or object to the processing of your data, to data portability, and to complain to your local data-protection authority. Because we keep no persistent records, there is normally nothing for us to export or erase; clearing your browser storage removes everything held on your device. For any request, contact ' + CONTACT + '.',
      'Children: HOT SEAT is for adults of legal drinking age only. It is not directed at children and we do not knowingly process their data; if you believe a minor used it, contact us and we will help.',
      'Changes: we may update this policy; the date above shows the current version. Contact: ' + CONTACT,
    ],
  },
  responsible: {
    title: 'Please drink responsibly',
    body: [
      'HOT SEAT is meant to be fun, not a reason to overdo it.',
      'Never drink and drive, and never pressure anyone to drink. Drinking is always optional: take the non-drinking dare or switch to Sober mode any time.',
      'Know your limit, stay hydrated, look out for your friends, and stop whenever you want.',
      'If you or someone you\'re with needs help with alcohol, contact a local health service or helpline.',
    ],
  },
};

export default function App() {
  const [me, setMe] = useState(null);
  const [state, setState] = useState(null);
  const [recap, setRecap] = useState(null);
  const [error, setError] = useState('');
  const [secret, setSecret] = useState(null); // 'traitor' | 'crew' | null
  const [toast, setToast] = useState(null);
  const [lang, setLang] = useState(() => { try { return localStorage.getItem(LS_LANG) || 'en'; } catch { return 'en'; } });
  const [ageOk, setAgeOk] = useState(() => { try { return localStorage.getItem(LS_AGE) === '1'; } catch { return false; } });
  const confirmAge = () => { try { localStorage.setItem(LS_AGE, '1'); } catch { /* ignore */ } setAgeOk(true); };

  useEffect(() => {
    socket.on('joined', ({ code, playerId, token }) => {
      setMe(playerId); setRecap(null);
      // token is the private reconnect credential required by resume.
      localStorage.setItem(LS, JSON.stringify({ code, playerId, token }));
    });
    socket.on('state', (s) => {
      setState(s);
      if (s.phase !== 'recap') setRecap(null);
      if (s.phase !== 'prompt') setSecret(null); // secret role only lives during a round
    });
    socket.on('recap', (r) => setRecap(r));
    socket.on('secret', ({ role }) => setSecret(role));
    socket.on('revenge', (r) => { setToast(r); setTimeout(() => setToast(null), 4500); });
    const resume = () => {
      try {
        const saved = JSON.parse(localStorage.getItem(LS) || 'null');
        if (saved) socket.emit('resume', saved, (res) => { if (!res?.ok) localStorage.removeItem(LS); });
      } catch { /* ignore */ }
    };
    socket.on('connect', resume);
    if (socket.connected) resume();
    return () => socket.off();
  }, []);

  const pickLang = (l) => { setLang(l); try { localStorage.setItem(LS_LANG, l); } catch { /* ignore */ } };
  const leave = () => {
    socket.emit('leaveRoom');
    localStorage.removeItem(LS);
    setMe(null); setState(null); setRecap(null); setSecret(null);
  };

  // The room's language wins once you're in one; otherwise your local pick.
  const activeLang = state?.lang || lang;

  let content;
  if (!state || !me) {
    content = <Home setError={setError} error={error} lang={lang} setLang={pickLang} />;
  } else {
    const isHost = state.hostId === me;
    let screen;
    if (recap) screen = <Recap recap={recap} leave={leave} />;
    else if (state.phase === 'lobby') screen = <Lobby state={state} me={me} isHost={isHost} leave={leave} />;
    else if (state.phase === 'prompt') screen = state.duel
      ? <DuelRound state={state} me={me} isHost={isHost} leave={leave} />
      : <Round state={state} me={me} isHost={isHost} secret={secret} leave={leave} />;
    else if (state.phase === 'reveal') screen = state.reveal?.duel
      ? <DuelReveal state={state} me={me} isHost={isHost} leave={leave} />
      : <Reveal state={state} me={me} isHost={isHost} leave={leave} />;
    else screen = <Wordmark />;
    content = <>{screen}{toast && <Toast t={toast} />}</>;
  }

  return (
    <LangCtx.Provider value={activeLang}>
      {ageOk ? content : <AgeGate onConfirm={confirmAge} lang={lang} setLang={pickLang} />}
    </LangCtx.Provider>
  );
}

// 18+ age gate — active confirmation before a drinking game, remembered per device.
function AgeGate({ onConfirm, lang, setLang }) {
  const T = useT();
  const [legal, setLegal] = useState(null);
  return (
    <div className="screen center agegate">
      <div className="agegate-lang">
        <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language">
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.id.toUpperCase()}</option>)}
        </select>
      </div>
      <Logo />
      <h1 className="age-h1">{T('ageTitle')}</h1>
      <p className="age-body">{T('ageBody')}</p>
      <button className="btn primary" onClick={onConfirm}>{T('ageYes')}</button>
      <a className="btn ghost agegate-leave" href="https://www.google.com">{T('ageNo')}</a>
      <p className="muted age-fine">{T('ageFine')}</p>
      <Footer onOpen={setLegal} />
      {legal && <LegalModal doc={legal} onClose={() => setLegal(null)} />}
    </div>
  );
}

// Footer links to the legal docs; reused on the age gate and home.
function Footer({ onOpen }) {
  const T = useT();
  return (
    <div className="legal-footer">
      <button onClick={() => onOpen('terms')}>{T('terms')}</button>
      <span>·</span>
      <button onClick={() => onOpen('privacy')}>{T('privacy')}</button>
      <span>·</span>
      <button onClick={() => onOpen('responsible')}>{T('responsible')}</button>
    </div>
  );
}

function LegalModal({ doc, onClose }) {
  const T = useT();
  return (
    <div className="legal-overlay" onClick={onClose}>
      <div className="legal-sheet" onClick={(e) => e.stopPropagation()}>
        <button className="legal-close" onClick={onClose} aria-label="Close">✕</button>
        <h2 className="legal-h2">{LEGAL[doc].title}</h2>
        <p className="legal-updated">{LEGAL.updated}</p>
        {LEGAL[doc].body.map((p, i) => <p key={i} className="legal-p">{p}</p>)}
        <p className="legal-disclaimer">{T('legalDisclaimer')}</p>
      </div>
    </div>
  );
}

// In-game top bar: mode emoji left, round centered, Leave right.
function GameBar({ mode, round, totalRounds, leave }) {
  const T = useT();
  const emoji = (MODES.find((m) => m.id === mode) || {}).emoji || '🎮';
  return (
    <div className="gamebar">
      <span className="tb-mode">{emoji}</span>
      <span className="tb-round">{T('round', { n: round })} <span className="muted">/ {totalRounds}</span></span>
      <button className="tb-leave" onClick={leave}>{T('leave')}</button>
    </div>
  );
}

// Shown when you're told to drink — swap the sip for a non-drinking dare.
function DareSwap() {
  const T = useT();
  const [dare, setDare] = useState(null);
  if (dare) return <p className="dare">🎯 {T('dareInstead', { dare })}</p>;
  return (
    <button className="swap-btn" onClick={() => socket.emit('swapDare', {}, (d) => setDare(d))}>
      {T('swap')}
    </button>
  );
}

// The one thing a tipsy player must get instantly: drink (how much) or safe.
function Verdict({ drinker, sips, challenge, sober }) {
  const T = useT();
  const [flipped, setFlipped] = useState(false);
  if (!drinker) {
    return (
      <div className="verdict-hero safe">
        <div className="vh-emoji">✅</div>
        <div className="vh-big">{T('safeBig')}</div>
      </div>
    );
  }
  return (
    <div className={'verdict-hero ' + (sober ? 'dare' : 'drink')}>
      {/* Once flipped, drop the big word so the challenge gets the room. */}
      {!(challenge && flipped) && (
        <div className="vh-big">{sober ? '🎯' : '🍺'} {sober ? T('dareBig') : T('drinkBig')}{!challenge && !sober && sips > 1 ? ` ${sips}` : ''}</div>
      )}
      {challenge
        ? <FlipChallenge challenge={challenge} flipped={flipped} setFlipped={setFlipped} sober={sober} />
        : (sober ? null : <DareSwap />)}
    </div>
  );
}

// The hot seat flips to reveal their challenge — a beat of suspense. The hint
// is a small pill; the challenge flips in at its own size (no empty box).
function FlipChallenge({ challenge, flipped, setFlipped, sober }) {
  const T = useT();
  if (!flipped) {
    return <button className="flip-hint-btn" onClick={() => setFlipped(true)}>🔄 {T('flipHint')}</button>;
  }
  return (
    <>
      <div className="flip-reveal">{challenge}</div>
      {!sober && <DareSwap />}
    </>
  );
}

function Toast({ t }) {
  const T = useT();
  return (
    <div className="toast" role="alert" aria-live="assertive">
      <strong>{T('toastRevenge', { from: t.fromName, to: t.toName })}</strong>
      <span>{t.challenge}</span>
    </div>
  );
}

function Wordmark() {
  const T = useT();
  return <div className="screen center"><Logo /><p className="muted">{T('loading')}</p></div>;
}

function Logo({ small }) {
  return <img className={small ? 'logo logo-sm' : 'logo'} src="/logo.webp" alt="HOT SEAT" />;
}

function Home({ setError, error, lang, setLang }) {
  const T = useT();
  const invited = new URLSearchParams(window.location.search).get('c');
  const [tab, setTab] = useState(invited ? 'join' : 'start');
  const [name, setName] = useState('');
  const [mode, setMode] = useState('chill');
  const [legal, setLegal] = useState(null);
  const [joinCode, setJoinCode] = useState((invited || '').toUpperCase().slice(0, 4));

  const create = () => {
    if (!name.trim()) return setError('name');
    socket.emit('createRoom', { name, mode, lang }, (res) => { if (!res?.ok) setError(res?.error || 'generic'); });
  };
  const join = () => {
    if (!name.trim()) return setError('name');
    if (joinCode.trim().length < 4) return setError('code');
    socket.emit('joinRoom', { code: joinCode, name }, (res) => { if (!res?.ok) setError(res?.error || 'join'); });
  };

  return (
    <div className="screen">
      <div className="lang-select-wrap">
        <select className="lang-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label={T('language')}>
          {LANGS.map((l) => <option key={l.id} value={l.id}>{l.id.toUpperCase()}</option>)}
        </select>
      </div>
      <div className="center"><Logo /></div>
      <p className="tagline">{T('tagline')}</p>

      <div className="seg" data-active={tab}>
        <span className="seg-ind" aria-hidden="true" />
        <button className="seg-btn" onClick={() => setTab('start')}>{T('startRoom')}</button>
        <button className="seg-btn" onClick={() => setTab('join')}>{T('join')}</button>
      </div>

      <input className="field" placeholder={T('yourName')} maxLength={20} value={name}
        onChange={(e) => { setName(e.target.value); setError(''); }} />

      <div key={tab} className="tab-body">
        {tab === 'start' ? (
          <>
            <div className="modes">
              {MODES.map((m, i) => (
                <button key={m.id} style={{ '--i': i }} className={mode === m.id ? 'mode on' : 'mode'} onClick={() => setMode(m.id)}>
                  <span className="mode-txt">
                    <strong>{m.emoji} {T('mode.' + m.id + '.name')}</strong>
                    <span>{T('mode.' + m.id + '.blurb')}</span>
                  </span>
                  <span className="mode-check" aria-hidden="true" />
                </button>
              ))}
            </div>
            <button className="btn primary" onClick={create}>{T('createRoom')}</button>
          </>
        ) : (
          <>
            <input className="field code-in" placeholder={T('code')} maxLength={4} value={joinCode}
              onChange={(e) => { setJoinCode(e.target.value.toUpperCase()); setError(''); }} />
            <button className="btn primary" onClick={join}>{T('joinRoom')}</button>
          </>
        )}
      </div>

      {error && <p className="error" role="alert">{T('err.' + error)}</p>}
      <p className="fine">{T('fine18')}</p>
      <Footer onOpen={setLegal} />
      {legal && <LegalModal doc={legal} onClose={() => setLegal(null)} />}
    </div>
  );
}

// A number that flips/rolls to its new value when it changes (up vs down).
function AnimatedNumber({ value }) {
  const prev = useRef(value);
  const dir = value > prev.current ? 'up' : value < prev.current ? 'down' : '';
  useEffect(() => { prev.current = value; }, [value]);
  return (
    <span className="num-roll">
      <span key={value} className={'num-digit' + (dir ? ' ' + dir : '')}>{value}</span>
    </span>
  );
}

function Lobby({ state, me, isHost, leave }) {
  const T = useT();
  const [copied, setCopied] = useState(false);
  const you = state.players.find((p) => p.id === me);
  const needMyConsent = state.needsConsent && you && !you.consented;
  const waiting = state.players.filter((p) => p.connected && !p.consented).length;
  const connected = state.players.filter((p) => p.connected).length;
  const enough = connected >= 2;
  const max = state.maxPlayers ?? 20;
  const ceiling = state.duel ? 4 : 20;
  const totalRounds = state.totalRounds ?? 10;

  // Tap the code to copy just the code (not a link) — people type it to join.
  const share = async () => {
    try {
      await navigator.clipboard.writeText(state.code);
      setCopied(true); setTimeout(() => setCopied(false), 1600);
    } catch { /* ignore */ }
  };

  return (
    <div className="screen">
      <TopBar leave={leave} />
      <div className="center">
        <p className="muted">{T('roomCode')}</p>
        <button className="bigcode" onClick={share}>{state.code}</button>
        <p className="muted share-hint">
          {copied ? T('copied') : T('tapShare', { mode: T('mode.' + state.mode + '.name').toUpperCase() })}
        </p>
      </div>

      <div className="players">
        {state.players.map((p, i) => (
          <div key={p.id} style={{ '--i': i }} className={'chip' + (p.connected ? '' : ' off')}>
            {p.name}{p.id === state.hostId ? ' 👑' : ''}{state.needsConsent && p.consented ? ' ✅' : ''}{p.connected ? '' : ' 💤'}
          </div>
        ))}
      </div>

      <div className="maxrow">
        <span className="muted">{(() => {
          const [pre, post] = T('players', { n: connected, max: '\u0000' }).split('\u0000');
          return <>{pre}<AnimatedNumber value={max} />{post}</>;
        })()}</span>
        {isHost && (
          <div className="stepper">
            <button onClick={() => socket.emit('setMax', { max: max - 1 })} disabled={max <= Math.max(2, connected)}>−</button>
            <span><AnimatedNumber value={max} /></span>
            <button onClick={() => socket.emit('setMax', { max: max + 1 })} disabled={max >= ceiling}>+</button>
          </div>
        )}
      </div>

      <div className="maxrow">
        <span className="muted">{T('roundsLabel')}</span>
        {isHost ? (
          <div className="stepper">
            <button onClick={() => socket.emit('setRounds', { rounds: totalRounds - 1 })} disabled={totalRounds <= 3}>−</button>
            <span><AnimatedNumber value={totalRounds} /></span>
            <button onClick={() => socket.emit('setRounds', { rounds: totalRounds + 1 })} disabled={totalRounds >= 20}>+</button>
          </div>
        ) : <span className="muted">{totalRounds}</span>}
      </div>

      <AddQuestion you={you} />

      <Packs packs={state.packs || []} isHost={isHost} />

      {needMyConsent && (
        <button className="btn primary" onClick={() => socket.emit('consent')}>{T('spicyConsent')}</button>
      )}

      {isHost ? (
        <button className="btn primary" disabled={!enough || waiting > 0} onClick={() => socket.emit('start')}>
          {!enough ? T('need2') : waiting > 0 ? T('waitingOptIn', { n: waiting }) : T('startGame')}
        </button>
      ) : (
        <p className="muted center">{T('waitingHost')}</p>
      )}
    </div>
  );
}

// Each player writes one question, seeded by a topic. Guardrails run server-side.
function AddQuestion({ you }) {
  const T = useT();
  const [text, setText] = useState('');
  const [err, setErr] = useState(null);
  const [editing, setEditing] = useState(false);
  if (!you) return null;
  const done = you.addedPrompt && !editing;
  const submit = () => {
    setErr(null);
    socket.emit('addPrompt', { text }, (res) => {
      if (res?.ok) { setText(''); setEditing(false); }
      else setErr(res?.error || 'tooShort');
    });
  };
  return (
    <div className="addq">
      <div className="addq-head">✍️ {T('addQ')}</div>
      {done ? (
        <div className="addq-done">
          <span>{T('addQDone')}</span>
          <button className="addq-change" onClick={() => setEditing(true)}>{T('addQChange')}</button>
        </div>
      ) : (
        <>
          <p className="addq-topic">{T('addQTopic')} <strong>{you.topic}</strong></p>
          <input className="addq-input" maxLength={120} value={text}
            onChange={(e) => { setText(e.target.value); setErr(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && text.trim().length >= 6) submit(); }}
            placeholder={T('addQPlaceholder')} />
          {err && <p className="addq-err" role="alert">{T('addQErr.' + err)}</p>}
          <button className="btn ghost" disabled={text.trim().length < 6} onClick={submit}>{T('addQSubmit')}</button>
        </>
      )}
      <p className="muted addq-rule">{T('addQRule')}</p>
    </div>
  );
}

function Packs({ packs, isHost }) {
  const T = useT();
  const [open, setOpen] = useState(false);
  const enabled = packs.filter((p) => p.enabled);
  if (!isHost) {
    return enabled.length ? (
      <div className="packs-ro">
        <span className="muted">{T('packs')}</span>
        {enabled.map((p) => <span key={p.id} className="chip">{p.emoji} {p.name}</span>)}
      </div>
    ) : null;
  }
  return (
    <div className="packs">
      <button className="packs-toggle" onClick={() => setOpen((o) => !o)}>
        <span>{T('packs')}{enabled.length ? T('packsOn', { n: enabled.length }) : ''}</span>
        <span className="chev">{open ? '▾' : '▸'}</span>
      </button>
      {open && packs.map((p, i) => (
        <button key={p.id} style={{ '--i': i }} className={'pack-row' + (p.enabled ? ' on' : '')}
          onClick={() => socket.emit('togglePack', { packId: p.id })}>
          <div className="pack-meta">
            <strong>{p.emoji} {p.name}</strong>
            <span className="muted">{p.blurb}</span>
          </div>
          <span className={'pack-btn' + (p.enabled ? ' on' : '')}>{p.enabled ? T('on') : T('off')}</span>
        </button>
      ))}
      {open && <p className="fine">{T('packsHint')}</p>}
    </div>
  );
}

function DuelRound({ state, me, isHost, leave }) {
  const T = useT();
  const submitted = state.submittedIds.includes(me);
  const pair = state.pair || [];
  const voters = state.voterIds || [];
  const iVote = voters.length === 0 || voters.includes(me);
  const total = voters.length || state.players.filter((p) => p.connected).length;
  const done = state.submittedIds.length;

  // Contestant in a 3-4 player duel: you're in the matchup, the room judges.
  if (!iVote) {
    return (
      <div className="screen">
        <GameBar mode={state.mode} round={state.round} totalRounds={state.totalRounds} leave={leave} />
        <p className="prompt sm">{state.prompt}</p>
        <div className="duel-wait">
          <div className="duel-vs">⚔️</div>
          <div className="duel-names">{pair.map((p) => p.name).join('  vs  ')}</div>
          <p className="locked">{T('inTheDuel')}</p>
          <p className="muted">{T('roomDecides')} ({done}/{total})</p>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="screen center">
        <Logo small />
        <p className="locked">{T('lockedIn')}</p>
        <p className="muted">{T('voted', { done, total })}</p>
        {isHost && done < total && (
          <button className="btn ghost" onClick={() => socket.emit('revealNow')}>{T('skip')}</button>
        )}
      </div>
    );
  }

  return (
    <div className="screen">
      <GameBar mode={state.mode} round={state.round} totalRounds={state.totalRounds} leave={leave} />
      <h2 className="prompt">{state.prompt}</h2>
      <p className="label">{T('tapMoreLikely')}</p>
      <div className="duel">
        {pair.map((p) => (
          <button key={p.id} className="duel-pick" onClick={() => socket.emit('submit', { voteFor: p.id, predict: p.id })}>
            {p.name}{p.id === me ? ` ${T('notYou')}` : ''}
          </button>
        ))}
      </div>
      <p className="muted center">{T('voted', { done, total })}</p>
    </div>
  );
}

function DuelReveal({ state, me, isHost, leave }) {
  const T = useT();
  const r = state.reveal;
  const youDrink = (r.results.find((x) => x.id === me)?.sips || 0) > 0;
  const maxVotes = Math.max(1, ...r.pair.map((p) => p.votes));

  return (
    <div className="screen">
      <GameBar mode={state.mode} round={r.round} totalRounds={state.totalRounds} leave={leave} />
      <p className="prompt sm">{r.prompt}</p>

      <div className="hotseat-card">
        <p className="muted">{r.tie ? T('tie') : T('moreLikely')}</p>
        <div className="hotseat-name">{(r.tie ? r.drinkers.join(' & ') : r.targetName)} 🔥</div>
      </div>

      <Verdict drinker={youDrink} sips={youDrink ? 1 : 0} challenge={youDrink ? r.challenge : null} />

      <div className="bars small">
        {r.pair.map((p, i) => (
          <div key={i} className="bar-row">
            <span className="bar-name">{p.name}</span>
            <div className="bar-track"><div className="bar-fill" style={{ '--w': p.votes / maxVotes, '--i': i }} /></div>
            <span className="bar-votes">{p.votes}</span>
          </div>
        ))}
      </div>

      {isHost ? (
        <div className="row">
          <button className="btn ghost" onClick={() => { if (window.confirm(T('endGame') + '?')) socket.emit('end'); }}>{T('endGame')}</button>
          {r.round >= (state.totalRounds || 0)
            ? <button className="btn primary" onClick={() => socket.emit('end')}>{T('seeResults')}</button>
            : <button className="btn primary" onClick={() => socket.emit('next')}>{T('nextRound')}</button>}
        </div>
      ) : (
        <p className="muted center">{T('waitingHostShort')}</p>
      )}
    </div>
  );
}

function Round({ state, me, isHost, secret, leave }) {
  const T = useT();
  const [vote, setVote] = useState(null);
  const [predict, setPredict] = useState(null);
  const submitted = state.submittedIds.includes(me);
  const players = state.players.filter((p) => p.connected);
  const total = players.length;
  const done = state.submittedIds.length;

  const send = () => { if (vote && predict) socket.emit('submit', { voteFor: vote, predict }); };

  if (submitted) {
    return (
      <div className="screen center">
        <Logo small />
        <p className="locked">{T('lockedIn')}</p>
        <p className="muted">{T('answered', { done, total })}</p>
        {isHost && done < total && (
          <button className="btn ghost" onClick={() => socket.emit('revealNow')}>{T('skip')}</button>
        )}
      </div>
    );
  }

  return (
    <div className="screen">
      <GameBar mode={state.mode} round={state.round} totalRounds={state.totalRounds} leave={leave} />
      {state.wildcard && <div className="wild-banner">⚡ {state.wildcard.label}</div>}
      {secret === 'traitor' && <div className="traitor-banner">{T('traitorBanner')}</div>}
      <h2 className="prompt">{state.prompt}</h2>

      <p className="label">{T('whoFits')} <span className="muted">{T('notYou')}</span></p>
      <PickGrid players={players.filter((p) => p.id !== me)} value={vote} onPick={setVote} accent="red" />

      <p className="label">{T('whoGroup')}</p>
      <PickGrid players={players} value={predict} onPick={setPredict} accent="cream" />

      <button className="btn primary" disabled={!vote || !predict} onClick={send}>{T('lockIn')}</button>
    </div>
  );
}

function PickGrid({ players, value, onPick, accent }) {
  return (
    <div className="grid">
      {players.map((p, i) => (
        <button key={p.id} style={{ '--i': i }} className={'pick ' + accent + (value === p.id ? ' on' : '')} onClick={() => onPick(p.id)}>
          {p.name}
        </button>
      ))}
    </div>
  );
}

function Reveal({ state, me, isHost, leave }) {
  const T = useT();
  const r = state.reveal;
  const [picking, setPicking] = useState(false);
  const mine = r.results.find((x) => x.id === me);
  const youAreHotSeat = r.targetId === me;
  const maxVotes = Math.max(1, ...r.breakdown.map((b) => b.votes));
  const meP = state.players.find((p) => p.id === me);
  const myTokens = meP?.tokens || 0;

  const spend = (targetId) => { socket.emit('spendToken', { targetId }); setPicking(false); };

  return (
    <div className="screen">
      <GameBar mode={state.mode} round={r.round} totalRounds={state.totalRounds} leave={leave} />
      <p className="prompt sm">{r.prompt}</p>

      <div className="hotseat-card">
        <p className="muted">{T('hotSeat')}</p>
        <div className="hotseat-name">{r.targetName} 🔥</div>
        {r.partnerName && <div className="partner-line">🤝 {T('partnerJoins', { name: r.partnerName })}</div>}
      </div>

      <Verdict sober={state.mode === 'sober'} drinker={youAreHotSeat || !!mine?.sips} sips={youAreHotSeat ? 1 : (mine?.sips || 0)}
        challenge={(youAreHotSeat || r.partnerId === me || (state.mode === 'sober' && !!mine?.sips)) ? r.challenge : null} />

      <div className="bars small">
        {r.breakdown.map((b, i) => (
          <div key={i} className="bar-row">
            <span className="bar-name">{b.name}</span>
            <div className="bar-track"><div className="bar-fill" style={{ '--w': b.votes / maxVotes, '--i': i }} /></div>
            <span className="bar-votes">{b.votes}</span>
          </div>
        ))}
      </div>

      {r.traitor && (
        <div className={'traitor-reveal ' + (r.traitor.won ? 'won' : 'caught')}>
          {T(r.traitor.won ? 'traitorWon' : 'traitorBusted', { name: r.traitor.name })}
        </div>
      )}

      {r.exposed && (
        <div className="exposed">
          <div className="exposed-head">{T('exposedHead')}</div>
          <p className="muted">{T('exposedSub')}</p>
          {r.exposed.map((e, i) => (
            <div key={i} className="exposed-row"><span>{e.voter}</span><span className="arrow">→</span><strong>{e.target}</strong></div>
          ))}
        </div>
      )}

      {r.revengeTo === meP?.name && <p className="earned">{T('earnedToken')}</p>}

      {myTokens > 0 && (
        picking ? (
          <div className="spend">
            <p className="label">{T('handChallenge')}</p>
            <PickGrid players={state.players.filter((p) => p.id !== me)} value={null} onPick={spend} accent="red" />
            <button className="btn ghost" onClick={() => setPicking(false)}>{T('cancel')}</button>
          </div>
        ) : (
          <button className="btn ghost" onClick={() => setPicking(true)}>{T('spendToken', { n: myTokens })}</button>
        )
      )}

      {isHost ? (
        <div className="row">
          <button className="btn ghost" onClick={() => { if (window.confirm(T('endGame') + '?')) socket.emit('end'); }}>{T('endGame')}</button>
          {r.round >= (state.totalRounds || 0)
            ? <button className="btn primary" onClick={() => socket.emit('end')}>{T('seeResults')}</button>
            : <button className="btn primary" onClick={() => socket.emit('next')}>{T('nextRound')}</button>}
        </div>
      ) : (
        <p className="muted center">{T('waitingHostShort')}</p>
      )}
    </div>
  );
}

function Recap({ recap, leave }) {
  const T = useT();
  return (
    <div className="screen">
      <div className="center" style={{ marginTop: 16 }}><Logo small /></div>
      <p className="tagline">{T(recap.rounds === 1 ? 'damageOne' : 'damage', { rounds: recap.rounds })}</p>

      <div className="awards">
        {recap.awards.map((a, i) => (
          <div key={a.title} style={{ '--i': i }} className="award">
            <span className="award-emoji">{a.emoji}</span>
            <div>
              <strong>{a.title}</strong>
              <div className="award-win">{a.winners.length ? a.winners.join(', ') : T('nobody')}</div>
              <span className="muted">{a.stat}</span>
            </div>
          </div>
        ))}
      </div>

      <table className="score">
        <thead><tr><th>{T('colPlayer')}</th>{!recap.duel && <th>{T('colReads')}</th>}<th>🔥</th><th>🍺</th></tr></thead>
        <tbody>
          {recap.scoreboard.map((s) => (
            <tr key={s.name}><td>{s.name}</td>{!recap.duel && <td>{s.reads}</td>}<td>{s.hotseat}</td><td>{s.sips}</td></tr>
          ))}
        </tbody>
      </table>

      <button className="btn primary" onClick={leave}>{T('newGame')}</button>
      <p className="fine">{T('screenshot')}</p>
    </div>
  );
}

function TopBar({ leave }) {
  const T = useT();
  return (
    <div className="topbar">
      <Logo small />
      <button className="leave" onClick={leave}>{T('leave')}</button>
    </div>
  );
}
