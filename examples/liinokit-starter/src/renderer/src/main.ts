import 'tdesign-vue-next/es/style/index.css';
import '@liinokit/vue-adapter/style.css';
import { createLiinoKitApp } from '@liinokit/vue-adapter';
import ExampleView from './views/ExampleView.vue';
import ExampleSettings from './views/ExampleSettings.vue';

const starter = createLiinoKitApp({
  appName: 'LiinoKit Starter',
  themeNamespace: 'app.appearance',
  loggingNamespace: 'app.logging',
  shell: {
    home: {
      path: '/',
      title: '首页',
      label: '首页',
      deepLink: ['home', '']
    },
    settings: {
      path: '/settings/:page?',
      title: '设置',
      label: '设置',
      deepLink: 'settings/:page?',
      defaultPage: 'appearance',
      description: '外观、日志与应用信息'
    },
    logs: {
      path: '/logs',
      title: '日志',
      label: '日志',
      deepLink: 'logs',
      description: '查看运行日志、筛选与搜索'
    },
    settingsPages: {
      appearance: { id: 'appearance', title: '外观' },
      logging: { id: 'logging', title: '日志' },
      about: { id: 'about', title: '关于' }
    },
    notFoundTitle: '页面不存在'
  },
  routes: [
    {
      path: '/example',
      name: 'example',
      component: ExampleView,
      meta: { title: '示例', deepLink: 'example' }
    }
  ],
  navigation: [{ id: 'example', label: '示例', to: '/example', order: 10 }],
  settings: [{ id: 'example', title: '示例配置', component: ExampleSettings, order: 40 }]
});

void starter.mount('#app').catch((error: unknown) => {
  console.error('Failed to mount LiinoKit Starter', error);
});
