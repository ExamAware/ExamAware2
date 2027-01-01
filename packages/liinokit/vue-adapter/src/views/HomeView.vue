<template>
  <section class="lk-home">
    <header class="lk-home-hero">
      <h1>{{ title || `欢迎使用 ${context.appName}` }}</h1>
      <p>
        {{
          description ||
          '这是你的桌面应用起始页。可以从这里前往设置与日志页面，或使用下方入口开始使用。'
        }}
      </p>
    </header>

    <div class="lk-home-actions">
      <slot name="actions">
        <RouterLink
          class="lk-home-card"
          :to="{ name: 'settings', params: { page: context.shell.settings.defaultPage } }"
        >
          <span class="lk-home-card-title">{{ settingsLabel }}</span>
          <span v-if="settingsDescription" class="lk-home-card-desc">
            {{ settingsDescription }}
          </span>
        </RouterLink>
        <RouterLink class="lk-home-card" :to="{ name: 'logs' }">
          <span class="lk-home-card-title">{{ logsLabel }}</span>
          <span v-if="logsDescription" class="lk-home-card-desc">{{ logsDescription }}</span>
        </RouterLink>
        <RouterLink
          v-for="action in actions"
          :key="`${action.to}-${action.label}`"
          class="lk-home-card"
          :to="action.to"
        >
          <span class="lk-home-card-title">{{ action.label }}</span>
          <span v-if="action.description" class="lk-home-card-desc">{{ action.description }}</span>
        </RouterLink>
      </slot>
    </div>

    <dl v-if="info" class="lk-home-info">
      <div>
        <dt>版本</dt>
        <dd>{{ info.version }}</dd>
      </div>
      <div>
        <dt>平台</dt>
        <dd>{{ info.platform }}</dd>
      </div>
      <div>
        <dt>运行方式</dt>
        <dd>{{ info.isPackaged ? '已安装' : '开发模式' }}</dd>
      </div>
    </dl>

    <slot />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import type { AppInfo } from '@liinokit/contracts';
import { useLiinoKit } from '../composables/useLiinoKit';
import type { HomeAction } from '../types';

const props = withDefaults(
  defineProps<{
    title?: string;
    description?: string;
    actions?: HomeAction[];
  }>(),
  { actions: () => [] }
);

const context = useLiinoKit();
const info = ref<AppInfo | null>(null);
const settingsLabel = computed(() => context.shell.settings.label ?? context.shell.settings.title);
const logsLabel = computed(() => context.shell.logs.label ?? context.shell.logs.title);
const settingsDescription = computed(() => context.shell.settings.description ?? '');
const logsDescription = computed(() => context.shell.logs.description ?? '');

onMounted(async () => {
  try {
    info.value = await context.runtime.appInfo();
  } catch {
    info.value = null;
  }
});
</script>

<style scoped>
.lk-home {
  height: 100%;
  padding: 36px 32px;
  overflow: auto;
  background: var(--lk-bg);
  box-sizing: border-box;
}

.lk-home-hero,
.lk-home-actions,
.lk-home-info {
  max-width: 920px;
  margin: 0 auto;
}

.lk-home-hero h1 {
  margin: 0 0 10px;
  color: var(--lk-text-primary);
  font-size: 28px;
  font-weight: 600;
  line-height: 1.3;
}

.lk-home-hero p {
  max-width: 62ch;
  margin: 0;
  color: var(--lk-text-secondary);
  font-size: 14px;
  line-height: 1.7;
}

.lk-home-actions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
  margin-top: 28px;
}

.lk-home-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 16px;
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  color: var(--lk-text-primary);
  background: var(--lk-surface);
  text-decoration: none;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.lk-home-card:hover {
  border-color: var(--lk-border-strong);
  background: var(--lk-surface-hover);
}

.lk-home-card:focus-visible {
  outline: 2px solid var(--lk-focus);
  outline-offset: 2px;
}

.lk-home-card-title {
  font-size: 15px;
  font-weight: 600;
}

.lk-home-card-desc {
  color: var(--lk-text-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.lk-home-info {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 32px;
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid var(--lk-border);
}

.lk-home-info div {
  display: flex;
  gap: 8px;
  align-items: baseline;
}

.lk-home-info dt {
  color: var(--lk-text-secondary);
  font-size: 12px;
}

.lk-home-info dd {
  margin: 0;
  color: var(--lk-text-primary);
  font-size: 13px;
}

@media (max-width: 720px) {
  .lk-home {
    padding: 24px 16px;
  }

  .lk-home-hero h1 {
    font-size: 24px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lk-home-card {
    transition: none;
  }
}
</style>
