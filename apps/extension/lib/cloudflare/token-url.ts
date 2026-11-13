/**
 * 预填权限的令牌创建页 URL（对应 macOS tokenTemplateURL）：
 * Billing Read + Account Settings Read + Zone Read，全部账户与域名范围。
 */
export function tokenTemplateURL(): string {
  // 键按字母序（与 macOS .sortedKeys 一致）
  const groups = [
    { key: 'account_settings', type: 'read' },
    { key: 'billing', type: 'read' },
    { key: 'zone', type: 'read' },
  ];
  const params = new URLSearchParams({
    permissionGroupKeys: JSON.stringify(groups),
    accountId: '*',
    zoneId: 'all',
    name: 'Billing Helper for Cloudflare',
  });
  return `https://dash.cloudflare.com/profile/api-tokens?${params.toString()}`;
}
