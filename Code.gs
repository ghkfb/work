/**
 * 신촌점 근무표 · 업무분장 실시간 공유 서버 (Google Apps Script)
 *
 * 시트에서 [확장 프로그램 → Apps Script]로 붙여 넣어도 되고,
 * script.google.com 에서 [새 프로젝트]로 붙여 넣어도 됩니다(아이패드·휴대폰은 이쪽).
 * 새 프로젝트로 만들면 처음 실행할 때 '신촌점 근무 데이터' 시트를 내 드라이브에 자동으로 만듭니다.
 *
 * 1) 아래 두 코드를 원하는 값으로 바꾸세요. (영문·숫자 8자 이상 추천)
 *    - VIEW_KEY : 보기 코드. 직원용 연결 코드에 들어갑니다.
 *    - EDIT_KEY : 수정 비밀번호. 점장님(근무표 앱)만 아세요.
 * 2) 저장 → 배포 → 새 배포 → 유형 '웹 앱', 실행: '나', 액세스 권한: '모든 사용자' → 배포
 * 3) 나온 웹 앱 URL(…/exec)을 근무표 앱의 [실시간 공유]에 넣으세요.
 *
 * 근무 데이터는 스프레드시트의 '_data', '_meta' 시트에 저장됩니다. 이 시트는 직접 고치지 마세요.
 * 틀린 코드가 10분 안에 20번 들어오면 10분 동안 잠기고, '_log' 시트에 기록됩니다.
 */
const VIEW_KEY = '여기에-보기코드';
const EDIT_KEY = '여기에-수정비밀번호';

const CHUNK = 40000;   // 셀 하나에 넣을 글자 수 (시트 셀 한도 5만 자)
const MAX_FAILS = 20;  // 10분 안에 틀린 코드가 이만큼 들어오면
const LOCK_SEC = 600;  // 10분 동안 모든 접속을 막음 (코드를 계속 넣어 보는 시도 차단)

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, error: 'bad_request' }); }
  if (VIEW_KEY.indexOf('여기에') === 0 || EDIT_KEY.indexOf('여기에') === 0) return out({ ok: false, error: 'keys_not_set' });
  if (isLocked_()) return out({ ok: false, error: 'locked' });
  const role = req.key === EDIT_KEY ? 'edit' : req.key === VIEW_KEY ? 'view' : 'none';
  if (role === 'none') { recordFail_(); return out({ ok: false, error: 'auth', role: 'none' }); }

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const meta = readMeta();
    if (req.action === 'check') return out({ ok: true, role: role, rev: meta.rev });

    if (req.action === 'get') {
      if (req.since && Number(req.since) === meta.rev) return out({ ok: true, unchanged: true, rev: meta.rev, updatedAt: meta.updatedAt, by: meta.by });
      return out({ ok: true, rev: meta.rev, updatedAt: meta.updatedAt, by: meta.by, data: readData() });
    }
    if (req.action === 'put') {
      if (role !== 'edit') return out({ ok: false, error: 'auth' });
      if (Number(req.baseRev || 0) !== meta.rev) {
        return out({ ok: false, error: 'conflict', rev: meta.rev, updatedAt: meta.updatedAt, by: meta.by, data: readData() });
      }
      writeData(req.data);
      const m = { rev: meta.rev + 1, updatedAt: Date.now(), by: String(req.by || '') };
      writeMeta(m);
      return out({ ok: true, rev: m.rev, updatedAt: m.updatedAt });
    }
    return out({ ok: false, error: 'unknown_action' });
  } finally {
    lock.releaseLock();
  }
}

// ---------- 틀린 코드 반복 차단 ----------
function isLocked_() {
  return CacheService.getScriptCache().get('lock') === '1';
}
function recordFail_() {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('fails') || 0) + 1;
  cache.put('fails', String(n), LOCK_SEC);
  if (n >= MAX_FAILS) {
    cache.put('lock', '1', LOCK_SEC);
    cache.remove('fails');
    try { sheet_('_log').appendRow([new Date(), '틀린 코드가 ' + MAX_FAILS + '번 들어와 10분 동안 잠금']); } catch (e) {}
  }
  Utilities.sleep(800);   // 틀릴 때마다 조금 늦게 응답해서 반복 시도를 느리게 함
}

function doGet() {
  const ss = book_();
  return out({ ok: true, message: '신촌점 근무표 서버가 작동 중입니다.', sheet: ss.getName() });
}

// 데이터를 저장할 스프레드시트: 시트에 붙인 코드면 그 시트, 아니면 처음 한 번 새로 만들어 기억해 둠
function book_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  const ss = SpreadsheetApp.create('신촌점 근무 데이터');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

function sheet_(name) {
  const ss = book_();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}
function readMeta() {
  const v = sheet_('_meta').getRange('A1:C1').getValues()[0];
  return { rev: Number(v[0]) || 0, updatedAt: Number(v[1]) || 0, by: String(v[2] || '') };
}
function writeMeta(m) {
  sheet_('_meta').getRange('A1:C1').setValues([[m.rev, m.updatedAt, m.by]]);
}
function readData() {
  const sh = sheet_('_data'), n = sh.getLastRow();
  if (!n) return null;
  // 각 칸 앞에 붙인 'x'를 떼고 이어 붙임
  const s = sh.getRange(1, 1, n, 1).getValues().map(function (r) { return String(r[0]).slice(1); }).join('');
  return s ? JSON.parse(s) : null;
}
function writeData(obj) {
  const sh = sheet_('_data'), s = JSON.stringify(obj), rows = [];
  for (let i = 0; i < s.length; i += CHUNK) rows.push(['x' + s.slice(i, i + CHUNK)]);
  sh.clearContents();
  if (rows.length) sh.getRange(1, 1, rows.length, 1).setNumberFormat('@').setValues(rows);
}
function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
