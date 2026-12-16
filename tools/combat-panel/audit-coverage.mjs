// Stage 9.10: deterministic coverage audit over a generated mechanism-index.json.
// Usage: node tools/combat-panel/audit-coverage.mjs <cache-dir> [--write]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [cache, ...flags] = process.argv.slice(2);
assert(cache && !cache.startsWith('--'), 'node tools/combat-panel/audit-coverage.mjs <cache-dir> [--write]');
const indexFile = join(cache, 'mechanism-index.json');
const index = JSON.parse(readFileSync(indexFile, 'utf8'));
const units = Object.values(index.units);
const statuses = ['verified', 'non_damage', 'already_in_data', 'needs_state', 'needs_new_primitive', 'ambiguous', 'candidate'];
const allowed = new Set(statuses);
const countBy = (items, key) => {
  const out = new Map();
  for (const item of items) out.set(key(item), (out.get(key(item)) ?? 0) + 1);
  return out;
};
const sortedCounts = map => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const statusCounts = countBy(units, u => u.status);
const kinds = ['chain', 'skill', 'weapon', 'sonata', 'echo'];
// Attach keys without mutating the parsed JSON (only for readability below).
const entries = Object.entries(index.units).map(([key, unit]) => ({ ...unit, _key: key }));
const byKind = Object.fromEntries(
  kinds.map(kind => {
    const list = entries.filter(u => u._key.startsWith(`${kind}:`));
    const verified = list.filter(u => u.status === 'verified');
    const bindings = list.flatMap(u => (u.bindings ?? []).filter(b => b.status === 'verified'));
    return [kind, { total: list.length, verified: verified.length, rules: bindings.length, list }];
  }),
);
const characters = entries
  .filter(u => u._key.startsWith('chain:') || u._key.startsWith('skill:'))
  .map(u => Number(u._key.split(':')[1]));
const characterIds = [...new Set([...characters, ...Object.keys(index.characters).map(Number)])].sort((a, b) => a - b);
const characterRows = characterIds.map(id => {
  const chainUnits = entries.filter(u => u._key.startsWith(`chain:${id}:`));
  const skillUnits = entries.filter(u => u._key.startsWith(`skill:${id}:`));
  const verifiedUnits = [...chainUnits, ...skillUnits].filter(u => u.status === 'verified');
  const bindings = verifiedUnits.flatMap(u => (u.bindings ?? []).filter(b => b.status === 'verified'));
  const explicit = new Set();
  for (const binding of bindings) for (const damageId of binding.scope?.damageIds ?? []) explicit.add(damageId);
  const character = index.characters[String(id)];
  const damageIds = character ? Object.keys(character.damage ?? {}) : [];
  const rows = character?.rows ?? [];
  const unmatchedRows = rows.filter(row => !row.segments?.some(segment => segment.length > 0)).length;
  const variants = character?.variants?.length ?? 0;
  const name = [...chainUnits, ...skillUnits].find(u => u.name)?.name ?? String(id);
  return {
    id,
    name,
    chainVerified: chainUnits.filter(u => u.status === 'verified').length,
    chainTotal: chainUnits.length,
    skillVerified: skillUnits.filter(u => u.status === 'verified').length,
    skillTotal: skillUnits.length,
    rules: bindings.length,
    explicitCovered: explicit.size,
    damageTotal: damageIds.length,
    unmatchedRows,
    variants,
  };
});
const format = value => String(value);
const lines = [];
lines.push('# 角色与装备规则覆盖审计');
lines.push('');
lines.push(`数据版本：Nanoka ${index.version}/${index.lang}。本文件由 \`tools/combat-panel/audit-coverage.mjs\` 从 \`mechanism-index.json\` 生成。`);
lines.push('');
lines.push('## 来源状态');
lines.push('');
lines.push('| 状态 | 数量 |');
lines.push('| --- | ---: |');
for (const key of statuses) if (statusCounts.has(key)) lines.push(`| \`${key}\` | ${statusCounts.get(key)} |`);
lines.push(`| 合计 | ${units.length} |`);
lines.push('');
const tracked = entries.filter(u => u.actionState);
const stateSources = entries.filter(u => u.status === 'needs_state');
const resolved = stateSources.filter(u => u.actionState?.resolvesState);
const partial = stateSources.filter(u => u.actionState && !u.actionState.resolvesState);
lines.push('## 动作账本覆盖');
lines.push('');
lines.push('上表按静态目录绑定和原审核提议统计。下表单列动作账本与动态规则，不重复计入目录。版本为首次支持该行为的 `actionResources`，后续版本沿用。');
lines.push('');
lines.push(`共涉及 ${tracked.length} 条来源。原 ${stateSources.length} 条 \`needs_state\` 中，${resolved.length} 条已解决原审核问题，${partial.length} 条部分支持。保留部分支持后仍有 ${stateSources.length - resolved.length} 条待处理。解决仅针对原审核问题，不代表整项技能完整。`);
lines.push('');
lines.push('| 来源 | 角色 | 原状态 | 动作账本已支持 | 边界 |');
lines.push('| --- | --- | --- | --- | --- |');
for (const unit of tracked) {
  const { covered, limit, resolvesState } = unit.actionState;
  const result = unit.status === 'needs_state' ? (resolvesState ? '（已解决）' : '（部分支持）') : '';
  lines.push(`| \`${unit._key}\` | ${unit.name} | \`${unit.status}\`${result} | ${covered} | ${limit} |`);
}
lines.push('');
lines.push('## 分类覆盖');
lines.push('');
lines.push('| 类别 | 来源 | 已核验来源 | 已核验规则绑定 |');
lines.push('| --- | ---: | ---: | ---: |');
for (const kind of kinds) {
  const item = byKind[kind];
  lines.push(`| ${kind} | ${item.total} | ${item.verified} | ${item.rules} |`);
}
lines.push('');
lines.push('“已核验来源”指至少有一条已核验规则绑定的原文单元；“已核验规则绑定”包含手工目录与批量目录中落入该来源的规则。');
lines.push('');
lines.push('## 全角色覆盖矩阵');
lines.push('');
lines.push('| ID | 角色 | 共鸣链 | 技能 | 已核验规则 | 显式绑定伤害ID | 总伤害ID | 未匹配招式行 | 变体条目 |');
lines.push('| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const row of characterRows) {
  lines.push(
    `| ${row.id} | ${row.name} | ${row.chainVerified}/${row.chainTotal} | ${row.skillVerified}/${row.skillTotal} | ${row.rules} | ${row.explicitCovered}/${row.damageTotal} | ${row.damageTotal} | ${row.unmatchedRows} | ${row.variants} |`,
  );
}
lines.push('');
lines.push('“显式绑定伤害ID”只统计规则作用域中直接列出的 `damageIds`；按伤害类型、元素、角色或技能行匹配的规则不重复计入此处，因此它不是结算覆盖率的完整替代。');
lines.push('');
lines.push('## 装备与未核验来源');
lines.push('');
lines.push('| 类别 | 已核验 | 未核验 | 未核验状态分布 |');
lines.push('| --- | ---: | ---: | --- |');
for (const kind of ['weapon', 'sonata', 'echo']) {
  const item = byKind[kind];
  const unverified = item.list.filter(u => u.status !== 'verified');
  const dist = sortedCounts(countBy(unverified, u => u.status))
    .map(([status, count]) => `${status} ${count}`)
    .join('；');
  lines.push(`| ${kind} | ${item.verified} | ${unverified.length} | ${dist || '-'} |`);
}
lines.push('');
const ambiguous = entries.filter(u => u.status === 'ambiguous');
lines.push('## 歧义条目');
lines.push('');
if (ambiguous.length === 0) lines.push('无。');
else {
  lines.push('| 来源 | 说明 |');
  lines.push('| --- | --- |');
  for (const unit of ambiguous) lines.push(`| \`${unit._key}\` | ${format(unit.summary ?? '')} |`);
}
lines.push('');
lines.push('## 完整性断言');
lines.push('');
const missingStatus = entries.filter(u => !allowed.has(u.status));
const missingSummary = entries.filter(u => u.status !== 'verified' && !u.summary?.trim());
const verifiedWithoutBinding = entries.filter(
  u => u.status === 'verified' && !(u.bindings ?? []).some(b => b.status === 'verified'),
);
const candidates = entries.filter(u => u.status === 'candidate');
lines.push(`- 状态值均合法：${missingStatus.length === 0 ? '是' : `否（${missingStatus.length}）`}`);
lines.push(`- 未核验来源均有理由：${missingSummary.length === 0 ? '是' : `否（${missingSummary.length}）`}`);
lines.push(`- 已核验来源均有绑定：${verifiedWithoutBinding.length === 0 ? '是' : `否（${verifiedWithoutBinding.length}）`}`);
lines.push(`- 剩余候选：${candidates.length}`);
for (const unit of missingStatus) lines.push(`  - 非法状态：\`${unit._key}\` = ${unit.status}`);
for (const unit of missingSummary) lines.push(`  - 缺少理由：\`${unit._key}\``);
for (const unit of verifiedWithoutBinding) lines.push(`  - 无绑定：\`${unit._key}\``);
lines.push('');
const markdown = `${lines.join('\n')}\n`;
if (flags.includes('--write')) {
  const out = new URL('../../dev-docs/combat/mechanism-coverage.md', import.meta.url);
  writeFileSync(out, markdown);
  console.log(`Wrote ${out.pathname}`);
} else process.stdout.write(markdown);
if (missingStatus.length || missingSummary.length || verifiedWithoutBinding.length) process.exitCode = 1;
