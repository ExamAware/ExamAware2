import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('@renderer/views/HomeView.vue'),
      children: [
        {
          path: 'mainpage',
          name: 'mainpage',
          component: () => import('@renderer/views/home/MainpageView.vue'),
          meta: { title: 'ExamAware' }
        },
        {
          path: 'playerhome',
          name: 'playerhome',
          component: () => import('@renderer/views/home/PlayerHomeView.vue'),
          meta: { title: '放映器' }
        },
        {
          path: 'playerhome/url',
          name: 'playerhome-url',
          component: () => import('@renderer/views/home/UrlPlayerView.vue'),
          meta: { title: '从 URL 放映' }
        },
        {
          path: 'discover',
          name: 'discover',
          component: () => import('@renderer/views/home/DiscoverView.vue'),
          meta: { title: '发现' }
        },
        {
          path: 'ntpsettings',
          name: 'ntpsettings',
          component: () => import('@renderer/views/home/ntpSettingsPage.vue'),
          meta: { title: '时间同步' }
        }
      ]
    },
    {
      path: '/editor',
      name: 'editor',
      component: () => import('@renderer/views/EditorView.vue'),
      meta: { hideTitlebar: true, title: '考试编辑器' }
    },
    {
      path: '/settings/:page?',
      name: 'settings',
      component: () => import('@renderer/views/SettingsShell.vue'),
      meta: { title: '应用设置' }
    },
    {
      path: '/quick-start',
      name: 'quick-start',
      component: () => import('@renderer/views/quick-start/QuickStartView.vue'),
      meta: { title: '快速开始' }
    },
    {
      path: '/bind-control',
      name: 'bind-control',
      component: () => import('@renderer/views/BindControlWizard.vue'),
      meta: { title: '绑定学校集控' }
    },
    {
      path: '/plugin-store',
      name: 'plugin-store',
      component: () => import('@renderer/views/PluginStoreWindow.vue'),
      meta: { title: '插件商店' }
    },
    // 播放器独立窗口路由（由主进程以 #/playerview 打开）
    {
      path: '/playerview',
      name: 'playerview',
      component: () => import('@renderer/views/PlayerView.vue'),
      meta: { hideTitlebar: true, title: 'ExamAware 放映器' }
    },
    {
      path: '/cast',
      name: 'cast',
      component: () => import('@renderer/views/CastWindow.vue'),
      meta: { title: '共享与投送' }
    },
    // 独立日志窗口可直接使用 #/logs 打开
    {
      path: '/logs',
      name: 'logs',
      component: () => import('@renderer/views/LogsView.vue'),
      meta: { title: '日志' }
    },
    // 托盘弹出菜单（自绘），隐藏标题栏
    {
      path: '/tray',
      name: 'tray',
      component: () => import('@renderer/views/tray/TrayPopover.vue'),
      meta: { hideTitlebar: true }
    }
  ]
})

// 标记托盘弹窗页面，使全局样式可根据该标记应用半透明背景以透出 macOS vibrancy
router.afterEach((to) => {
  const root = document.documentElement || document.body
  if (root) {
    if (to.name === 'tray') root.setAttribute('data-tray-popover', '')
    else root.removeAttribute('data-tray-popover')
  }
  const title = typeof to.meta.title === 'string' ? to.meta.title : 'ExamAware'
  document.title = title
})

export default router
