<template>
  <section class="lk-settings-page">
    <h2>{{ context.shell.settingsPages.appearance.title }}</h2>
    <div class="lk-card">
      <div class="lk-setting-row">
        <div class="lk-setting-main">
          <div class="lk-setting-title">主题</div>
          <div class="lk-setting-desc">选择界面配色，或跟随系统外观自动切换。</div>
        </div>
        <div class="lk-setting-action">
          <TRadioGroup :value="theme" @change="changeTheme">
            <TRadio value="system">跟随系统</TRadio>
            <TRadio value="light">浅色</TRadio>
            <TRadio value="dark">深色</TRadio>
          </TRadioGroup>
        </div>
      </div>
    </div>
    <p class="lk-settings-hint">当前显示：{{ resolved === 'dark' ? '深色' : '浅色' }}</p>
  </section>
</template>

<script setup lang="ts">
import { Radio as TRadio, RadioGroup as TRadioGroup, MessagePlugin } from 'tdesign-vue-next';
import { useLiinoKit } from '../../composables/useLiinoKit';
import { useTheme } from '../../composables/useTheme';

const context = useLiinoKit();
const { theme, resolved, setTheme } = useTheme({ namespace: context.themeNamespace });

const changeTheme = async (value: unknown) => {
  if (value !== 'system' && value !== 'light' && value !== 'dark') return;
  try {
    await setTheme(value);
  } catch (error) {
    MessagePlugin.error(`主题更新失败：${error instanceof Error ? error.message : String(error)}`);
  }
};
</script>
