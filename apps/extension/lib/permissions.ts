/**
 * 可选权限（alarms / notifications / api.cloudflare.com）的申请与检测。
 * - `request` 必须在用户手势（点击）里调用；已授权时立即返回 true，不弹窗。
 * - 未授权时相关 API（chrome.alarms / chrome.notifications）不可用，调用方需守卫。
 */

export const OPTIONAL_PERMISSIONS = ['alarms', 'notifications'] as const;
export const OPTIONAL_ORIGINS = ['https://api.cloudflare.com/*'] as const;

function permissionsApi(): typeof chrome.permissions | null {
  try {
    return chrome.permissions ?? null;
  } catch {
    return null;
  }
}

/** 是否已授权全部可选权限（非手势上下文可用）。 */
export async function hasProPermissions(): Promise<boolean> {
  const api = permissionsApi();
  if (!api) return false;
  try {
    return await api.contains({ permissions: [...OPTIONAL_PERMISSIONS], origins: [...OPTIONAL_ORIGINS] });
  } catch {
    return false;
  }
}

/** 申请全部可选权限（一次弹窗）。必须在点击回调里同步调用（前面不能有 await）。 */
export async function requestProPermissions(): Promise<boolean> {
  const api = permissionsApi();
  if (!api) return false;
  try {
    return await api.request({ permissions: [...OPTIONAL_PERMISSIONS], origins: [...OPTIONAL_ORIGINS] });
  } catch {
    return false;
  }
}
