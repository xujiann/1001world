/* ============================================================
   w-net.js — 群岛集市轻后端(Supabase,v3)
   渐进增强:NET_URL/NET_KEY 为空时全部功能静默停用,游戏照常。
   安全:anon key 公开属设计内,边界在数据库 RLS;
        下载的岛屿码一律回到 uisleDec9 白名单校验后才渲染。
   ============================================================ */
export const NET_URL = 'https://bxxfucrzjemnirltfavx.supabase.co';   // Supabase Project URL
export const NET_KEY = 'sb_publishable_Nkiou2WFkw0ODGUQmWumIg_woWn2Ss6';   // anon/publishable key(公开安全,边界在 RLS)

let sb9 = null, uid9 = null, netDead9 = false;

export const netOn = () => !!(NET_URL && NET_KEY);

async function client9() {
  if (!netOn() || netDead9) return null;
  if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return null;
  if (sb9) return sb9;
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb9 = createClient(NET_URL, NET_KEY);
    const { data: s0 } = await sb9.auth.getSession();
    if (!s0 || !s0.session) {
      const res = await sb9.auth.signInAnonymously();
      if (res && res.error) { netDead9 = true; return null; }
    }
    const { data: u0 } = await sb9.auth.getUser();
    uid9 = u0 && u0.user && u0.user.id;
    return sb9;
  } catch (e) {
    netDead9 = true;
    return null;
  }
}

/* 发布/更新自己的岛(每人一行,upsert by owner_uid) */
export async function netPublish(code, name, owner) {
  const c9 = await client9(); if (!c9) return { ok: false, msg: '集市未开通' };
  const { error } = await c9.from('islands')
    .upsert({ owner_uid: uid9, code, name, owner, updated_at: new Date().toISOString() }, { onConflict: 'owner_uid' });
  return error ? { ok: false, msg: error.message } : { ok: true };
}

/* 集市列表:hot=按赞,new=按更新 */
export async function netList(mode) {
  const c9 = await client9(); if (!c9) return [];
  const q9 = c9.from('islands').select('id,name,owner,likes,visits,code')
    .order(mode === 'hot' ? 'likes' : 'updated_at', { ascending: false }).limit(18);
  const { data, error } = await q9;
  return error ? [] : (data || []);
}

export async function netLike(iid) {
  const c9 = await client9(); if (!c9) return;
  await c9.rpc('like_island', { iid });
}

export async function netReport(iid) {
  const c9 = await client9(); if (!c9) return;
  await c9.rpc('report_island', { iid });
}

/* 到访计数(社交实证):迎接一座岛时 +1 */
export async function netVisit(iid) {
  const c9 = await client9(); if (!c9) return;
  await c9.rpc('visit_island', { iid });
}

/* 匿名埋点(fire-and-forget):直接 REST POST 到 events 表,不加载 supabase SDK(轻);
   keepalive 让离场心跳也能送达。无表/失败一律静默,不阻塞游戏。
   隐私:仅记聚合进度/时长 + 一个本地随机 cid(无任何 PII);anon 无 select 策略,读取只在后台。 */
export function netEvent(type, meta) {
  try {
    if (!NET_URL || !NET_KEY) return;
    if (typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    fetch(NET_URL + '/rest/v1/events', {
      method: 'POST', keepalive: true,
      headers: { apikey: NET_KEY, Authorization: 'Bearer ' + NET_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ type, meta: meta || {} }),
    }).catch(() => {});
  } catch (e) {}
}

/* 🏆 每日排行榜 + 🍾 漂流瓶:REST 轻写读(不加载 SDK);无表/断网一律静默,游戏照常 */
const rest9 = (path, opt) => fetch(NET_URL + '/rest/v1/' + path, Object.assign({ headers: { apikey: NET_KEY, Authorization: 'Bearer ' + NET_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' } }, opt));
export function netLbUp(kind, score, cid, alias) {
  try { if (!netOn()) return; rest9('lb', { method: 'POST', keepalive: true, body: JSON.stringify({ kind, score, cid, alias }) }).catch(() => {}); } catch (e) {}
}
export async function netLbTop(kind) {
  try {
    if (!netOn()) return null;
    const d9 = new Date().toISOString().slice(0, 10);
    const r9 = await rest9('lb?select=cid,alias,score&kind=eq.' + kind + '&day=eq.' + d9 + '&limit=200', { method: 'GET' });
    return r9.ok ? await r9.json() : null;
  } catch (e) { return null; }
}
export function netBottleDrop(isle, phrase, cid, alias) {
  try { if (!netOn()) return; rest9('bottles', { method: 'POST', body: JSON.stringify({ isle, phrase, cid, alias }) }).catch(() => {}); } catch (e) {}
}
export async function netBottleFish(isle, cid) {
  try {
    if (!netOn()) return null;
    const r9 = await rest9('bottles?select=phrase,alias,created_at&isle=eq.' + encodeURIComponent(isle) + '&cid=neq.' + encodeURIComponent(cid) + '&order=created_at.desc&limit=24', { method: 'GET' });
    if (!r9.ok) return null;
    const a9 = await r9.json();
    return a9 && a9.length ? a9[Math.floor(Math.random() * a9.length)] : null;
  } catch (e) { return null; }
}

/* ☁️ 云存档:data = 与本地「导出存档码」同格式的文本,每匿名身份一行(见 cloud.sql)。
   安全:RLS 只许本人读写自己那行;跨设备取档走 claim_save RPC(凭绑定码只读复制)。
   健壮性:长挂页面的缓存会话可能掉成匿名态(后台节流耽误刷新)——写前先验真身份,失败刷新重试一次。 */
let who9 = null;   // { anon, email } — authed9/登录/注册时刷新
const setWho9 = u9 => { uid9 = u9 && u9.id; who9 = u9 ? { anon: !!u9.is_anonymous, email: u9.email || '' } : null; };
async function authed9() {
  const c9 = await client9(); if (!c9) return null;
  try { const { data } = await c9.auth.getUser(); setWho9(data && data.user); } catch (e) { setWho9(null); }
  if (!uid9) {
    try { await c9.auth.signInAnonymously(); const { data } = await c9.auth.getUser(); setWho9(data && data.user); } catch (e) {}
  }
  return uid9 ? c9 : null;
}

/* 🔐 真注册:匿名身份直接升级绑邮箱(uid 不变→云档自动跟人)/ 邮箱登录 / 退出 */
export async function netWho() { const c9 = await authed9(); return c9 ? Object.assign({ uid: uid9 }, who9) : null; }
export async function netRegister(email, pass) {
  const c9 = await authed9(); if (!c9) return { ok: false, msg: '登录未就绪,稍后再试' };
  const { data, error } = await c9.auth.updateUser({ email, password: pass });
  if (error) return { ok: false, msg: error.message };
  const u9 = data && data.user;
  const pending = !(u9 && u9.email && u9.email_confirmed_at);   // 项目若开着「邮箱确认」则需去邮箱点链接
  if (!pending) setWho9(u9);
  return { ok: true, pending };
}
export async function netLogin(email, pass) {
  const c9 = await client9(); if (!c9) return { ok: false, msg: '集市未开通' };
  const { error } = await c9.auth.signInWithPassword({ email, password: pass });
  if (error) return { ok: false, msg: error.message };
  try { const { data } = await c9.auth.getUser(); setWho9(data && data.user); } catch (e) {}
  return { ok: true };
}
export async function netLogout() {
  const c9 = await client9(); if (!c9) return;
  try { await c9.auth.signOut(); } catch (e) {}
  setWho9(null);
}
export async function netSaveUp(code, claim) {
  const c9 = await authed9(); if (!c9) return { ok: false, msg: '登录未就绪,稍后再试' };
  const cl9 = (who9 && !who9.anon) ? null : claim;   // 已注册用户凭邮箱跨设备,绑定码置空(免多设备互相覆写码)
  const row9 = () => c9.from('saves').upsert({ owner_uid: uid9, data: code, claim: cl9, updated_at: new Date().toISOString() }, { onConflict: 'owner_uid' });
  let { error } = await row9();
  if (error && /row-level|JWT|401|403/i.test(error.message || '')) {   // 会话失效:刷新后重试一次
    try { await c9.auth.refreshSession(); } catch (e) {}
    ({ error } = await row9());
  }
  return error ? { ok: false, msg: error.message } : { ok: true };
}
export async function netSaveDown() {
  const c9 = await authed9(); if (!c9) return null;
  const { data, error } = await c9.from('saves').select('data,claim,updated_at').eq('owner_uid', uid9).maybeSingle();
  return error ? null : data;
}
export async function netSaveClaim(code) {
  const c9 = await authed9(); if (!c9) return null;
  const { data, error } = await c9.rpc('claim_save', { code });
  return error ? null : data;
}
