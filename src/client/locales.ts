import type { IssueCode } from '../shared/protocol.ts';

const en = {
  title: 'Wuthering Waves', daily: 'Daily activity', connect: 'Connect mainland China KuroBBS',
  consent: 'Your phone number and code are used for this sign-in. DSH stores the KuroBBS session for refreshes.',
  phone: 'Mobile number', sms: 'Send code', code: 'SMS code', login: 'Connect', retry: 'Retry',
  refresh: 'Refresh', disconnect: 'Disconnect', loading: 'Loading…', role: 'Game character',
  select: 'Select a character', empty: 'No Wuthering Waves characters found on this KuroBBS account.',
  energy: 'Waveplates', activity: 'Activity', battlePass: 'Pioneer Podcast', updated: 'Last updated',
  captcha: 'KuroBBS security check', cancel: 'Cancel verification', captchaFailed: 'Could not load the security check. Try again.',
  captchaLoading: 'Loading the security check…',
  transport: 'Could not reach the DSH plugin. Try again.', 'host-failure': 'DSH could not read or save the connection.',
  busy: 'The plugin is processing another request. Try again shortly.', network: 'Could not reach KuroBBS. Try again.',
  upstream: 'KuroBBS rejected the request. Try again later.', 'bad-data': 'The KuroBBS response is missing required data.',
  'login-expired': 'The KuroBBS session has expired. Sign in again.', 'data-expired': 'Could not renew data access. Refresh to retry.',
  'invalid-code': 'The SMS code is invalid or expired.', 'sms-expired': 'Request a new SMS code.',
  'invalid-input': 'Check your input and try again.', 'unknown-role': 'Character unavailable. Refresh the character list.',
  'rate-limit': 'Too many requests. Try again shortly.', 'upstream-verification': 'KuroBBS requires additional verification or refused this environment.',
  cancelled: 'The request was cancelled.',
} satisfies Record<string, string> & Record<IssueCode, string>;

export type TextKey = keyof typeof en;
export type Translate = (key: TextKey) => string;

const zh: Record<TextKey, string> = {
  title: '鸣潮', daily: '实时便笺', connect: '连接国服库街区',
  consent: '手机号和验证码用于本次登录。DSH 会保留库街区会话以便刷新。',
  phone: '手机号', sms: '发送验证码', code: '短信验证码', login: '连接', retry: '重试',
  refresh: '刷新', disconnect: '解除连接', loading: '正在请求…', role: '游戏角色',
  select: '请选择角色', empty: '此库街区账号下没有查询到鸣潮角色。',
  energy: '结晶波片', activity: '活跃度', battlePass: '电台进度', updated: '上次成功查询',
  captcha: '库街区安全验证', cancel: '取消验证', captchaFailed: '安全验证加载失败，请重试。',
  captchaLoading: '正在加载安全验证…',
  transport: '无法连接 DSH 插件，请重试。', 'host-failure': 'DSH 无法读取或保存连接，请重试。',
  busy: '鸣潮插件正在处理另一项操作，请稍后重试。', network: '无法连接库街区，请重试。',
  upstream: '库街区未接受此请求，请稍后重试。', 'bad-data': '库街区回包缺少所需数据。',
  'login-expired': '库街区会话已失效，请重新登录。', 'data-expired': '数据令牌更新失败，请刷新重试。',
  'invalid-code': '验证码错误或已过期，请核对后重试。', 'sms-expired': '请重新发送短信验证码。',
  'invalid-input': '请核对输入后重试。', 'unknown-role': '该角色不可用，请刷新角色列表。',
  'rate-limit': '请求过于频繁，请稍后重试。', 'upstream-verification': '库街区要求额外验证或拒绝当前环境。',
  cancelled: '请求已取消。',
};

export const words = { en, zh };

export function isTextKey(key: string): key is TextKey {
  return Object.hasOwn(en, key);
}
