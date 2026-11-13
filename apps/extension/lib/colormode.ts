/** Kumo 暗色模式驱动：<html data-mode> 跟随系统偏好（dashboard 与 popup 共用）。 */
export function followSystemColorMode(): void {
  const query = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = (): void => {
    document.documentElement.dataset.mode = query.matches ? 'dark' : 'light';
  };
  apply();
  query.addEventListener('change', apply);
}
