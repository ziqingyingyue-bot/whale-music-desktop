'use strict';
/**
 * 会员授权（离线激活码）
 *
 * 激活码 = WHALE-<payloadBase64Url>.<signatureBase64Url>
 *   payload: {"v":1,"plan":"pro","exp":"2026-11-22","sn":"AB12CD","name":"客户备注"}
 *   signature: 用商家私钥对 payload 字符串做 RSA-SHA256 签名
 *
 * 程序里只放公钥：能验签、不能造码。私钥在商家手里（seller/private-key.pem），不随程序发布。
 */
const crypto = require('crypto');
// 邀请密钥不随仓库提供：需要邀请功能时，请在本地生成 invite-key.js（含 INVITE_PRIVATE / INVITE_PUBLIC）。
let INVITE_PRIVATE = '';
let INVITE_PUBLIC = '';
try {
  const inviteKey = require('./invite-key');
  INVITE_PRIVATE = inviteKey.INVITE_PRIVATE || '';
  INVITE_PUBLIC = inviteKey.INVITE_PUBLIC || '';
} catch (e) {
  // 未提供 invite-key.js：邀请码签发/验证功能自动停用
}

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtVy0DR59OJ1+h/DPRMDe
QRtdOBVKL1f06f7zsFUgW9y9X818b1H0Gxh4ONlN1ikvg4KarRdrkZsqbzPYTFtH
/qCdFsRr6PxEbxKo2TbXiZnBf5ErA58xM+R3OOZUquyZQ2NEp1qy1BLezL2aKnuh
RG8R5XcHecux9wYhHP0CfmXEp1ALjuJXTmnRVZsqX89e1uJ9tibjJ9X1xkt7LX4o
ixrhxIe/sfECcAgNGNRPdm5cdAO8dg2iwnFwCwUl26TG+QBWJObkzyt2CZmPgaOx
OOjLU5wv6Xj4bABlZosqzd1ZjFtlc2gyDFdKYPQQYFcC5nc8Y+y6X8qGPuJIrqnc
nwIDAQAB
-----END PUBLIC KEY-----`;

const PLAN_LABEL = { trial: '体验会员', pro: '正式会员', lifetime: '永久会员', free: '免费版' };

function b64uToBuf(s) {
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/** 校验激活码：返回 {ok, payload} 或 {ok:false, error} */
function verifyCode(code) {
  if (!code || typeof code !== 'string') return { ok: false, error: '激活码为空' };
  const raw = code.trim().replace(/\s+/g, '');
  const m = raw.match(/^WHALE-([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return { ok: false, error: '激活码格式不对（应以 WHALE- 开头）' };

  let payloadStr;
  let payload;
  try {
    payloadStr = b64uToBuf(m[1]).toString('utf8');
    payload = JSON.parse(payloadStr);
  } catch {
    return { ok: false, error: '激活码内容损坏' };
  }

  const sig = b64uToBuf(m[2]);
  const data = Buffer.from(payloadStr, 'utf8');
  let good = false;
  try {
    good = crypto.verify('sha256', data, PUBLIC_KEY, sig);
  } catch {
    good = false;
  }
  // 正式公钥验不过时，再试用邀请公钥（只认 type=invite）
  if (!good && INVITE_PUBLIC) {
    try {
      good = crypto.verify('sha256', data, INVITE_PUBLIC, sig) && payload.type === 'invite';
    } catch {
      good = false;
    }
  }
  if (!good) return { ok: false, error: '激活码无效（签名校验失败）' };
  if (payload.v !== 1) return { ok: false, error: '激活码版本不支持' };
  if (payload.type && payload.type !== 'pro' && payload.type !== 'invite') {
    return { ok: false, error: '激活码类型未知' };
  }
  if (!payload.exp || !/^\d{4}-\d{2}-\d{2}$/.test(payload.exp)) {
    return { ok: false, error: '激活码缺少有效期' };
  }
  return { ok: true, payload };
}

/** 本地时区的 YYYY-MM-DD（toISOString 是 UTC，会差一天，不能用） */
function toDay(d) {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/** 今天（本地时区）的 YYYY-MM-DD */
function today() {
  return toDay(new Date());
}

function daysBetween(a, b) {
  // a/b 都是 YYYY-MM-DD
  const da = new Date(a + 'T00:00:00');
  const db = new Date(b + 'T00:00:00');
  return Math.round((db - da) / 86400000);
}

const TRIAL_DAYS = 14;

/**
 * 根据 library.license 计算当前状态
 * license = { plan, exp, code, trialStart, activatedAt }
 */
function status(license) {
  const lic = license || {};
  const now = today();

  if (lic.exp && lic.exp >= now) {
    const lifetime = lic.plan === 'lifetime';
    return {
      plan: lic.plan || 'pro',
      label: PLAN_LABEL[lic.plan] || '正式会员',
      pro: true,
      lifetime,
      exp: lic.exp,
      daysLeft: daysBetween(now, lic.exp),
      trial: false,
      code: lic.code || '',
    };
  }

  // 没有有效激活码 → 走体验期
  if (lic.trialStart) {
    const startDay = toDay(new Date(lic.trialStart));
    const used = daysBetween(startDay, now);
    const left = TRIAL_DAYS - used;
    if (left > 0) {
      return {
        plan: 'trial',
        label: PLAN_LABEL.trial,
        pro: true,
        exp: '',
        daysLeft: left,
        trial: true,
        trialDays: TRIAL_DAYS,
      };
    }
  }

  return {
    plan: 'free',
    label: PLAN_LABEL.free,
    pro: false,
    exp: '',
    daysLeft: 0,
    trial: false,
    trialDays: TRIAL_DAYS,
  };
}

const b64u = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const INVITE_DAYS = 30;
const INVITE_MAX = 5; // 每台设备最多签发 5 张邀请码

/** 签发邀请码：会员给自己朋友发，朋友兑换得 30 天 */
function signInvite(inviterName, inviterDeviceId) {
  const exp = new Date();
  exp.setDate(exp.getDate() + 90); // 邀请码本身 90 天内有效
  const payload = {
    v: 1,
    plan: 'pro',
    type: 'invite',
    exp: today(),
    days: INVITE_DAYS,
    until: toDay(exp),
    sn: crypto.randomBytes(4).toString('hex').toUpperCase(),
    // 签发时间（毫秒）：兑换窗口只有 5 分钟
    iat: Date.now(),
    name: String(inviterName || '').slice(0, 24),
    // 邀请人自己的设备号：兑这张码的人不能是他自己
    dev: String(inviterDeviceId || ''),
  };
  if (!INVITE_PRIVATE) throw new Error('未配置邀请密钥');
  const payloadStr = JSON.stringify(payload);
  const sig = crypto.sign('sha256', Buffer.from(payloadStr, 'utf8'), INVITE_PRIVATE);
  return { code: 'WHALE-' + b64u(Buffer.from(payloadStr, 'utf8')) + '.' + b64u(sig), payload };
}

/**
 * 邀请回执的校验凭证。
 * 朋友端兑换邀请码时，用邀请私钥签一份「回执凭证」放进回执；
 * 邀请人客户端收到回执后，用邀请公钥验签，再对照本机发出的邀请码流水号，
 * 确认无误就直接给邀请人 +30 天 —— 全程在客户端完成，不需要站长人工核销。
 */
function signReceipt(info) {
  const payload = {
    v: 1,
    t: 'receipt',
    sn: String((info && info.sn) || ''),
    days: Number((info && info.days) || INVITE_DAYS),
    inviter: String((info && info.inviter) || '').slice(0, 24),
    dev: String((info && info.dev) || ''),
    at: Number((info && info.at) || Date.now()),
  };
  if (!INVITE_PRIVATE) throw new Error('未配置邀请密钥');
  const str = JSON.stringify(payload);
  const sig = crypto.sign('sha256', Buffer.from(str, 'utf8'), INVITE_PRIVATE);
  return 'WHALE-R.' + b64u(Buffer.from(str, 'utf8')) + '.' + b64u(sig);
}

function verifyReceipt(token) {
  const m = String(token || '').trim().match(/^WHALE-R\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return { ok: false, error: '回执凭证格式不对' };
  let str;
  let p;
  try {
    str = b64uToBuf(m[1]).toString('utf8');
    p = JSON.parse(str);
  } catch {
    return { ok: false, error: '回执凭证内容损坏' };
  }
  let good = false;
  try {
    good = crypto.verify('sha256', Buffer.from(str, 'utf8'), INVITE_PUBLIC, b64uToBuf(m[2]));
  } catch {
    good = false;
  }
  if (!good) return { ok: false, error: '回执凭证签名校验失败' };
  if (p.v !== 1 || p.t !== 'receipt') return { ok: false, error: '回执凭证类型不支持' };
  if (!p.sn) return { ok: false, error: '回执凭证缺少流水号' };
  return { ok: true, payload: p };
}

/** 激活码有效期：签发后必须在这个时间内兑换 */
const CODE_TTL_MS = 5 * 60 * 1000;

module.exports = {
  verifyCode,
  status,
  today,
  toDay,
  PLAN_LABEL,
  TRIAL_DAYS,
  signInvite,
  signReceipt,
  verifyReceipt,
  INVITE_DAYS,
  INVITE_MAX,
  CODE_TTL_MS,
};




