import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { defaultAvatar } from '../avatar.js';
import { letterMaxScore, letterRubric } from '../letterRubric.js';
import { AvatarEditor, Podium } from './QuestWorld.jsx';
import { GameDialog, GameRoom, roomInfo } from './GameRoom.jsx';
import { RunwayAdmin, RunwayPlayer } from './Runway.jsx';

const GROUP_KEY = 'career-quest-session';
const ADMIN_KEY = 'career-quest-admin';
const issues = ['tableau/colonnes', 'image', 'titre non standard', 'faute', 'date', 'police', 'autre'];

function storedGroup() {
  try {
    const session = JSON.parse(localStorage.getItem(GROUP_KEY) || '{}');
    return typeof session?.token === 'string' ? session : {};
  } catch {
    return {};
  }
}

async function request(path, { method = 'GET', body, token, admin, signal } = {}) {
  const headers = {};
  if (token) headers['x-group-session'] = token;
  if (admin) headers['x-admin-token'] = admin;
  if (body) headers['content-type'] = 'application/json';
  const response = await fetch(path, { method, headers, signal, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Erreur ${response.status}`), { status: response.status });
  return data;
}

function App() {
  const [groupToken, setGroupToken] = useState(() => storedGroup().token || '');
  const [adminToken, setAdminToken] = useState(() => localStorage.getItem(ADMIN_KEY) || '');
  const [state, setState] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const notify = useCallback((message) => { setNotice(message); window.setTimeout(() => setNotice(''), 3500); }, []);
  const reportError = useCallback((err) => setError(err.message || String(err)), []);
  const clearSession = useCallback(() => {
    localStorage.removeItem(GROUP_KEY);
    localStorage.removeItem(ADMIN_KEY);
    setGroupToken('');
    setAdminToken('');
    setState(null);
  }, []);
  const refresh = useCallback(async (signal) => {
    try {
      const timeout = AbortSignal.timeout(8000);
      const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const data = adminToken
        ? await request('/api/admin/dashboard', { admin: adminToken, signal: requestSignal })
        : await request('/api/state', { token: groupToken, signal: requestSignal });
      if (!adminToken && !data.me) throw Object.assign(new Error('Session expirée.'), { status: 401 });
      setState(data);
    } catch (err) {
      if (signal?.aborted) return;
      if (err.status === 401) {
        clearSession();
        setError(adminToken ? 'Session animateur expirée. Reconnectez-vous avec votre mot de passe.' : 'Session d’équipe expirée. Reconnectez-vous avec votre code.');
      } else if (err.name === 'TimeoutError' || err instanceof TypeError) {
        setError('Le serveur ne répond pas. Réessayez dans un instant.');
      } else {
        reportError(err);
      }
    }
  }, [adminToken, groupToken, clearSession, reportError]);

  useEffect(() => {
    if (!groupToken && !adminToken) return undefined;
    const controller = new AbortController();
    refresh(controller.signal);
    const socket = io({ auth: { groupToken, adminToken } });
    socket.on('state', () => refresh(controller.signal));
    socket.on('connect_error', () => refresh(controller.signal));
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') refresh(controller.signal);
    });
    return () => { controller.abort(); socket.disconnect(); };
  }, [groupToken, adminToken, refresh]);

  const action = useCallback(async (path, options = {}) => {
    setError('');
    try {
      const result = await request(path, { token: groupToken || undefined, admin: adminToken || undefined, ...options });
      await refresh();
      return result;
    } catch (err) { reportError(err); throw err; }
  }, [adminToken, groupToken, refresh, reportError]);
  const join = async (code) => {
    const stored = storedGroup();
    const data = await request('/api/groups/join', { method: 'POST', body: { code, session: stored.code === code ? stored.token : undefined } });
    localStorage.setItem(GROUP_KEY, JSON.stringify({ code, token: data.token }));
    setGroupToken(data.token); setAdminToken(''); localStorage.removeItem(ADMIN_KEY); setError('');
  };
  const loginAdmin = async (password) => {
    const data = await request('/api/admin/login', { method: 'POST', body: { password } });
    localStorage.setItem(ADMIN_KEY, data.token); setAdminToken(data.token); setGroupToken(''); localStorage.removeItem(GROUP_KEY); setError('');
  };
  const logout = async () => {
    if (groupToken) {
      try { await request('/api/group/logout', { method: 'POST', token: groupToken }); } catch { /* session may already have expired */ }
    }
    if (adminToken) {
      try { await request('/api/admin/logout', { method: 'POST', admin: adminToken }); } catch { /* token may already have expired */ }
    }
    clearSession();
  };

  if (!groupToken && !adminToken) return <Home onJoin={join} onAdmin={loginAdmin} error={error} />;
  if (!state) return <div className="loading-screen">
    {error ? <section className="panel" role="alert">
      <h2>Connexion indisponible</h2>
      <p>{error}</p>
      <div className="inline-actions">
        <button className="btn btn-primary" onClick={() => { setError(''); refresh(); }}>Réessayer</button>
        <button className="btn btn-ghost" onClick={() => { setError(''); clearSession(); }}>Retour à l’accueil</button>
      </div>
    </section> : <><span className="spinner" /> {adminToken ? 'Chargement du tableau de bord…' : 'Chargement de votre mission…'}</>}
  </div>;
  if (adminToken) return <Admin state={state} action={action} logout={logout} error={error} notify={notify} notice={notice} refresh={refresh} />;
  return <Team state={state} action={action} logout={logout} error={error} notify={notify} notice={notice} />;
}

function Header({ eyebrow, title, action }) {
  return <header className="topbar"><a href="/" className="brand"><span className="brand-mark">CQ</span><span>CAREER <b>QUEST</b></span></a><div className="topbar-right"><span className="live-dot">EN DIRECT</span><button className="btn btn-ghost btn-small" onClick={action}>Quitter</button></div></header>;
}

function Home({ onJoin, onAdmin, error }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState(() => window.location.pathname === '/admin' ? 'admin' : 'group');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setLocalError('');
    try { if (mode === 'group') await onJoin(code.trim().toUpperCase()); else await onAdmin(password); }
    catch (err) { setLocalError(err.message); }
    finally { setBusy(false); }
  };
  const switchMode = (nextMode) => {
    setMode(nextMode);
    window.history.replaceState({}, '', nextMode === 'admin' ? '/admin' : '/');
  };
  if (mode === 'group') return <main className="game-start">
    <div className="game-start-scene" aria-hidden="true"><GameRoom kind="lobby" avatar={defaultAvatar} topics={[]} active={false} /></div>
    <div className="game-start-menu">
      <div className="game-start-emblem" aria-hidden="true">CQ</div>
      <h1>CAREER<span>QUEST</span></h1>
      <form onSubmit={submit}>
        <label htmlFor="team-code">Code de l’équipe</label>
        <input id="team-code" className="input code-input" maxLength="6" placeholder="······" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} autoComplete="off" />
        <button className="game-start-play" disabled={busy || code.trim().length !== 6}>{busy ? 'Connexion…' : '▶  Jouer'}</button>
        {(localError || error) && <p role="alert">{localError || error}</p>}
      </form>
      <button className="game-start-admin" onClick={() => switchMode('admin')}>Accès animateur</button>
    </div>
  </main>;
  return <main className="landing">
    <div className="landing-nav"><a className="brand" href="/"><span className="brand-mark">CQ</span><span>CAREER <b>QUEST</b></span></a><span className="pill">ATELIER D’INSERTION PROFESSIONNELLE</span></div>
    <section className="hero">
      <div className="hero-copy"><p className="eyebrow"><span className="spark">✦</span> LA QUÊTE DE VOTRE PROCHAIN JOB</p><h1>Votre carrière.<br /><span>Votre prochaine</span><br />grande quête.</h1><p className="hero-lead">Une mission d’équipe pour maîtriser les ATS, affûter votre CV et décrocher le poste.</p><div className="hero-meta"><span>⏱ 6 missions</span><span>✦ Jouez en équipe</span><span>⌁ Relevez le défi</span></div></div>
      <div className="login-card"><div className="card-icon">↗</div><div className="eyebrow">ACCÈS À LA MISSION</div><div className="tabs"><button className={mode === 'group' ? 'tab active' : 'tab'} onClick={() => switchMode('group')}>Équipe</button><button className={mode === 'admin' ? 'tab active' : 'tab'} onClick={() => switchMode('admin')}>Animateur</button></div>
        <form onSubmit={submit}><label>{mode === 'group' ? 'Code de votre équipe' : 'Mot de passe animateur'}</label>{mode === 'group' ? <input className="input code-input" maxLength="6" placeholder="· · · · · ·" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" /> : <input className="input" type="password" placeholder="Votre mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />}
          <button className="btn btn-primary btn-wide" disabled={busy || (mode === 'group' ? code.length !== 6 : !password)}>{busy ? 'Connexion…' : mode === 'group' ? 'Rejoindre la mission  →' : 'Ouvrir le tableau de bord  →'}</button>
        </form><div className="form-note">{mode === 'group' ? 'Un code = un appareil. Gardez-le précieusement.' : 'Espace réservé à l’équipe pédagogique.'}</div>{(localError || error) && <div className="alert error">{localError || error}</div>}
      </div>
    </section>
    <div className="landing-bottom"><span>APPRENDRE EN FAISANT, PROGRESSER EN ÉQUIPE</span><span>MISSION 01 — CV &amp; RECRUTEMENT</span></div>
  </main>;
}

function Team({ state, action, logout, error, notify, notice }) {
  const me = state?.me;
  const level = state?.currentLevel;
  const runway = state?.runway;
  const [fullscreen, setFullscreen] = useState(Boolean(document.fullscreenElement));
  const rootFullscreen = useRef(document.fullscreenElement === document.documentElement);
  const [leftApp, setLeftApp] = useState(false);
  const [remaining, setRemaining] = useState(level?.remaining || 0);
  useEffect(() => setRemaining(level?.remaining || 0), [level?.id, level?.remaining]);
  useEffect(() => {
    if (level?.status !== 'running') return undefined;
    const interval = window.setInterval(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(interval);
  }, [level?.id, level?.status]);
  useEffect(() => {
    const start = (type) => {
      if (level?.status !== 'running' || runway?.active) return;
      setLeftApp(true);
      action('/api/group/focus', { method: 'POST', body: { type } }).catch(() => {});
    };
    const returned = () => {
      setFullscreen(Boolean(document.fullscreenElement));
      if (leftApp) { setLeftApp(false); action('/api/group/focus/return', { method: 'POST', body: {} }).then((result) => { if (result.penalty) notify(`Sortie enregistrée : -${result.penalty} points.`); }).catch(() => {}); }
    };
    const visibility = () => document.hidden ? start('hidden') : returned();
    const blur = () => start('blur');
    const focus = () => returned();
    const fs = () => {
      const element = document.fullscreenElement;
      const exitedGame = rootFullscreen.current && !element;
      rootFullscreen.current = element === document.documentElement;
      setFullscreen(Boolean(element));
      if (exitedGame) start('fullscreen_exit');
      if (element) returned();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', blur); window.addEventListener('focus', focus); document.addEventListener('fullscreenchange', fs);
    return () => { document.removeEventListener('visibilitychange', visibility); window.removeEventListener('blur', blur); window.removeEventListener('focus', focus); document.removeEventListener('fullscreenchange', fs); };
  }, [leftApp, level?.status, runway?.active, action, notify]);
  const enter = async () => { try { await document.documentElement.requestFullscreen(); setFullscreen(true); } catch { notify('Le plein écran n’a pas pu être activé.'); } };
  if (!me) return null;
  const kind = state.podium ? 'finale' : !me.avatar || !me.name || !me.members.length ? 'profile' : level?.type || 'lobby';
  return <main className="game-shell">
    {notice && <div className="toast">{notice}</div>}
    <PlaySession key={`${kind}-${level?.id || ''}`} kind={kind} state={state} remaining={remaining}
      blocked={leftApp || state.globalPaused || runway?.active} fullscreen={fullscreen} enter={enter} logout={logout}
      action={action} notify={notify} error={error} notice={notice} />
    {runway?.active ? <div className="runway-broadcast"><RunwayPlayer show={runway} /></div> : <>
      {leftApp && !state.globalPaused && <div className="focus-overlay"><div className="focus-box"><div className="focus-symbol">↗</div><p className="eyebrow">MISSION EN COURS</p><h2>Retournez à l’application</h2><p>Votre équipe attend. Revenez dans Career Quest pour continuer.</p><button className="btn btn-primary" onClick={() => { setLeftApp(false); action('/api/group/focus/return', { method: 'POST', body: {} }).catch(() => {}); }}>Je suis de retour</button></div></div>}
      {state.globalPaused && <div className="pause-overlay"><div><span>Ⅱ</span><p className="eyebrow">PAUSE DE L’ATELIER</p><h2>Séance en pause</h2><p>On reprend dans un instant.<br />Aucun temps ne s’écoule pendant la pause.</p></div></div>}
    </>}
  </main>;
}

function PlaySession({ kind, state, remaining, blocked, fullscreen, enter, logout, action, notify, error, notice }) {
  const [station, setStation] = useState(null);
  const [journal, setJournal] = useState(false);
  const { me, currentLevel: level, podium } = state;
  const [room, objective, interaction] = roomInfo[kind];
  const offer = kind === 'topics' ? state.topics.find(({ id }) => id === station) : null;
  const close = () => setStation(null);
  const open = useCallback((id) => {
    if (id === 'lobby') setJournal(true);
    else setStation(id);
  }, []);
  const winners = podium?.filter(({ rank }) => rank === 1).map(({ name }) => name).join(' · ');
  return <>
    <header className="game-hud">
      <div className="game-identity"><span className="game-insignia" aria-hidden="true">CQ</span><div><b>{me.name || 'Votre équipe'}</b><small>CAREER QUEST</small></div></div>
      <div className="game-stats">
        <div><small>SCORE</small><strong aria-live="polite">{me.total_score - me.penalty_total} <span>PTS</span></strong></div>
        {level && <div><small>TEMPS</small><strong>{formatTime(remaining)}</strong></div>}
      </div>
      <div className="game-hud-menu">
        <button onClick={() => setJournal(true)}>Journal</button>
        {!fullscreen && <button onClick={enter} aria-label="Passer en plein écran" title="Plein écran">⛶</button>}
        <button onClick={logout}>Quitter</button>
      </div>
    </header>
    <div className="game-viewport">
      <div className="game-briefing"><div>
        {level && <small>MISSION {String(level.order).padStart(2, '0')}</small>}
        <h1>{room}</h1>
      </div><p>{winners ? `Victoire · ${winners}` : objective}</p></div>
      {error && !station && <div className="game-error" role="alert">{error}</div>}
      <GameRoom kind={kind} avatar={me.avatar} topics={state.topics} active={!blocked && !station && !journal} onInteract={open} />
    </div>
    <GameDialog open={Boolean(station) && !blocked} title={offer ? `PFE Book · ${offer.company}` : interaction} onClose={close} className={kind === 'profile' ? 'fashion-dialog' : ''}>
      {error && <div className="alert error" role="alert">{error}</div>}
      {notice && <p className="game-feedback" role="status">{notice}</p>}
      {kind === 'profile' && <ProfileSetup action={action} current={me} previewVisible={Boolean(station) && !blocked} notify={(message) => { notify(message); close(); }} />}
      {kind === 'topics' && offer && <OfferBook offer={offer} state={state} action={action} notify={notify} />}
      {kind === 'finale' && <Podium groups={podium} />}
      {['keywords', 'cv', 'letter', 'email'].includes(kind) && <LevelView state={state} level={level} action={action} notify={notify} />}
    </GameDialog>
    <GameDialog open={journal && !blocked} title="Journal de mission" onClose={() => setJournal(false)}>
      <ol className="game-mission-log">{state.levels.map((item) => <li key={item.id}>
        <span>{String(item.order).padStart(2, '0')}</span><b>{item.title}</b>
        <small>{me.handIns?.[item.id] ? 'Remis ✓' : item.status === 'closed' ? 'Non remis' : item.id === level?.id ? 'En cours' : 'À venir'}</small>
      </li>)}</ol>
      <CompletedResults state={state} />
      {typeof me.runwayScore === 'number' && <p className="game-feedback">Défilé · {me.runwayScore}/10 ajouté au score</p>}
      <div className="badges-row">{me.badges?.map((badge) => <span className="badge" key={badge}>✦ {badge}</span>)}</div>
    </GameDialog>
  </>;
}

function ProfileSetup({ action, current, previewVisible, notify }) {
  const [name, setName] = useState(current.name || '');
  const [members, setMembers] = useState(current.members?.join(', ') || '');
  const [avatar, setAvatar] = useState(current.avatar || defaultAvatar);
  const [busy, setBusy] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await action('/api/group/profile', { method: 'POST', body: { name, avatar, submit: true, members: members.split(',').map((item) => item.trim()).filter(Boolean) } });
      notify('Profil et avatar remis à l’animateur.');
    } catch { /* message affiché dans l’espace équipe */ }
    finally { setBusy(false); }
  };
  return <section className="panel profile-setup">
    <div className="eyebrow">MISSION 01 · DRESSING</div><h2>Composez votre look professionnel</h2>
    <p>Choisissez un look de départ ou créez le vôtre. Faites tourner votre avatar et essayez sa marche avant le défilé.</p>
    <form onSubmit={save} className="stack-form">
      <AvatarEditor value={avatar} onChange={setAvatar} previewVisible={previewVisible} />
      <label>Nom d’équipe<input className="input" required minLength="2" maxLength="40" value={name} onChange={(e) => setName(e.target.value)} placeholder="Les Explorateurs" /></label>
      <label>Membres <span className="muted">(séparés par des virgules)</span><input className="input" required value={members} onChange={(e) => setMembers(e.target.value)} placeholder="Lina, Yanis, …" /></label>
      <button className="btn btn-primary" disabled={busy || !members.split(',').some((name) => name.trim())}>{busy ? 'Enregistrement…' : 'Remettre le profil et l’avatar →'}</button>
    </form>
  </section>;
}

function LevelView({ state, level, action, notify }) {
  const sub = state.me.submissions?.[level.id]?.payload || {};
  const handedIn = Boolean(state.me.handIns?.[level.id]);
  if (level.type === 'keywords') return <KeywordLevel score={state.me.submissions?.[level.id]?.score || 0} challenge={state.me.keywordChallenge} offer={state.topics.find((topic) => topic.taken_by_group_id === state.me.id)} fallback={state.defaultOffer} sub={sub} action={action} handedIn={handedIn} notify={notify} />;
  if (level.type === 'cv') return <CorrectionLevel level={level} document={state.me.cv} sub={sub} action={action} notify={notify} handedIn={handedIn} />;
  if (level.type === 'letter') return <LetterLevel offer={state.topics.find((topic) => topic.taken_by_group_id === state.me.id)} sub={sub} action={action} notify={notify} />;
  if (level.type === 'email') return <MailLevel sub={sub} documents={state.me.applicationDocuments} action={action} notify={notify} />;
  return null;
}

function OfferBook({ offer, state, action, notify }) {
  const [busy, setBusy] = useState(false);
  const alreadyReserved = state.topics.some((topic) => topic.taken_by_group_id === state.me.id);
  const choose = async () => {
    setBusy(true);
    try {
      await action(`/api/group/topics/${offer.id}`, { method: 'POST' });
      notify('Sujet réservé et remis à l’animateur.');
    } catch { /* message affiché dans le PFE Book */ }
    finally { setBusy(false); }
  };
  const label = offer.taken_by_group_id === state.me.id ? 'Sujet réservé et remis ✓' :
    offer.taken_by_group_id ? 'Sujet déjà réservé' : alreadyReserved ? 'Vous avez déjà réservé un sujet' : 'Réserver et remettre le sujet';
  return <article className="game-book">
    <div className="stand-identity"><span className="stand-logo" style={{ backgroundColor: offer.brand?.color }}>{offer.brand?.logo}</span><div><b>{offer.company}</b><small>{offer.brand?.recruiter} · {offer.brand?.role}</small></div></div>
    <h2>{offer.pfe_subject}</h2>
    <p>{offer.description || state.defaultOffer}</p>
    <button className="btn btn-primary" disabled={busy || alreadyReserved || Boolean(offer.taken_by_group_id)} onClick={choose}>{label}</button>
  </article>;
}

function AtsQuiz({ questions, progress, action, onHint }) {
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const answer = async (value) => {
    setBusy(true);
    try {
      await action('/api/group/ats-quiz', { method: 'POST', body: { index, answer: value } });
    } catch { /* message affiché dans la mission */ }
    finally { setBusy(false); }
  };
  const outcome = progress?.[index];
  return <details className="ats-quiz">
    <summary>Vrai ou faux ATS · gagner un indice</summary>
    <p>{questions[index]}</p>
    {outcome ? <div className="inline-actions" role="status">
      <span>{outcome.correct ? (outcome.hint ? `Bonne réponse · indice : ${outcome.hint}` : 'Bonne réponse ✓') : 'Réponse incorrecte. Passez à la question suivante.'}</span>
      {outcome.hint && <button className="btn btn-ghost btn-small" onClick={() => onHint(outcome.hint)}>Utiliser l’indice</button>}
    </div> : <div className="inline-actions">
      <button className="btn btn-primary btn-small" disabled={busy} onClick={() => answer(true)}>Vrai</button>
      <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => answer(false)}>Faux</button>
    </div>}
    <div className="form-foot">
      <button className="btn btn-ghost btn-small" disabled={busy || index === 0} onClick={() => setIndex(index - 1)}>Précédente</button>
      <span>{index + 1}/{questions.length}</span>
      <button className="btn btn-ghost btn-small" disabled={busy || index + 1 === questions.length} onClick={() => setIndex(index + 1)}>Suivante</button>
    </div>
  </details>;
}

function KeywordLevel({ score, challenge, offer, fallback, sub, action, handedIn, notify }) {
  const [text, setText] = useState(sub.text || '');
  const [persisted, setPersisted] = useState(sub.text || '');
  const [failed, setFailed] = useState(null);
  const [busy, setBusy] = useState(false);
  const [word, setWord] = useState('');
  const limit = challenge?.count ?? 10;
  const words = text.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  const save = useCallback(async (submit = false) => {
    setBusy(true);
    try {
      await action('/api/group/submissions/keywords', { method: 'PUT', body: { text, submit } });
      setPersisted(text);
      setFailed(null);
      if (submit) notify('Inventaire ATS remis à l’animateur.');
    } catch { setFailed(text); }
    finally { setBusy(false); }
  }, [action, notify, text]);
  useEffect(() => {
    if (handedIn || text === persisted || text === failed || busy) return undefined;
    const timer = window.setTimeout(save, 1000);
    return () => window.clearTimeout(timer);
  }, [handedIn, text, persisted, failed, busy, save]);
  const collect = (event) => {
    event.preventDefault();
    const candidate = word.trim().replace(/\s+/g, ' ');
    if (!candidate || words.length >= limit || words.some((value) => value.toLowerCase() === candidate.toLowerCase())) return;
    setText([...words, candidate].join('\n'));
    setWord('');
  };
  return <div className="panel quest-panel">
    <div className="eyebrow">MISSION 03 · DÉFI ATS</div>
    <h2>Chasse aux mots-clés</h2>
    <p className="game-feedback" aria-live="polite">{score} pts · {words.length} expressions collectées</p>
    <p>Trouvez les {limit} expressions exactes de l’offre. Saisissez-les vous-même ou répondez au vrai/faux ATS pour débloquer un indice.</p>
    {!handedIn && Boolean(challenge?.questions.length) && <AtsQuiz questions={challenge.questions} progress={sub.quiz} action={action} onHint={setWord} />}
    <section className="offer-card" aria-label="Offre de la mission">
      <div className="eyebrow">{offer?.description ? offer.company : 'OFFRE D’ENTRAÎNEMENT'}</div>
      {offer?.description && <h3>{offer.pfe_subject}</h3>}
      <p onPointerUp={(event) => {
        const selection = window.getSelection();
        if (selection?.anchorNode && selection.focusNode && event.currentTarget.contains(selection.anchorNode) && event.currentTarget.contains(selection.focusNode)) {
          const selectedText = selection.toString().trim();
          if (selectedText) setWord(selectedText.slice(0, 100));
        }
      }}>{offer?.description || fallback}</p>
    </section>
    {!handedIn && <form className="collect-form" onSubmit={collect}>
      <input className="input" aria-label="Mot-clé ou expression" placeholder="Mot-clé ou expression" value={word} maxLength={100} onChange={(event) => setWord(event.target.value)} />
      <button className="btn btn-primary" disabled={!word.trim() || words.length >= limit}>＋ Collecter</button>
    </form>}
    <ul className="word-inventory" aria-label="Inventaire de mots-clés">
      {words.map((value, index) => <li key={`${index}-${value}`}>{handedIn ? <span className="word-chip">{value}</span> : <button type="button" className="word-chip" aria-label={`Retirer ${value}`} onClick={() => setText(words.filter((_, position) => position !== index).join('\n'))}>{value} <span aria-hidden="true">×</span></button>}</li>)}
    </ul>
    <div className="form-foot"><span role="status">{words.length}/{limit} · {handedIn ? 'Inventaire remis ✓' : busy ? 'Synchronisation…' : text === persisted ? 'Brouillon synchronisé' : 'Modifications à enregistrer'}</span>
      {!handedIn && <div className="inline-actions">
        <button className="btn btn-ghost btn-small" onClick={() => save()} disabled={busy || text === persisted}>Enregistrer le brouillon</button>
        <button className="btn btn-primary btn-small" onClick={() => save(true)} disabled={busy || !words.length}>Remettre l’inventaire</button>
      </div>}
    </div>
  </div>;
}

function CorrectionLevel({ level, document, sub, action, notify, handedIn }) {
  const config = level.config_json ? JSON.parse(level.config_json) : {};
  const blocks = document?.blocks || (config.lines || []).map((text, index) => ({ id: String(index + 1), text }));
  const [answers, setAnswers] = useState(sub.answers || []);
  const [selected, setSelected] = useState(null);
  const [correction, setCorrection] = useState('');
  const [issue, setIssue] = useState(issues[0]);
  const [result, setResult] = useState(sub.result || null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const selectedBlock = blocks.find(({ id }) => id === selected);
  const pendingCorrection = Boolean(correction.trim() && !answers.some((answer) => answer.block_ref === selected && answer.correction === correction.trim()));
  const handIn = async () => {
    setBusy(true);
    try {
      await action('/api/group/submissions/cv', { method: 'PUT', body: { answers, submit: true } });
      setPreview(true);
      notify('CV remis à l’animateur.');
    } catch { /* message affiché dans la mission */ }
    finally { setBusy(false); }
  };
  const selectLine = (ref) => {
    const answer = answers.find((item) => item.block_ref === ref);
    setSelected(ref);
    setCorrection(answer?.correction || '');
    setIssue(answer?.issue || issues[0]);
    setPreview(false);
  };
  const submitAnswer = async (event) => {
    event.preventDefault();
    if (busy || !selected || !correction.trim()) return;
    const next = [...answers.filter((item) => item.block_ref !== selected), { block_ref: selected, correction: correction.trim(), issue }];
    setBusy(true);
    try {
      const response = await action(`/api/group/submissions/${level.type}`, { method: 'PUT', body: { answers: next } });
      setAnswers(next);
      setResult(response.result);
      notify(response.result.correct.includes(selected) ? 'Correction réussie ✓' : 'Proposition enregistrée. Vous pouvez réessayer.');
    } catch { /* message affiché dans l’espace équipe */ }
    finally { setBusy(false); }
  };
  const useJoker = async () => {
    setBusy(true);
    try { const data = await action('/api/group/joker', { method: 'POST', body: {} }); selectLine(data.block_ref); notify(`Indice : ${data.label} (-2 points)`); }
    catch { /* error displayed globally */ }
    finally { setBusy(false); }
  };
  const percentage = result?.quality || 0;
  return <div className="panel correction-panel"><div className="eyebrow">MISSION {level.type === 'cv' ? '04 · CV / LECTURE ATS' : '05 · LETTRE'}</div><h2>{level.type === 'cv' ? 'Repérez les pièges du CV.' : 'Donnez du relief à cette lettre.'}</h2><p>Cliquez sur une ligne à corriger, choisissez le problème et proposez une amélioration.</p>
    <div className="quality-wrap"><div className="quality-label"><span>{level.type === 'cv' ? 'SCORE ATS' : 'QUALITÉ DE LA LETTRE'}</span><b>{percentage}%</b></div><div className="progress"><span style={{ width: `${percentage}%` }} /></div></div>
    <div className="document-controls">
      <button className="btn btn-ghost btn-small" aria-pressed={!preview} onClick={() => setPreview(false)}>Inspecter</button>
      <button className="btn btn-ghost btn-small" aria-pressed={preview} onClick={() => setPreview(true)}>Voir mes propositions</button>
    </div>
    <div className={document ? `cv-document layout-${document.layout}` : 'cv-paper'}>
      {document && <header className="cv-document-header"><h3>{document.candidate}</h3><div>Curriculum vitæ</div></header>}
      <div className={document ? 'cv-document-blocks' : 'cv-plain-blocks'}>{blocks.map(({ id: ref, section, text }) => {
      const answer = answers.find((item) => item.block_ref === ref);
      const correct = result?.correct.includes(ref);
      const content = <>{!document && <span className="line-no">{ref.padStart(2, '0')}</span>}<span>
        {section && section !== 'Section absente' && <strong>{section}</strong>}
        {preview && answer ? answer.correction : text}
      </span>{answer && <span className={correct ? 'line-check' : 'line-retry'}>{correct ? '✓' : 'À revoir'}</span>}</>;
      return preview || handedIn ? <div className="cv-line" key={ref}>{content}</div> : <button key={ref} className={`cv-line ${selected === ref ? 'line-selected' : ''} ${correct ? 'line-answered' : ''}`} aria-pressed={selected === ref} disabled={busy} onClick={() => selectLine(ref)}>{content}</button>;
    })}</div></div>
    {!handedIn && !preview && selected && <form className="correction-editor" onSubmit={submitAnswer}>
      <b>{selectedBlock?.section && selectedBlock.section !== 'Section absente' ? selectedBlock.section : `Bloc ${selected}`} · votre diagnostic</b>
      {document ? selectedBlock?.options.length ? <fieldset className="cv-repair-options">
        <legend>Quelle correction aide l’ATS à lire ce bloc ?</legend>
        {selectedBlock.options.map((option) => <label key={option}><input type="radio" name="cv-repair" checked={correction === option} onChange={() => setCorrection(option)} disabled={busy} />{option}</label>)}
        <button className="btn btn-primary btn-small" disabled={busy || !correction}>Valider</button>
      </fieldset> : <p>Ce bloc est lisible tel quel.</p> : <div className="correction-fields">
        <select className="input" aria-label="Type de problème" disabled={busy} value={issue} onChange={(e) => setIssue(e.target.value)}>{issues.map((item) => <option key={item}>{item}</option>)}</select>
        <input className="input" aria-label="Correction proposée" disabled={busy} value={correction} onChange={(e) => setCorrection(e.target.value)} placeholder="Votre correction proposée…" maxLength={500} />
        <button className="btn btn-primary btn-small" disabled={busy || !correction.trim()}>Valider</button>
      </div>}
    </form>}
    <div className="form-foot"><span role="status">{handedIn ? 'CV remis ✓' : busy ? 'Synchronisation…' : `${result?.correct.length || 0} corrections validées`}</span>
      {!handedIn && <div className="inline-actions">
        <button className="btn btn-ghost btn-small" disabled={busy} onClick={useJoker}>✦ Acheter un indice · −2 pts</button>
        <button className="btn btn-primary btn-small" disabled={busy || !answers.length || pendingCorrection} onClick={handIn}>Remettre le CV</button>
      </div>}
    </div>
  </div>;
}

function LetterMarks({ rating }) {
  return <section className="letter-marks">
    <h3>Note · {rating.total}/{letterMaxScore}</h3>
    <ul>{letterRubric.map(({ key, label, max }) => <li key={key}>{label} <strong>{rating.marks[key]}/{max}</strong></li>)}</ul>
    {rating.feedback && <p>{rating.feedback}</p>}
  </section>;
}

function LetterLevel({ offer, sub, action, notify }) {
  const [text, setText] = useState(sub.text || '');
  const [busy, setBusy] = useState(false);
  const unchanged = text.trim() === sub.text;
  const save = async (status) => {
    setBusy(true);
    try {
      await action('/api/group/submissions/letter', { method: 'PUT', body: { text, status } });
      notify(status === 'submitted' ? 'Lettre remise à l’animateur.' : 'Brouillon enregistré.');
    } catch { /* message affiché dans la mission */ }
    finally { setBusy(false); }
  };
  return <section className="panel letter-workshop">
    <h2>Rédigez votre lettre de motivation</h2>
    {offer && <p>{offer.pfe_subject} · {offer.company}</p>}
    <details className="ats-quiz">
      <summary>Barème de notation · {letterMaxScore} points</summary>
      <ul>{letterRubric.map(({ key, label, hint, max }) => <li key={key}><b>{label} ({max} pts)</b> · {hint}</li>)}</ul>
    </details>
    <form className="stack-form" onSubmit={(event) => { event.preventDefault(); save('submitted'); }}>
      <label>Votre lettre<textarea className="input letter-editor" required maxLength={6000} value={sub.rating ? sub.text : text} readOnly={Boolean(sub.rating)} disabled={busy} onChange={(event) => setText(event.target.value)} placeholder="Madame, Monsieur, …" /></label>
      <p className="letter-status" role="status">{text.length}/6 000 caractères · {sub.rating ? 'Lettre notée' : sub.status === 'submitted' ? unchanged ? 'Lettre remise, en attente de notation' : 'Modifications en cours. Renvoyez la lettre pour les remettre.' : unchanged ? 'Brouillon enregistré' : 'En cours de rédaction'}</p>
      {!sub.rating && <div className="inline-actions">
        {sub.status !== 'submitted' && <button type="button" className="btn btn-ghost" disabled={busy || !text.trim() || unchanged} onClick={() => save('draft')}>Enregistrer le brouillon</button>}
        <button className="btn btn-primary" disabled={busy || !text.trim() || (sub.status === 'submitted' && unchanged)}>{sub.status === 'submitted' ? 'Renvoyer la lettre' : 'Remettre la lettre'}</button>
      </div>}
    </form>
    {sub.rating && <LetterMarks rating={sub.rating} />}
  </section>;
}

function ApplicationDocuments({ cv, letter }) {
  return <div className="application-documents">
    {cv && <details className="offer-card">
      <summary>CV corrigé · Mission 04</summary>
      <article className={`cv-document layout-${cv.layout}`}>
        <header className="cv-document-header"><h3>{cv.candidate || 'Curriculum vitæ'}</h3></header>
        <div className="cv-document-blocks">{cv.blocks.map(({ id, section, text }) => <div className="cv-line" key={id}><span>
          {section && <strong>{section}</strong>}{text}
        </span></div>)}</div>
      </article>
    </details>}
    {letter && <details className="offer-card">
      <summary>Lettre de motivation · Mission 05</summary>
      <div className="letter-reading">{letter}</div>
    </details>}
  </div>;
}

function MailLevel({ sub, documents, action, notify }) {
  const [subject, setSubject] = useState(sub.subject || '');
  const [body, setBody] = useState(sub.body || '');
  const [busy, setBusy] = useState(false);
  const { cv, letter } = documents || {};
  const ready = Boolean(cv && letter);
  const send = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await action('/api/group/mail', { method: 'POST', body: { subject, body } });
      notify('Candidature envoyée au recruteur !');
    } catch { /* message affiché dans l’espace équipe */ }
    finally { setBusy(false); }
  };
  const mailStatus = busy ? 'Envoi en cours…' : sub.subject === subject && sub.body === body ? 'Candidature remise' : 'Candidature en préparation';
  return <div className="panel">
    <div className="eyebrow">MISSION 06 · DERNIÈRE ÉTAPE</div><h2>Remettez votre candidature</h2>
    <p className="game-feedback" role="status">{mailStatus}</p>
    <p>Rédigez votre message au recruteur. Le dossier reprend automatiquement les documents remis dans les missions 04 et 05.</p>
    {!ready && <div className="alert error" role="status">À remettre avant l’envoi : {[!cv && 'CV corrigé', !letter && 'lettre de motivation'].filter(Boolean).join(' et ')}.</div>}
    <ApplicationDocuments cv={cv} letter={letter} />
    <form className="stack-form" onSubmit={send}>
      <label>Objet du mail<input className="input" maxLength={150} required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Candidature — Stage PFE" /></label>
      <label>Votre message<textarea className="input mail-body" maxLength={6000} required value={body} onChange={(e) => setBody(e.target.value)} placeholder="Madame, Monsieur, …" /></label>
      <button className="btn btn-primary" disabled={busy || !ready}>Envoyer ma candidature →</button>
    </form>
  </div>;
}

function CompletedResults({ state }) {
  const completed = state.levels.filter((level) => level.status === 'closed' && state.me.submissions?.[level.id]);
  if (!completed.length) return null;
  return <section className="completed-results"><p className="eyebrow">MISSIONS TERMINÉES</p>{completed.map((level) => {
    const submission = state.me.submissions[level.id];
    const result = submission.payload?.result;
    const lines = JSON.parse(level.config_json || '{}').lines || [];
    const cv = level.type === 'cv' ? state.me.cv : null;
    return <details className="result-card" key={level.id}>
      <summary><b>{level.title}</b><strong>{submission.score} pts</strong></summary>
      {result?.found && <p>Mots-clés reconnus : {result.found.join(', ') || 'aucun'}{result.missed?.length ? ` · À trouver : ${result.missed.join(', ')}` : ''}</p>}
      {result?.correct && <>
        <p>{result.correct.length} ligne(s) correctement corrigée(s) · jauge qualité {result.quality}%</p>
        {submission.payload.answers?.map((answer) => <details className="offer-card" key={answer.block_ref}>
          <summary>Ligne {answer.block_ref} · {result.correct.includes(answer.block_ref) ? 'Validée ✓' : 'À revoir'}</summary>
          <p><b>Original</b> · {cv ? cv.blocks.find(({ id }) => id === answer.block_ref)?.text : lines[Number(answer.block_ref) - 1]}</p>
          <p><b>Votre proposition</b> · {answer.correction}</p>
        </details>)}
      </>}
      {submission.payload.status === 'submitted' && (submission.payload.rating ? <LetterMarks rating={submission.payload.rating} /> : <p>Lettre remise, en attente de notation.</p>)}
      {submission.payload.status === 'draft' && <p>Brouillon enregistré. La lettre n’a pas été remise.</p>}
      {!result && !submission.payload.status && <p>Mission terminée.</p>}
    </details>;
  })}</section>;
}

function formatTime(seconds) { return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`; }

function Admin({ state, action, logout, error, notify, notice }) {
  const [tab, setTab] = useState('overview');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const podium = state?.podium;
  const current = state?.currentLevel;
  const run = async (path, options) => { try { return await action(path, options); } catch { return null; } };
  const resetSession = async () => {
    setResetting(true);
    const result = await run('/api/admin/session/reset', { method: 'POST' });
    setResetting(false);
    if (!result) return;
    setConfirmReset(false);
    setTab('overview');
    notify(result.attachmentsNotDeleted
      ? `Nouvelle session prête. ${result.attachmentsNotDeleted} fichier(s) n’ont pas pu être supprimés.`
      : 'Nouvelle session prête. Générez les codes pour les équipes.');
  };
  const downloadCsv = async () => {
    try {
      const response = await fetch('/api/admin/leaderboard.csv', { headers: { 'x-admin-token': localStorage.getItem(ADMIN_KEY) || '' } });
      if (!response.ok) throw new Error('Impossible de télécharger le classement.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url; link.download = 'career-quest-classement.csv'; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) { notify(err.message || 'Erreur pendant l’export CSV.'); }
  };
  if (!state) return <div className="loading-screen"><span className="spinner" /> Chargement du tableau de bord…</div>;
  const pendingLetters = state.submissions.filter(({ type, payload }) => type === 'letter' && payload.status === 'submitted' && !payload.rating).length;
  const tabs = [['overview', 'Vue d’ensemble'], ['runway', 'Défilé'], ['handins', 'Remises'], ['content', 'Contenu'], ['letters', pendingLetters ? `Lettres à noter (${pendingLetters})` : 'Lettres'], ['inbox', 'Boîte de réception'], ['focus', 'Journal focus']];
  const leaderboard = [...state.groups].sort((a, b) => (b.total_score - b.penalty_total) - (a.total_score - a.penalty_total));
  return <div className="app-shell admin-shell"><Header action={logout} />{notice && <div className="toast">{notice}</div>}<div className="admin-frame"><aside className="admin-nav"><div className="admin-nav-title">TABLEAU DE BORD</div>{tabs.map(([id, label]) => <button key={id} onClick={() => setTab(id)} className={tab === id ? 'nav-item active' : 'nav-item'}>{label}</button>)}<div className="sidebar-spacer" /><div className="muted small">Career Quest · Animateur</div></aside><main className="admin-main">
    <div className="admin-top"><div><p className="eyebrow">SESSION EN DIRECT</p><h1>Bonjour, animateur <span>✦</span></h1><p className="muted">Pilotez les missions et suivez la progression des équipes.</p></div><div className="live-count"><span className="live-dot" /> {state.groups.filter((g) => g.online).length} équipes connectées</div></div>
    <div className="control-actions"><button className="btn btn-secondary" onClick={() => setConfirmReset(true)}>Nouvelle session</button></div>
    <GameDialog open={confirmReset} title="Ouvrir une nouvelle session" onClose={() => { if (!resetting) setConfirmReset(false); }}>
      <p>Cette action efface définitivement les équipes, les codes, les avatars, les réponses, les scores, les candidatures et leurs pièces jointes. Les joueurs seront déconnectés.</p>
      <p>Les stands sont libérés et les chronos remis à zéro. Les offres, les exercices et les barèmes sont conservés.</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <div className="inline-actions">
        <button className="btn btn-ghost" disabled={resetting} onClick={() => setConfirmReset(false)}>Annuler</button>
        <button className="btn btn-primary" disabled={resetting} onClick={resetSession}>{resetting ? 'Réinitialisation…' : 'Effacer et ouvrir une nouvelle session'}</button>
      </div>
    </GameDialog>
    {error && <div className="alert error">{error}</div>}
    {tab === 'overview' && <><div className="stats-row"><div className="stat-card"><span>ÉQUIPES</span><b>{state.groups.length}</b><small>codes générés</small></div><div className="stat-card"><span>MISSION COURANTE</span><b className="stat-text">{current?.title || 'En attente'}</b><small>{current ? `${formatTime(current.remaining)} restantes` : 'Prêt à démarrer'}</small></div><div className="stat-card"><span>AVANCEMENT</span><b>{state.levels.filter((l) => l.status === 'closed').length}/{state.levels.length}</b><small>missions terminées</small></div></div>
      <section className="admin-panel"><div className="section-head"><div><p className="eyebrow">CONTRÔLE DE MISSION</p><h2>{current?.title || 'Sélectionnez une mission'}</h2></div><span className={`status-tag ${current?.status || 'locked'}`}>{current?.status === 'running' ? '● EN COURS' : current?.status === 'paused' ? 'Ⅱ EN PAUSE' : current?.status === 'closed' ? '✓ TERMINÉ' : '○ EN ATTENTE'}</span></div>
        <div className="level-control-row">{state.levels.map((l) => <button key={l.id} className={`level-select ${l.id === current?.id ? 'selected' : ''}`} onClick={() => setTab('content')}><small>MISSION {String(l.order).padStart(2, '0')}</small><b>{l.title}</b><span>{l.status}</span></button>)}</div>
        <div className="control-actions">{current ? <><button className="btn btn-primary" onClick={() => run(`/api/admin/levels/${current.id}/action`, { method: 'POST', body: { action: 'start' } })}>▶ {current.status === 'paused' ? 'Reprendre' : 'Démarrer'}</button>{current.status === 'running' && <button className="btn btn-secondary" onClick={() => run(`/api/admin/levels/${current.id}/action`, { method: 'POST', body: { action: 'pause' } })}>Ⅱ Pause globale</button>}<button className="btn btn-ghost" onClick={() => run(`/api/admin/levels/${current.id}/action`, { method: 'POST', body: { action: 'stop' } })}>■ Stop</button><button className="btn btn-secondary" onClick={() => run(`/api/admin/levels/${current.id}/action`, { method: 'POST', body: { action: 'next' } })}>Mission suivante →</button><button className="btn btn-ghost" onClick={() => run(`/api/admin/levels/${current.id}/action`, { method: 'POST', body: { action: 'add-minute' } })}>+1 min</button><button className="btn btn-ghost" onClick={() => run(`/api/admin/levels/${current.id}/action`, { method: 'POST', body: { action: 'add-five' } })}>+5 min</button></> : state.levels.filter((l) => l.status !== 'closed').map((l) => <button className="btn btn-primary" key={l.id} onClick={() => run(`/api/admin/levels/${l.id}/action`, { method: 'POST', body: { action: 'start' } })}>▶ Lancer : {l.title}</button>)}</div>
      </section>
      <section className="admin-panel"><div className="section-head"><div><p className="eyebrow">VOS ÉQUIPES</p><h2>Codes d’accès</h2></div><button className="btn btn-primary btn-small" onClick={async () => { const n = Number(window.prompt('Combien de codes créer ? (1 à 30)', '5')); if (n) { const result = await run('/api/admin/groups', { method: 'POST', body: { count: n } }); if (result) notify(`${result.groups.length} code(s) généré(s).`); } }}>＋ Générer des codes</button></div>
        <div className="table-scroll"><table><thead><tr><th>ÉQUIPE</th><th>CODE</th><th>STATUT</th><th>SCORE</th><th>ACTIONS</th></tr></thead><tbody>{state.groups.map((g) => <tr key={g.id}><td><b>{g.name || 'Nouvelle équipe'}</b></td><td><code>{g.code}</code></td><td><span className={`online-dot ${g.online ? 'on' : ''}`} /> {g.online ? 'En ligne' : 'Hors ligne'}</td><td>{g.total_score - g.penalty_total}</td><td><button className="text-button" onClick={() => run(`/api/admin/release/${g.id}`, { method: 'POST' })}>Libérer</button><button className="text-button" onClick={() => { const p = Number(window.prompt('Ajustement de score (+/-100)', '1')); if (Number.isInteger(p)) run('/api/admin/score', { method: 'POST', body: { groupId: g.id, points: p } }); }}>± Score</button><button className="text-button" onClick={async () => { const order = Number(window.prompt('Numéro de mission :\n' + state.levels.map((l) => `${l.order}. ${l.title}`).join('\n'), '3')); const selected = state.levels.find((l) => l.order === order); if (selected) { const key = `${selected.id}:${g.id}`; await run('/api/admin/reopen', { method: 'POST', body: { levelId: selected.id, groupId: g.id, open: !state.reopened?.includes(key) } }); } }}>Réouverture</button><button className="text-button danger-text" onClick={() => { if (confirm(`Réinitialiser ${g.name || g.code} ?`)) run(`/api/admin/reset-group/${g.id}`, { method: 'POST' }); }}>Réinitialiser</button></td></tr>)}</tbody></table></div>
      </section>
      <section className="admin-panel"><div className="section-head"><div><p className="eyebrow">CLASSEMENT</p><h2>Progression des équipes</h2></div><div className="inline-actions"><button className="btn btn-ghost btn-small" onClick={downloadCsv}>Exporter CSV</button><button className="btn btn-primary btn-small" disabled={state.levels.some((level) => level.status !== 'closed')} onClick={async () => { await run('/api/admin/finish', { method: 'POST', body: {} }); }}>Révéler le podium ✦</button></div></div>{state.levels.some((level) => level.status !== 'closed') && <p className="muted small">La révélation sera disponible après la clôture de toutes les missions.</p>}{podium ? <Podium groups={podium} /> : <div className="leaderboard-list">{leaderboard.map((g, i) => <div key={g.id}><span>{String(i + 1).padStart(2, '0')}</span><b>{g.name || 'Nouvelle équipe'}</b><small>{g.total_score - g.penalty_total} pts</small></div>)}</div>}</section>
      <section className="admin-panel demo-panel"><div><p className="eyebrow">ESSAI AVANT LA SÉANCE</p><h2>Mode démo</h2><p>Créez cinq équipes de simulation pour tester le flux, puis supprimez-les.</p></div><div className="inline-actions"><button className="btn btn-secondary" onClick={() => run('/api/admin/demo', { method: 'POST', body: { action: 'create' } })}>Créer 5 groupes démo</button><button className="btn btn-ghost" onClick={() => run('/api/admin/demo', { method: 'POST', body: { action: 'delete' } })}>Supprimer les démos</button></div></section>
    </>}
    {tab === 'runway' && <RunwayAdmin state={state} action={action} />}
    {tab === 'handins' && <HandInsAdmin state={state} />}
    {tab === 'content' && <ContentAdmin state={state} action={action} />}
    {tab === 'letters' && <LettersAdmin state={state} action={action} notify={notify} />}
    {tab === 'inbox' && <InboxAdmin state={state} action={action} />}
    {tab === 'focus' && <FocusAdmin state={state} action={action} />}
    </main></div>
  </div>;
}

function ContentAdmin({ state, action }) {
  const [topicCompany, setTopicCompany] = useState('');
  const [topicSubject, setTopicSubject] = useState('');
  const [word, setWord] = useState('');
  const [wordPoints, setWordPoints] = useState('2');
  const [isDecoy, setIsDecoy] = useState(false);
  const [errorLevelId, setErrorLevelId] = useState(state.levels.find((l) => l.type === 'cv')?.id || 4);
  const [blockRef, setBlockRef] = useState('');
  const [errorLabel, setErrorLabel] = useState('');
  const [corrections, setCorrections] = useState('');
  const [errorPoints, setErrorPoints] = useState('1');
  const editableLevels = state.levels.filter((level) => level.type === 'cv');
  const selectedTextLevel = editableLevels.find((level) => level.id === Number(errorLevelId)) || editableLevels[0];
  const [linesText, setLinesText] = useState(() => JSON.parse(selectedTextLevel?.config_json || '{"lines":[]}').lines.join('\n'));
  useEffect(() => {
    setLinesText(JSON.parse(selectedTextLevel?.config_json || '{"lines":[]}').lines.join('\n'));
  }, [selectedTextLevel?.id]);
  const keywordLevel = state.levels.find((l) => l.type === 'keywords');
  const [topicDescription, setTopicDescription] = useState('');
  const addTopic = async (event) => {
    event.preventDefault();
    try {
      await action('/api/admin/topics', { method: 'POST', body: { company: topicCompany, pfe_subject: topicSubject, description: topicDescription } });
      setTopicCompany(''); setTopicSubject(''); setTopicDescription('');
    } catch { /* message affiché dans le tableau de bord */ }
  };
  const addWord = async (event) => { event.preventDefault(); await action('/api/admin/keywords', { method: 'POST', body: { levelId: keywordLevel.id, keyword: word, points: Number(wordPoints), is_decoy: isDecoy } }); setWord(''); };
  const addError = async (event) => { event.preventDefault(); await action('/api/admin/errors', { method: 'POST', body: { levelId: Number(errorLevelId), block_ref: blockRef, label: errorLabel, corrections: corrections.split('\n').map((line) => line.trim()).filter(Boolean), points: Number(errorPoints) } }); setBlockRef(''); setErrorLabel(''); setCorrections(''); };
  const saveText = async (event) => { event.preventDefault(); await action(`/api/admin/levels/${selectedTextLevel.id}/config`, { method: 'PUT', body: { lines: linesText.split('\n').map((line) => line.trim()).filter(Boolean) } }); };
  return <><section className="admin-panel">
    <div className="eyebrow">SUJETS PFE</div><h2>Bibliothèque des missions</h2>
    <form className="stack-form" onSubmit={addTopic}>
      <div className="collect-form">
        <input className="input" aria-label="Entreprise" required maxLength={100} placeholder="Entreprise" value={topicCompany} onChange={(e) => setTopicCompany(e.target.value)} />
        <input className="input" aria-label="Sujet PFE" required maxLength={200} placeholder="Sujet PFE" value={topicSubject} onChange={(e) => setTopicSubject(e.target.value)} />
      </div>
      <label>Description du poste<textarea className="input" required maxLength={3000} value={topicDescription} onChange={(e) => setTopicDescription(e.target.value)} /><small>Pour le défi ATS, ajoutez « Compétences : » puis jusqu’à dix expressions séparées par des points-virgules.</small></label>
      <button className="btn btn-primary btn-small">Ajouter la mission</button>
    </form>
    <div className="offer-list">{state.topics.map((topic) => <OfferEditor key={topic.id} topic={topic} action={action} />)}</div>
  </section>
    <section className="admin-panel"><div className="eyebrow">BANQUE ATS · VALEUR DÉGRESSIVE</div><h2>Mots-clés &amp; leurres</h2><form className="inline-form" onSubmit={addWord}><input className="input" required placeholder="Mot-clé" value={word} onChange={(e) => setWord(e.target.value)} /><input className="input points-input" type="number" min="1" max="20" value={wordPoints} onChange={(e) => setWordPoints(e.target.value)} /><label className="check-label"><input type="checkbox" checked={isDecoy} onChange={(e) => setIsDecoy(e.target.checked)} /> Leurre</label><button className="btn btn-primary btn-small">Ajouter</button></form><div className="content-list">{state.keywordBank.map((k) => <div key={k.id}><b>{k.keyword}</b><span>{k.is_decoy ? 'Leurre' : 'Mot-clé valide'}</span><small>{k.points} pts</small><button className="text-button danger-text" onClick={() => action(`/api/admin/keywords/${k.id}`, { method: 'DELETE' })}>Supprimer</button></div>)}</div></section>
    <section className="admin-panel"><div className="eyebrow">CORRECTION CV</div><h2>Textes de mission</h2><form className="stack-form" onSubmit={saveText}><label>Niveau<select className="input" value={selectedTextLevel?.id} onChange={(e) => setErrorLevelId(Number(e.target.value))}>{editableLevels.map((level) => <option key={level.id} value={level.id}>{level.title}</option>)}</select></label><label>Une ligne par bloc<textarea className="input keyword-area" value={linesText} onChange={(e) => setLinesText(e.target.value)} maxLength={12000} /></label><button className="btn btn-primary btn-small">Enregistrer le texte</button></form></section>
    <section className="admin-panel"><div className="eyebrow">CORRECTION CV</div><h2>Erreurs attendues</h2><form className="inline-form error-editor" onSubmit={addError}><select className="input" value={errorLevelId} onChange={(e) => setErrorLevelId(Number(e.target.value))}>{editableLevels.map((level) => <option key={level.id} value={level.id}>{level.title}</option>)}</select><input className="input" required placeholder="N° de ligne" value={blockRef} onChange={(e) => setBlockRef(e.target.value)} /><input className="input" required placeholder="Type de problème" value={errorLabel} onChange={(e) => setErrorLabel(e.target.value)} /><textarea className="input" required placeholder="Corrections acceptées (une par ligne)" value={corrections} onChange={(e) => setCorrections(e.target.value)} /><input className="input points-input" type="number" min="1" max="20" value={errorPoints} onChange={(e) => setErrorPoints(e.target.value)} /><button className="btn btn-primary btn-small">Ajouter l’erreur</button></form><div className="content-list">{state.cvErrors.filter((item) => item.level_id === selectedTextLevel?.id).map((item) => <div key={item.id}><b>Ligne {item.block_ref} · {item.label}</b><span>{item.points} pts</span><small>Niveau {item.level_id}</small><button className="text-button danger-text" onClick={() => action(`/api/admin/errors/${item.id}`, { method: 'DELETE' })}>Supprimer</button></div>)}</div></section></>;
}

function OfferEditor({ topic, action }) {
  const [description, setDescription] = useState(topic.description);
  const [busy, setBusy] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await action(`/api/admin/topics/${topic.id}/description`, { method: 'PUT', body: { description } });
    } catch { /* message affiché dans le tableau de bord */ }
    finally { setBusy(false); }
  };
  return <details className="offer-card">
    <summary><b>{topic.company}</b> · {topic.pfe_subject} {topic.taken_by && <small>· {topic.taken_by}</small>}</summary>
    <form className="stack-form" onSubmit={save}>
      <label>Description du poste<textarea className="input" required maxLength={3000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="inline-actions">
        <button className="btn btn-primary btn-small" disabled={busy || description.trim() === topic.description}>Enregistrer</button>
        <button type="button" className="text-button danger-text" disabled={Boolean(topic.taken_by_group_id)} onClick={() => action(`/api/admin/topics/${topic.id}`, { method: 'DELETE' }).catch(() => {})}>Supprimer</button>
      </div>
    </form>
  </details>;
}

function HandInsAdmin({ state }) {
  const received = new Set((state.handIns || []).map(({ group_id, level_id }) => `${group_id}:${level_id}`));
  const submissions = new Map(state.submissions.map((submission) => [`${submission.group_id}:${submission.level_id}`, submission]));
  return <section className="admin-panel">
    <h2>Travaux remis</h2>
    <div className="table-scroll"><table>
      <thead><tr><th>Équipe</th>{state.levels.map((level) => <th key={level.id} scope="col">{level.title}</th>)}</tr></thead>
      <tbody>{state.groups.map((group) => <tr key={group.id}>
        <th scope="row">{group.name || group.code}</th>
        {state.levels.map((level) => {
          const key = `${group.id}:${level.id}`;
          const submission = submissions.get(key);
          const payload = submission?.payload;
          const review = level.type === 'keywords' ? payload?.text : level.type === 'cv' ? payload?.answers?.map(({ block_ref, correction }) => `Bloc ${block_ref} · ${correction}`).join('\n') : null;
          return <td key={level.id}>{received.has(key)
            ? review ? <details><summary>Remis ✓ · {submission.score} pts</summary><p className="handin-review">{review}</p></details> : <strong>Remis ✓</strong>
            : submission ? 'Brouillon' : level.status === 'closed' ? 'Non remis' : 'En attente'}</td>;
        })}
      </tr>)}</tbody>
    </table></div>
    {!state.groups.length && <p>Aucune équipe dans cette session.</p>}
  </section>;
}

function LettersAdmin({ state, action, notify }) {
  const letters = state.submissions.filter(({ type, payload }) => type === 'letter' && payload.status === 'submitted');
  return <section className="admin-panel">
    <h2>Lettres de motivation</h2>
    {letters.length === 0 && <p>Aucune lettre remise pour le moment.</p>}
    {letters.map((letter) => <LetterReview key={`${letter.id}-${letter.payload.revision}`} letter={letter}
      offer={state.topics.find((topic) => topic.taken_by_group_id === letter.group_id)}
      published={Boolean(state.podium)} action={action} notify={notify} />)}
  </section>;
}

function LetterReview({ letter, offer, published, action, notify }) {
  const { revision, rating, text } = letter.payload;
  const [marks, setMarks] = useState(rating?.marks || {});
  const [feedback, setFeedback] = useState(rating?.feedback || '');
  const [busy, setBusy] = useState(false);
  const score = letterRubric.reduce((sum, { key }) => sum + (marks[key] === '' ? 0 : Number(marks[key] || 0)), 0);
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await action(`/api/admin/letters/${letter.id}/rate`, { method: 'POST', body: {
        revision, marks: Object.fromEntries(letterRubric.map(({ key }) => [key, Number(marks[key])])), feedback
      } });
      notify(`Note enregistrée · ${result.score}/${letterMaxScore}`);
    } catch { /* message affiché dans le tableau de bord */ }
    finally { setBusy(false); }
  };
  return <details className="letter-review">
    <summary><b>{letter.group_name}</b><span>{rating ? `${rating.total}/${letterMaxScore}` : 'À noter'}</span></summary>
    {offer && <p>{offer.pfe_subject} · {offer.company}</p>}
    <div className="letter-reading">{text}</div>
    {published ? rating && <LetterMarks rating={rating} /> : <form className="stack-form letter-rubric" onSubmit={save}>
      {letterRubric.map(({ key, label, hint, max }) => <label key={key}>
        <span>{label} · /{max}<small>{hint}</small></span>
        <input className="input" type="number" min="0" max={max} step="1" required value={marks[key] ?? ''} disabled={busy}
          onChange={(event) => setMarks({ ...marks, [key]: event.target.value })} />
      </label>)}
      <label>Commentaire (facultatif)<textarea className="input" maxLength={2000} value={feedback} disabled={busy} onChange={(event) => setFeedback(event.target.value)} /></label>
      <div className="inline-actions"><strong>{score}/{letterMaxScore}</strong><button className="btn btn-primary" disabled={busy}>{rating ? 'Mettre à jour la note' : 'Attribuer la note'}</button></div>
    </form>}
  </details>;
}

function InboxAdmin({ state, action }) {
  const rate = async (email) => {
    const subjectValue = prompt(`Objet (0 à 5) — ${email.group_name}`, '4');
    if (subjectValue === null) return;
    const toneValue = prompt('Ton (0 à 5)', '4');
    if (toneValue === null) return;
    const attachmentValue = prompt('Qualité du dossier (0 à 5)', (email.cv_document && email.letter_text) || (email.cv_path && email.letter_path) ? '5' : '2');
    if (attachmentValue === null) return;
    const subject = Number(subjectValue), tone = Number(toneValue), attachments = Number(attachmentValue);
    if ([subject, tone, attachments].every((n) => Number.isInteger(n) && n >= 0 && n <= 5)) await action(`/api/admin/inbox/${email.id}/rate`, { method: 'POST', body: { ratings: { subject, tone, attachments } } });
  };
  return <section className="admin-panel"><div className="eyebrow">CANDIDATURES REÇUES</div><h2>Boîte de réception</h2>{!state.inbox?.length ? <p className="muted">Aucune candidature reçue pour l’instant.</p> : state.inbox.map((item) => <article className="mail-card" key={item.id}><div className="section-head"><div><b>{item.group_name}</b><p>{new Date(item.received_at + 'Z').toLocaleString('fr-FR')}</p></div><button className="btn btn-primary btn-small" onClick={() => rate(item)}>Noter la candidature</button></div><h3>{item.subject}</h3><p className="mail-preview">{item.body}</p><ApplicationDocuments cv={item.cv_document} letter={item.letter_text} /><div className="inline-actions">{!item.cv_document && item.cv_path && <a className="text-button" href={`/uploads/${item.cv_path}`} target="_blank" rel="noreferrer">Télécharger le CV PDF</a>}{!item.letter_text && item.letter_path && <a className="text-button" href={`/uploads/${item.letter_path}`} target="_blank" rel="noreferrer">Télécharger la lettre PDF</a>}</div></article>)}</section>;
}

function FocusAdmin({ state, action }) {
  return <section className="admin-panel"><div className="eyebrow">INTÉGRITÉ DE SESSION</div><h2>Journal des sorties de focus</h2>{!state.focusEvents?.length ? <p className="muted">Aucune sortie enregistrée.</p> : <div className="table-scroll"><table><thead><tr><th>ÉQUIPE</th><th>NIVEAU</th><th>DURÉE</th><th>MALUS</th><th>HEURE</th><th></th></tr></thead><tbody>{state.focusEvents.map((event) => <tr key={event.id}><td>{event.group_name}</td><td>{event.level_title}</td><td>{event.duration_sec}s</td><td>-{event.penalty}</td><td>{new Date(event.created_at + 'Z').toLocaleTimeString('fr-FR')}</td><td>{event.penalty > 0 && <button className="text-button" onClick={() => action(`/api/admin/focus/${event.id}/revoke`, { method: 'POST' })}>Annuler le malus</button>}</td></tr>)}</tbody></table></div>}</section>;
}

export default App;
