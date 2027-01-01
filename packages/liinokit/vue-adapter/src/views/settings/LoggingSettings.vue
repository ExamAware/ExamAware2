<template>
  <section class="lk-settings-page">
    <h2>{{ context.shell.settingsPages.logging.title }}</h2>
    <div class="lk-card">
      <div class="lk-setting-row">
        <div class="lk-setting-main">
          <div class="lk-setting-title">日志级别</div>
          <div class="lk-setting-desc">记录该级别及以上的日志事件。</div>
        </div>
        <div class="lk-setting-action">
          <TSelect
            :value="loggingConfig.level"
            :options="levelOptions"
            style="width: 140px"
            @change="changeLevel"
          />
        </div>
      </div>
      <div class="lk-setting-row">
        <div class="lk-setting-main">
          <div class="lk-setting-title">日志文件</div>
          <div class="lk-setting-desc">查看日志内容，或打开日志所在目录。</div>
        </div>
        <div class="lk-setting-action">
          <TButton variant="outline" @click="openLogs">查看日志</TButton>
          <TButton variant="outline" :loading="opening" @click="openDirectory"
            >打开日志目录</TButton
          >
        </div>
      </div>
      <div class="lk-setting-row">
        <div class="lk-setting-main">
          <div class="lk-setting-title">清空日志</div>
          <div class="lk-setting-desc">删除当前已记录的所有日志。</div>
        </div>
        <div class="lk-setting-action">
          <TButton theme="danger" variant="outline" :loading="clearing" @click="clearLogs">
            清空日志
          </TButton>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { Button as TButton, MessagePlugin, Select as TSelect } from 'tdesign-vue-next';
import { useConfig } from '../../composables/useConfig';
import { useLiinoKit } from '../../composables/useLiinoKit';

interface LoggingConfig {
  level: 'debug' | 'info' | 'warn' | 'error';
}

const levelOptions = [
  { label: '调试', value: 'debug' },
  { label: '信息', value: 'info' },
  { label: '警告', value: 'warn' },
  { label: '错误', value: 'error' }
];

const context = useLiinoKit();
const router = useRouter();
const { value: loggingConfig, update } = useConfig<LoggingConfig>(context.loggingNamespace, {
  level: 'info'
});
const opening = ref(false);
const clearing = ref(false);

const changeLevel = async (value: unknown) => {
  if (value !== 'debug' && value !== 'info' && value !== 'warn' && value !== 'error') return;
  try {
    await update({ level: value });
  } catch (error) {
    MessagePlugin.error(
      `日志级别更新失败：${error instanceof Error ? error.message : String(error)}`
    );
  }
};

const openLogs = () => {
  void router.push({ name: 'logs' });
};

const openDirectory = async () => {
  opening.value = true;
  try {
    await context.runtime.logging.openDirectory();
  } catch (error) {
    MessagePlugin.error(
      `打开日志目录失败：${error instanceof Error ? error.message : String(error)}`
    );
  } finally {
    opening.value = false;
  }
};

const clearLogs = async () => {
  clearing.value = true;
  try {
    await context.runtime.logging.clear();
    MessagePlugin.success('日志已清空');
  } catch (error) {
    MessagePlugin.error(`清空日志失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearing.value = false;
  }
};
</script>
