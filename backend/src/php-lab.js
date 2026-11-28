import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const LESSON_PATH = fileURLToPath(new URL('../../php-target/lesson.php', import.meta.url));
export const PHP_SIMULATION_NOTICE = 'PHP2Shellのメモリ情報漏えいを概念的に再現した模擬演習であり、実際の脆弱性や攻撃手順の再現ではない';
export const PHP_CHOICES = { understand: 'stale-reference', defend: 'update-php' };
export const PHP_SIMULATION_CVE = 'CVE-2026-109618';
const newMemory = () => ({ phase: 'idle', slot: 'SLOT-A（架空）', staleReference: false, payload: '', events: [] });

export function createPhpState() {
  return { epoch: randomBytes(16).toString('hex'), flag: `TBX{php_${randomBytes(1).toString('hex')}}`, readyModelVersion: 3, normalViewed: false, dataRead: false, secureBlocked: false, completed: [], loginPassword: randomBytes(9).toString('base64url'), auth: {}, loginAttempts: [], memory: { vulnerable: newMemory('vulnerable'), secure: newMemory('secure') } };
}

export function phpState(session) {
  // Reset obsolete command-dispatch lessons when a session survives a code reload.
  if (session.phpLab?.readyModelVersion !== 3) session.phpLab = createPhpState();
  return session.phpLab;
}

export function phpSummary(session) {
  const state = phpState(session);
  const memory = Object.fromEntries(Object.entries(state.memory).map(([mode, value]) => [mode, { phase: value.phase, slot: value.slot, staleReference: value.staleReference, events: [...value.events] }]));
  const completed = [...(state.normalViewed ? ['prepare'] : []), ...state.completed.filter(id => id !== 'prepare')];
  return { epoch: state.epoch, simulation: true, cve: PHP_SIMULATION_CVE, notice: PHP_SIMULATION_NOTICE, normalViewed: state.normalViewed, dataRead: state.dataRead, secureBlocked: state.secureBlocked, completed, cleared: ['prepare', 'attack', 'understand', 'defend'].every(id => completed.includes(id)), login: { id: 'phpstudent', password: state.loginPassword }, memory };
}

export function checkPhpAnswer(session, stage, answer) {
  const state = phpState(session);
  const correct = stage === 'attack'
    ? state.dataRead && answer === state.flag
    : stage === 'understand'
      ? state.completed.includes('attack') && answer === PHP_CHOICES.understand
      : stage === 'defend' && state.completed.includes('understand') && state.secureBlocked && answer === PHP_CHOICES.defend;
  if (correct && !state.completed.includes(stage)) state.completed.push(stage);
  return { correct: Boolean(correct), ...phpSummary(session) };
}

// Real PHP is used only for the ordinary authenticated fixture read.
// The memory demonstration below is a JavaScript state machine, not an exploit.
export async function runPhpLesson() {
  const child = execFileAsync('/usr/bin/setpriv', [
    '--reuid=1001', '--regid=1001', '--clear-groups', '--no-new-privs',
    '/usr/bin/php', '-n', '-d', 'memory_limit=32M', '-d', 'max_execution_time=2',
    '-d', 'display_errors=0', '-d', 'log_errors=0', '-d', 'allow_url_fopen=0',
    '-d', 'disable_functions=exec,system,shell_exec,passthru,popen,proc_open,pcntl_exec,mail,fsockopen,pfsockopen,stream_socket_client,stream_socket_server',
    LESSON_PATH,
  ], { timeout: 3000, maxBuffer: 16_384, env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, cwd: '/' });
  child.child.stdin.on('error', () => { /* execFile reports startup/exit failures. */ });
  child.child.stdin.end(JSON.stringify({ action: 'customers' }));
  const { stdout } = await child;
  const result = JSON.parse(stdout);
  if (result.status !== 200 || typeof result.output !== 'string' || !/^PHP \d/.test(result.runtime ?? '')) throw new Error('PHP教材の実行結果が不正です。');
  return result;
}

// Step ③ belongs to the authenticated normal-user request, not the attacker API.
export function placePhpCustomerData(session, mode, output) {
  const model = phpState(session).memory[mode];
  if (model.phase !== 'released') return;
  model.payload = output;
  model.phase = 'reused';
  model.events.push('③ 正規利用者役がWebで顧客一覧を表示し、同じ架空領域に顧客情報が配置されました。');
}

export async function simulatePhpMemory(session, mode, step) {
  const info = { simulation: true, cve: PHP_SIMULATION_CVE, notice: PHP_SIMULATION_NOTICE };
  if (!['vulnerable', 'secure'].includes(mode) || !['allocate', 'release', 'inspect'].includes(step)) {
    return { status: 400, ...info, error: '教材ではstep=allocate、release、inspectだけを指定できます。③はWebで顧客一覧を表示してください。' };
  }
  const state = phpState(session);
  const model = state.memory[mode];
  const result = extra => ({ status: 200, ...info, mode, step, phase: model.phase, slot: model.slot, staleReference: model.staleReference, events: [...model.events], ...extra });
  if (step === 'allocate') {
    if (model.phase !== 'idle') return { status: 409, ...info, error: '①は開始時だけ実行できます。やり直す場合はPHP演習を初期化してください。' };
    model.phase = 'allocated';
    model.events.push('① リクエストAの架空領域を確保し、有効な参照を登録しました。');
    return result({ blocked: false });
  }
  if (step === 'release') {
    if (model.phase !== 'allocated') return { status: 409, ...info, error: '先に① step=allocateを実行してください。' };
    model.phase = 'released';
    model.staleReference = mode === 'vulnerable';
    model.events.push('② 異常終了・領域解放を模擬しました。実際のOOMやクラッシュは起こしません。');
    model.events.push(model.staleReference ? '修正前：解放済み領域への古い参照が残っています。' : '修正後：古い参照も消去しました。');
    return result({ blocked: false });
  }
  if (!['reused', 'inspected'].includes(model.phase)) return { status: 409, ...info, error: '①②を実行後、③正規利用者役としてWebでログインして顧客一覧を表示し、ログアウトしてください。' };
  const blocked = !model.staleReference;
  if (blocked) state.secureBlocked = true;
  else state.dataRead = true;
  if (model.phase !== 'inspected') model.events.push(blocked ? '④ 古い参照がないため、顧客情報は返りません。' : '④ 未ログインの攻撃者役へ架空の顧客情報が漏れる影響を模擬しました。');
  model.phase = 'inspected';
  return result({ blocked, ...(!blocked ? { memoryFragment: `[架空のメモリ断片 / ${model.slot}]\n${model.payload}`, flag: state.flag } : {}) });
}
