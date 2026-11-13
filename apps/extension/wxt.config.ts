import { defineConfig } from 'wxt';

export default defineConfig({
  outDir: process.env.VITE_CAPTURE_BUILD === '1' ? '.output/capture' : '.output',
  // Vue 服务现有 content panel，React + Kumo 服务 dashboard 内部页（entrypoint 级共存）
  modules: ['@wxt-dev/module-vue', '@wxt-dev/module-react'],
  manifest: {
    // 名称/描述走 Chrome i18n（public/_locales），随浏览器界面语言切换
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    // 基础能力：仅 storage（内容面板/快照）。后台刷新与通知按需申请（见 optional_*）。
    permissions: ['storage'],
    host_permissions: ['https://dash.cloudflare.com/*'],
    // 可选权限：用户点 popup 的「开启」或首次添加账户时才弹授权
    optional_permissions: ['alarms', 'notifications'],
    // Token 账户走官方 client API（与 macOS 端同构），同样按需申请
    optional_host_permissions: ['https://api.cloudflare.com/*'],
    // 点击图标打开内部页（background 里 action.onClicked 处理）
    action: {
      default_title: '__MSG_extName__',
    },
    // 扩展设置页也指向内部页（新标签页打开）
    options_ui: {
      page: 'dashboard.html',
      open_in_tab: true,
    },
  },
});
