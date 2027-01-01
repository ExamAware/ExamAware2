<template>
  <section class="starter-example">
    <header class="starter-example__header">
      <h1>示例</h1>
      <p>这里演示配置读写、日志写入与深链接处理，可作为扩展页面的起点。</p>
    </header>

    <div class="starter-panel">
      <h2>示例配置</h2>
      <p class="starter-current">
        当前欢迎语：<strong>{{ example.welcomeMessage }}</strong>
      </p>
      <div class="starter-row">
        <TInput v-model="draft" placeholder="输入欢迎语" clearable @enter="saveWelcome" />
        <TButton theme="primary" :loading="saving" @click="saveWelcome">保存</TButton>
      </div>
      <p v-if="saveError" class="starter-error">{{ saveError }}</p>
    </div>

    <div class="starter-panel">
      <h2>深链接</h2>
      <p>运行中打开以下链接，可验证路由跳转与参数传递。</p>
      <div class="starter-actions">
        <TButton
          v-for="link in deepLinks"
          :key="link.url"
          variant="outline"
          :loading="dispatching === link.url"
          @click="openDeepLink(link.url)"
        >
          {{ link.label }}
        </TButton>
      </div>
      <p v-if="dispatchResult" class="starter-result">{{ dispatchResult }}</p>
    </div>

    <div class="starter-panel">
      <h2>日志</h2>
      <p>向日志写入一条示例记录，可在日志页面查看与筛选。</p>
      <div class="starter-actions">
        <TButton variant="outline" @click="pushLog('info')">写入信息日志</TButton>
        <TButton variant="outline" @click="pushLog('warn')">写入警告日志</TButton>
        <TButton variant="outline" @click="openLogs">打开日志页</TButton>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { Button as TButton, Input as TInput, MessagePlugin } from 'tdesign-vue-next';
import { useConfig, useLiinoKit } from '@liinokit/vue-adapter';

interface ExampleConfig {
  welcomeMessage: string;
}

const deepLinks = [
  { label: '打开示例页（带参数）', url: 'liinokit-starter://example?from=demo' },
  { label: '打开日志设置', url: 'liinokit-starter://settings/logging' },
  { label: '打开日志页', url: 'liinokit-starter://logs' }
];

const context = useLiinoKit();
const router = useRouter();
const { value: example, update } = useConfig<ExampleConfig>('app.example', {
  welcomeMessage: 'Hello LiinoKit'
});

const draft = ref(example.value.welcomeMessage);
const saving = ref(false);
const saveError = ref<string | null>(null);
const dispatching = ref<string | null>(null);
const dispatchResult = ref<string | null>(null);

watch(
  example,
  (next) => {
    draft.value = next.welcomeMessage;
  },
  { immediate: true }
);

const saveWelcome = async () => {
  const next = draft.value.trim();
  if (!next) {
    saveError.value = '欢迎语不能为空';
    return;
  }
  saving.value = true;
  saveError.value = null;
  try {
    await update({ welcomeMessage: next });
    draft.value = next;
    MessagePlugin.success('已保存');
  } catch (error) {
    saveError.value = `保存失败：${error instanceof Error ? error.message : String(error)}`;
  } finally {
    saving.value = false;
  }
};

const openDeepLink = async (url: string) => {
  dispatching.value = url;
  dispatchResult.value = null;
  try {
    const result = await context.runtime.deepLinks.dispatch(url);
    if (result.error) {
      dispatchResult.value = `处理失败：${result.error}`;
      MessagePlugin.error(dispatchResult.value);
    } else if (result.handled) {
      dispatchResult.value = `已处理：${result.route ?? url}`;
      MessagePlugin.success(dispatchResult.value);
    } else {
      dispatchResult.value = `已发送：${url}`;
      MessagePlugin.info(dispatchResult.value);
    }
  } catch (error) {
    dispatchResult.value = `发送失败：${error instanceof Error ? error.message : String(error)}`;
    MessagePlugin.error(dispatchResult.value);
  } finally {
    dispatching.value = null;
  }
};

const pushLog = (level: 'info' | 'warn') => {
  context.runtime.logging.push({
    level,
    source: 'renderer',
    message: level === 'info' ? '示例信息日志：来自渲染进程' : '示例警告日志：来自渲染进程'
  });
  MessagePlugin.success(level === 'info' ? '已写入信息日志' : '已写入警告日志');
};

const openLogs = () => {
  void router.push({ name: 'logs' });
};
</script>

<style scoped>
.starter-example {
  height: 100%;
  padding: 32px;
  overflow: auto;
  background: var(--lk-bg);
  box-sizing: border-box;
}

.starter-example__header,
.starter-panel {
  max-width: 880px;
  margin: 0 auto;
}

.starter-example__header h1 {
  margin: 0 0 8px;
  color: var(--lk-text-primary);
  font-size: 26px;
  font-weight: 600;
  line-height: 1.35;
}

.starter-example__header p {
  margin: 0;
  color: var(--lk-text-secondary);
  font-size: 14px;
  line-height: 1.7;
}

.starter-panel {
  margin-top: 16px;
  padding: 16px 18px;
  border: 1px solid var(--lk-border);
  border-radius: 8px;
  background: var(--lk-surface);
}

.starter-panel h2 {
  margin: 0 0 8px;
  color: var(--lk-text-primary);
  font-size: 16px;
  font-weight: 600;
}

.starter-panel p {
  margin: 0 0 12px;
  color: var(--lk-text-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.starter-panel .starter-current {
  color: var(--lk-text-primary);
}

.starter-row {
  display: flex;
  gap: 8px;
  align-items: center;
  max-width: 520px;
}

.starter-row > :deep(*) {
  flex: 1;
  min-width: 0;
}

.starter-row > :deep(.t-button) {
  flex: 0 0 auto;
}

.starter-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.starter-error,
.starter-panel .starter-error {
  margin-top: 8px;
  margin-bottom: 0;
  color: var(--lk-danger);
  font-size: 12px;
}

.starter-panel .starter-result {
  margin-top: 10px;
  margin-bottom: 0;
  color: var(--lk-text-secondary);
  font-size: 12px;
  word-break: break-all;
}

@media (max-width: 720px) {
  .starter-example {
    padding: 20px 16px;
  }

  .starter-row {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
