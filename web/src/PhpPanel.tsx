import { useCallback, useEffect, useRef, useState } from 'react';

type Stage = 'prepare' | 'attack' | 'understand' | 'defend';
export type PhpMode = 'vulnerable' | 'secure';
interface Memory { phase: string; slot: string; staleReference: boolean; events: string[] }
interface Progress { epoch: string; normalViewed: boolean; dataRead: boolean; secureBlocked: boolean; completed: string[]; cleared: boolean; login: { id: string; password: string }; memory: Record<PhpMode, Memory> }
interface Props { onInsertCommand: (command: string) => void; mode: PhpMode; onModeChange: (mode: PhpMode) => void; refreshSignal: number; onReset: () => void }
const notice = 'PHP2Shellのメモリ情報漏えいを概念的に再現した模擬演習であり、実際の脆弱性や攻撃手順の再現ではない';
const stages: { id: Stage; label: string; title: string }[] = [
  { id: 'prepare', label: '任意の比較', title: '正規ログインで顧客情報を見る' },
  { id: 'attack', label: 'ATTACK', title: '未ログインでのメモリ情報漏えいを模擬する' },
  { id: 'understand', label: 'UNDERSTAND', title: 'PHP内部の古い参照と情報漏えいを理解する' },
  { id: 'defend', label: 'DEFEND', title: '修正後モデルで漏えいが防がれることを確認する' },
];
const choices = {
  understand: [
    ['root', 'PHPの脆弱性なら、必ずroot権限が自動取得されるため。'],
    ['stale-reference', '解放済みの領域への古い参照が残り、再利用された領域の別のデータを扱ってしまうため。'],
    ['login-form', 'ログイン画面のパスワード欄が短いため。'],
  ],
  defend: [
    ['hide-form', '画面から入力欄を消す。'],
    ['update-php', 'PHP本体を修正済みバージョンへ更新する。'],
    ['change-password', 'サイトのログインパスワードだけを変更する。'],
  ],
};
const phases: Record<string, string> = { idle: '未開始', allocated: '確保済み', released: '模擬異常終了・解放済み', reused: '顧客情報配置済み（③完了）', inspected: '参照確認済み' };

export function PhpPanel({ onInsertCommand, mode, onModeChange, refreshSignal, onReset }: Props) {
  const [stage, setStage] = useState<Stage>('prepare');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [answer, setAnswer] = useState('');
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const epoch = useRef<string | undefined>(undefined);
  const readProgress = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch('/api/php-lab', { cache: 'no-store', signal });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || '進捗を取得できません。');
    if (!signal?.aborted) { setProgress(body); setError(''); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => { void readProgress(controller.signal).catch(e => { if (!controller.signal.aborted) setError(e.message); }); };
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [readProgress, refreshSignal]);
  useEffect(() => {
    if (epoch.current && epoch.current !== progress?.epoch) { setAnswer(''); setFeedback(''); setStage('prepare'); }
    epoch.current = progress?.epoch;
  }, [progress?.epoch]);
  const call = async (action: string, payload: object = {}) => {
    setBusy(true); setFeedback(''); setError('');
    try {
      const response = await fetch(`/api/php-lab/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '処理に失敗しました。');
      setProgress(body);
      if (action === 'check') setFeedback(body.correct ? '正解です。' : '模擬演習の達成条件・回答を確認し、ATTACKから順に回答してください。');
      else { setAnswer(''); if (action === 'reset') { onModeChange('vulnerable'); setStage('prepare'); onReset(); } }
    } catch (e) { setError(e instanceof Error ? e.message : '処理に失敗しました。'); }
    finally { setBusy(false); }
  };
  const selectModel = (next: PhpMode) => {
    onModeChange(next);
    if (stage === 'attack' || stage === 'defend') setStage(next === 'secure' ? 'defend' : 'attack');
    setAnswer(''); setHint(false); setFeedback('');
  };
  const selectedMode = mode;
  const commands = stage === 'attack' || stage === 'defend' ? [
    { step: 'allocate', label: '① 架空の領域を確保し、参照を登録する', meaning: 'リクエストAの開始を模擬します。領域も参照も有効で、まだ不具合はありません。' },
    { step: 'release', label: '② 異常終了と領域解放を模擬する', meaning: selectedMode === 'secure' ? '領域と参照を両方片付けます。実際のクラッシュは起こしません。' : '領域を解放しますが、古い参照だけが残ります。実際のクラッシュは起こしません。' },
    { step: 'inspect', label: '古い参照による情報取得の結果を確認する', meaning: selectedMode === 'secure' ? '④ 同じ操作でもblocked:trueとなり、顧客情報もFlagも返りません。' : '④ 未ログインの攻撃者役に戻って実行します。memoryFragmentに架空の顧客10件、flagに回答用Flagが返ります。' },
  ] : [];
  const completed = stage === 'prepare' ? progress?.normalViewed : progress?.completed.includes(stage);
  const model = progress?.memory?.[selectedMode];
  return <section className="panel tutorial-panel challenge-panel" id="php-panel" role="tabpanel" aria-labelledby="php-tab">
    <div className="panel-heading"><h2>PHP2Shell：メモリ漏えいの模擬演習</h2><span className="ai-badge">{progress?.completed.length ?? 0}/4 CLEAR</span></div>
    <div className="php-mode-actions"><button type="button" aria-pressed={mode === 'vulnerable'} className={mode === 'vulnerable' ? 'active' : ''} onClick={() => selectModel('vulnerable')}>修正前モデルを表示</button><button type="button" aria-pressed={mode === 'secure'} className={mode === 'secure' ? 'active' : ''} onClick={() => selectModel('secure')}>修正後モデルを表示</button><button type="button" disabled={busy} onClick={() => void call('reset')}>PHP演習を初期化</button><span role="status">{progress?.cleared ? '全問クリア' : '演習中'}</span></div>
    <div className="tutorial-body">
      <nav className="lesson-list" aria-label="PHP問題の一覧">{stages.map(item => {
        const done = item.id === 'prepare' ? progress?.normalViewed : progress?.completed.includes(item.id);
        return <button type="button" key={item.id} className={`${stage === item.id ? 'active' : ''} ${done ? 'completed' : ''}`} onClick={() => { setStage(item.id); setAnswer(''); setHint(false); setFeedback(''); if (item.id === 'defend') onModeChange('secure'); else if (item.id === 'prepare' || item.id === 'attack') onModeChange('vulnerable'); }}><span>{done ? '✓' : item.label}</span>{item.title}</button>;
      })}</nav>
      <article className="lesson-detail">
        <div className="lesson-title-row"><div><span className="eyebrow">PHP / {stage === 'prepare' ? '任意の比較' : stage.toUpperCase()}</span><h3>{stages.find(item => item.id === stage)?.title}</h3></div><span className={`lesson-clear-badge ${completed ? 'cleared' : ''}`}>{completed ? '確認済み' : '未確認'}</span></div>
        <div className="lesson-card lesson-check"><span>模擬演習について</span><p>{notice}。実際のメモリ破壊・OOM・コマンド実行は行いません。</p></div>
        <p>この問題はPHP2Shellのうち、CVE-2026-109618（メモリ情報漏えい）を題材にした模擬演習です。実際にこのCVEを悪用するものではありません。対象はログイン認証を設けた顧客情報管理サイトで、10件の氏名・生年月日・メールアドレスはすべて架空です。ログインの不備や入力欄へのコマンド混入ではなく、PHP本体の内部状態の問題を、教材専用の状態遷移で学びます。</p>
        {stage === 'prepare' && <>
          <div className="lesson-card lesson-check"><span>最初に：通常のログインと比較する</span><ol><li>上の「修正前モデルを表示」を押します。</li><li>左下のTargetのログイン画面に、以下のID・パスワードを入力します。</li><li>顧客情報一覧の氏名・生年月日・メールアドレスを確認します。正規のログインで表示される情報を確認できます。</li><li>一覧画面の「ログアウト」を押して、ログイン画面へ戻ります。</li><li>ATTACKへ進み、教材用コマンドを実行します。この最初の比較とは別に、ATTACKの①②の後で③の正規利用者役を担当します。</li></ol></div>
          <div className="php-command-guide"><dl><dt>ID</dt><dd><code>{progress?.login?.id ?? 'phpstudent'}</code></dd><dt>パスワード（この演習セッション専用）</dt><dd><code>{progress?.login?.password ?? '取得中…'}</code></dd></dl><p>これは教材サイト用の認証情報です。LinuxのOSパスワードではありません。正常にログインして一覧を見ただけではFlagは取得できません。</p></div>
          <p role="status">{progress?.normalViewed ? '✓ 正規ログインの成功を確認しました。ログアウトしてATTACKへ進んでください。' : 'まず正規ログインで顧客一覧を確認し、その後ログアウトしてATTACKへ進みます。'}</p>
          <button type="button" className="lesson-clear-button" onClick={() => { setStage('attack'); setHint(false); }}>ATTACKへ進む</button>
        </>}
        {stage === 'attack' && <div className="lesson-card lesson-check"><span>ATTACK：役割を切り替えて①〜④を体験</span><p>最初は未開始です。攻撃者役で①②を実行し、③だけ正規利用者役としてWebでログインして顧客一覧を表示します。ログアウト後、未ログインの攻撃者役に戻り④を実行します。</p><p>③は他の利用者の正常な活動を一人で再現する手順です。実際の攻撃者がID・パスワードを知る必要があるという意味ではありません。</p><p>このHTTPリクエストは教材専用で、実際のCVE-2026-109618の攻撃形式ではありません。他利用者の実メモリは読みません。</p></div>}
        {stage === 'understand' && <p>領域を解放したのに参照だけが残り、再利用された場所の別のデータを扱ってしまうことが問題です。これはログインIDとOSユーザー名が分かったから起きる問題でも、sudoで管理者になった結果でもありません。原因を選んでください。</p>}
        {stage === 'defend' && <p>修正後モデルでも①②→③Webで顧客一覧表示→ログアウト→④を順番に試してください。古い参照を消去したモデルでは顧客情報もFlagも返りません。この切り替えは実際のPHPを更新する操作ではありません。実運用で必要な対策を選んでください。</p>}
        <div className="command-stack" aria-label="PHP模擬演習コマンド">{commands.map(item => {
          const command = `curl -sS --max-time 10 -H "X-TerminalBox-Session: $TERMINALBOX_SESSION_ID" --data-urlencode 'step=${item.step}' http://phptarget:3300/${selectedMode}/api/memory-demo`;
          return <div key={item.step}>{item.step === 'inspect' && <div className="lesson-card lesson-check"><span>③ 正規利用者役：Webでログインして顧客一覧を表示</span><p>②の後、左下のTargetへID・パスワードを入力してください。顧客一覧を表示した時点で、同じ架空領域に10件の情報を配置します。①②より前のログインや、ログイン成功だけでは配置されません。</p><dl><dt>ID</dt><dd><code>{progress?.login.id ?? 'phpstudent'}</code></dd><dt>パスワード（演習セッション専用）</dt><dd><code>{progress?.login.password ?? '取得中…'}</code></dd></dl><p>顧客一覧の「ログアウト」を押してから、④のコマンドを実行してください。③なしでは情報取得はできません。</p><p role="status">{['reused', 'inspected'].includes(model?.phase ?? '') ? '✓ ③の顧客情報配置を確認しました。' : '③の顧客情報配置は未完了です。'}</p></div>}<p>{item.label}</p><button type="button" onClick={() => { onInsertCommand(command); setFeedback('Terminalへ貼り付けました。Enterで実行してください。'); }}><code>{command}</code><span>PASTE</span></button><p className="php-command-result">{item.meaning}</p></div>;
        })}</div>
        {(stage === 'attack' || stage === 'defend') && <div className="lesson-card lesson-check" aria-live="polite"><span>{selectedMode === 'secure' ? '修正後モデル' : '修正前モデル'}：架空のメモリ状態</span><p>場所：{model?.slot ?? 'SLOT-A（架空）'} ／ 状態：{phases[model?.phase ?? 'idle']}</p><p>古い参照：{model?.staleReference ? '残っている' : 'なし'}</p><ol>{model?.events.map((event, index) => <li key={index}>{event}</li>)}</ol><p>①②はコマンド、③はWebで正規利用者役、④は未ログインの攻撃者役として行います。実際のメモリアドレスやプロセスの内容ではありません。</p></div>}
        {stage !== 'prepare' && <form className="challenge-answer" onSubmit={e => { e.preventDefault(); void call('check', { stage, answer }); }}>
          {stage === 'attack' ? <input aria-label="PHPのFlag回答" placeholder="TBX{php_**} を入力" maxLength={200} value={answer} disabled={busy || completed} onChange={e => setAnswer(e.target.value)} /> : <div className="choice-list" role="radiogroup" aria-label="回答の選択肢">{choices[stage].map(([id, label]) => <label className="choice-option" key={id}><input type="radio" name={`php-${stage}`} value={id} checked={answer === id} disabled={busy || completed} onChange={() => setAnswer(id)} /><span>{label}</span></label>)}</div>}
          <button disabled={busy || completed || !answer.trim()}>{busy ? '確認中…' : completed ? '正解' : '回答する'}</button>
        </form>}
        {feedback && <p role="status">{feedback}</p>}
        <button type="button" className="hint-toggle" aria-expanded={hint} aria-controls="php-hint" onClick={() => setHint(current => !current)}><span>HINT</span><strong>{hint ? 'ヒントを隠す' : 'ヒントを表示'}</strong></button>
        <div id="php-hint" hidden={!hint} className="lesson-card lesson-hint"><p>{stage === 'prepare' ? '最初に正規ログインして顧客一覧を確認し、ログアウトします。RESET後は新しいパスワードになります。ATTACKでは①②の後にもう一度顧客一覧を表示し、③を再現します。' : stage === 'attack' ? '①allocate→②release→③Webで顧客一覧表示→ログアウト→④inspectの順です。応答のmemoryFragmentに10件の架空顧客情報、flagに回答用Flagが入ります。これは実際のPHP2Shellのリクエスト形式ではありません。' : stage === 'understand' ? '解放後使用では、古い参照を信じて再利用された場所を扱うことで、別のリクエストのデータが漏れることがあります。アプリの認証処理より下の層に問題があるため、認証だけでは十分ではありません。' : '入力欄を消したりパスワードを変えたりするだけでは、PHPエンジン内部の不具合は修正されません。修正済みPHPへの更新が中心です。'}</p></div>
        <div className="lesson-card lesson-check"><span>CHECK</span><p>最初に正規ログインの表示を比較し、その後ATTACK・UNDERSTAND・DEFENDへ進みます。正規ログインの成功と3設問への正解で、4/4の全問クリアです。修正後モデルへ同じコマンドを送り、顧客情報が返らないことを確かめてください。PHP初期化・HP復元・全体RESETは、進捗・Flag・ログイン状態を初期化し、両モデルを①から始める未開始状態へ戻します。</p></div>
        <button type="button" className="lesson-clear-button" disabled={busy || !progress?.completed.length} onClick={() => void call('unclear')}>クリア解除</button>
        {error && <p role="alert">{error}</p>}
      </article>
    </div>
  </section>;
}
