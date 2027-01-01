<template>
  <section class="lk-settings-page">
    <h2>{{ context.shell.settingsPages.about.title }}</h2>
    <div class="lk-card">
      <div v-if="loading" class="lk-about-state">正在读取应用信息...</div>
      <div v-else-if="error" class="lk-about-state lk-about-error">{{ error }}</div>
      <dl v-else-if="info" class="lk-about-list">
        <div class="lk-about-row">
          <dt>应用名称</dt>
          <dd>{{ info.name }}</dd>
        </div>
        <div class="lk-about-row">
          <dt>版本</dt>
          <dd>{{ info.version }}</dd>
        </div>
        <div class="lk-about-row">
          <dt>平台</dt>
          <dd>{{ info.platform }}</dd>
        </div>
        <div class="lk-about-row">
          <dt>安装状态</dt>
          <dd>{{ info.isPackaged ? '已打包' : '开发模式' }}</dd>
        </div>
        <div class="lk-about-row">
          <dt>日志目录</dt>
          <dd class="lk-about-path">{{ info.logDirectory || '未提供' }}</dd>
        </div>
      </dl>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import type { AppInfo } from '@liinokit/contracts';
import { useLiinoKit } from '../../composables/useLiinoKit';

const context = useLiinoKit();
const info = ref<AppInfo | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    info.value = await context.runtime.appInfo();
  } catch (cause) {
    error.value = `读取应用信息失败：${cause instanceof Error ? cause.message : String(cause)}`;
  } finally {
    loading.value = false;
  }
});
</script>
